// One-off: Last Contact Date used to be stamped by any edit, so before trusting an old stamp this
// checks each active, unarchived lead that has one for contact actually on record:
//   - "recorded": contact count > 0, a linked deal's lastContactedAt, or a logged call/demo entry
//   - "firstDateOnly": only a First Contact Date (the 2026-10-19 next-action migration copied some
//     old Last Contact Dates there, so this may also be an edit stamp)
//   - "none": no contact on record, so the stamp came from an edit
// Applying: "recorded" (and "firstDateOnly" with includeFirstDateOnly) leads move 0% -> 10% or get
// their opportunity at 10%; "none" leads that would have moved keep 0% and have their Last Contact
// Date cleared so they no longer look contacted. Leads already at 10%+ are left alone.
//
//   npx convex run leadLastContactBackfill:run '{"dryRun":true}'    // logs counts only
//   npx convex run leadLastContactBackfill:run '{"dryRun":false}'   // applies the changes
//
// Batches self-schedule until done; totals are written with console.log. Idempotent.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { contactProbability } from "./forecastRules.lib";
import {
  activeOpportunityLeadStatuses,
  choosePrimaryLeadOpportunity,
  reclassifyLeadOpportunity,
} from "./leadOpportunity.lib";
import { isRecordArchived } from "./recordArchive.lib";

const BATCH_SIZE = 50;
const REASON = "last-contact-backfill";

const bucketValidator = v.object({ move: v.number(), create: v.number(), unchanged: v.number() });
const totalsValidator = v.object({
  scanned: v.number(),
  eligible: v.number(),
  recorded: bucketValidator,
  firstDateOnly: bucketValidator,
  none: bucketValidator,
});
type Totals = typeof totalsValidator.type;
type Evidence = "recorded" | "firstDateOnly" | "none";

const emptyBucket = () => ({ move: 0, create: 0, unchanged: 0 });

async function contactEvidence(ctx: MutationCtx, lead: Doc<"crm_leads">, deals: Doc<"crm_deals">[]): Promise<Evidence> {
  if ((lead.numberOfTimesContacted ?? 0) > 0) return "recorded";
  if (deals.some((deal) => Boolean(deal.lastContactedAt))) return "recorded";
  const entries = await ctx.db
    .query("crm_lead_activity_entries")
    .withIndex("by_lead_createdAt", (index) => index.eq("leadId", lead._id))
    .collect();
  if (entries.some((entry) => entry.callsMade > 0 || entry.demosGiven > 0)) return "recorded";
  return lead.firstContactDate?.trim() ? "firstDateOnly" : "none";
}

export const run = internalMutation({
  args: {
    dryRun: v.boolean(),
    includeFirstDateOnly: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    totals: v.optional(totalsValidator),
  },
  handler: async (ctx, args) => {
    const actor = (
      await ctx.db
        .query("users")
        .withIndex("by_profileKey", (index) => index.eq("profileKey", "admin"))
        .collect()
    ).find((user) => user.status === "active");
    if (!actor) throw new ConvexError("An active administrator is required for this backfill.");

    const page = await ctx.db.query("crm_leads").order("asc").paginate({
      cursor: args.cursor ?? null,
      numItems: BATCH_SIZE,
    });
    const totals: Totals = args.totals ?? {
      scanned: 0,
      eligible: 0,
      recorded: emptyBucket(),
      firstDateOnly: emptyBucket(),
      none: emptyBucket(),
    };
    const now = new Date().toISOString();

    for (const lead of page.page) {
      totals.scanned += 1;
      if (!lead.lastContactDate?.trim()) continue;
      if (isRecordArchived(lead) || !activeOpportunityLeadStatuses.has(lead.status)) continue;
      totals.eligible += 1;

      const deals = await ctx.db
        .query("crm_deals")
        .withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id))
        .collect();
      const linked = lead.primaryOpportunityId ? deals.find((deal) => deal._id === lead.primaryOpportunityId) : undefined;
      const primary = linked ?? choosePrimaryLeadOpportunity(deals);
      const outcome: keyof ReturnType<typeof emptyBucket> = !primary
        ? "create"
        : contactProbability(primary) !== primary.probability
          ? "move"
          : "unchanged";
      const evidence = await contactEvidence(ctx, lead, deals);
      totals[evidence][outcome] += 1;
      if (args.dryRun || outcome === "unchanged") continue;

      const trusted = evidence === "recorded" || (evidence === "firstDateOnly" && args.includeFirstDateOnly);
      if (trusted) {
        await reclassifyLeadOpportunity(ctx, lead, actor, REASON, { contacted: true }, now, { contactOnly: true });
      } else if (evidence === "none") {
        // An edit stamp, not contact: clear it so the lead no longer counts as contacted.
        await ctx.db.patch(lead._id, { lastContactDate: undefined });
        await appendAdminAuditEvent(ctx, {
          occurredAt: now,
          actorUserId: actor._id,
          actorDisplayName: actor.fullName,
          eventType: "lead.updated",
          aggregateType: "lead",
          aggregateId: lead._id,
          detail: `Cleared Last Contact Date ${lead.lastContactDate} on ${lead.name || lead.company}: no contact on record.`,
          data: { changedFields: ["lastContactDate"], before: lead.lastContactDate, reason: REASON },
          metadata: { source: "migration" },
        });
      }
    }

    const log = `Last-contact backfill${args.dryRun ? " (dry run)" : ""}: ${JSON.stringify(totals)}`;
    console.log(log + (page.isDone ? "; complete." : "; continuing."));
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.leadLastContactBackfill.run, {
        dryRun: args.dryRun,
        includeFirstDateOnly: args.includeFirstDateOnly,
        cursor: page.continueCursor,
        totals,
      });
    }
    return { ...totals, isDone: page.isDone };
  },
});
