// One-off reclassification of every opportunity onto the 0/10/20/40/50/80/100 ladder
// (forecastRules.lib.ts). Current 80% deals become 50%; 100% and Closed Lost are untouched.
//
//   npx convex run forecastReclassify:run '{"dryRun":true}'    // logs from→to counts only
//   npx convex run forecastReclassify:run '{"dryRun":false}'   // applies the changes
//
// Batches self-schedule until done; progress and totals are written with console.log.
// Applied to production on 2026-10-14. It is not idempotent (a second pass would read the new 10%
// and the 80%→50% deals with old meanings), so a real run refuses once its audit events exist.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { assertForecastProbability, stageForProbability } from "./forecastShared";
import { reclassifiedProbability } from "./forecastRules.lib";
import { loadDealEvidence, writeDealProbability } from "./leadOpportunity.lib";

const BATCH_SIZE = 50;
const MIGRATION_REASON = "probability-ladder-reclassification";

async function alreadyApplied(ctx: MutationCtx) {
  for await (const event of ctx.db
    .query("audit_events")
    .withIndex("by_eventType", (index) => index.eq("eventType", "forecast.probability_changed"))) {
    const data = event.data as { reason?: unknown } | undefined;
    if (data?.reason === MIGRATION_REASON) return true;
  }
  return false;
}

export const run = internalMutation({
  args: {
    dryRun: v.boolean(),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Running totals carried between batches, keyed "<from>_to_<to>".
    transitions: v.optional(v.record(v.string(), v.number())),
    scanned: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = (
      await ctx.db
        .query("users")
        .withIndex("by_profileKey", (index) => index.eq("profileKey", "admin"))
        .collect()
    ).find((user) => user.status === "active");
    if (!actor) throw new ConvexError("An active administrator is required for this migration.");
    if (!args.dryRun && !args.cursor && (await alreadyApplied(ctx))) {
      throw new ConvexError("The probability ladder reclassification has already been applied.");
    }

    const page = await ctx.db.query("crm_deals").order("asc").paginate({
      cursor: args.cursor ?? null,
      numItems: BATCH_SIZE,
    });
    const transitions: Record<string, number> = { ...(args.transitions ?? {}) };
    let stageFixes = 0;
    const now = new Date().toISOString();

    for (const deal of page.page) {
      const evidence = await loadDealEvidence(ctx, deal);
      const next = assertForecastProbability(reclassifiedProbability(deal, evidence));
      if (next !== deal.probability) {
        const key = `${deal.probability}_to_${next}`;
        transitions[key] = (transitions[key] ?? 0) + 1;
        if (!args.dryRun) {
          await writeDealProbability(ctx, deal, actor, next, {
            reason: MIGRATION_REASON,
            source: "migration",
            automatic: true,
            now,
          });
        }
        continue;
      }
      // Same probability: only align the stored stage label (Closed Lost keeps its stage).
      const stage = stageForProbability(next);
      if (deal.status !== "Closed Lost" && deal.stage !== stage) {
        stageFixes += 1;
        if (!args.dryRun) await ctx.db.patch(deal._id, { stage });
      }
    }

    const scanned = (args.scanned ?? 0) + page.page.length;
    console.log(
      `Forecast reclassification${args.dryRun ? " (dry run)" : ""}: scanned ${scanned} deals; ` +
        `${stageFixes} stage label fixes in this batch; transitions so far ${JSON.stringify(transitions)}` +
        (page.isDone ? "; complete." : "; continuing."),
    );
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.forecastReclassify.run, {
        dryRun: args.dryRun,
        cursor: page.continueCursor,
        transitions,
        scanned,
      });
    }
    return { scanned, transitions, isDone: page.isDone };
  },
});
