// One-time Campaigns cleanup: merge duplicate opportunities for the same school.
// When a school has a quote-less opportunity (usually the Lead's, with the contact) and a
// separate opportunity that holds the quote (usually a legacy quote import with no contact),
// the quotes move onto the Lead's opportunity and the emptied copy is archived (restorable).
// Run with `npx convex run forecastOpportunityCleanup:mergeDuplicateSchoolOpportunities
// '{"actorUserId":"...","dryRun":true}'` and review the plan before running with dryRun false.
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { visibleForecastDeals } from "./forecast";
import { groupCampaignQuotesByDeal } from "./forecastCampaignValue.lib";
import { stageForProbability, type ForecastProbability } from "./forecastShared";
import { syncQuoteOpportunity } from "./quoteOpportunitySync";

type Action =
  | { kind: "move_quotes"; school: string; quotes: string[]; from: string; to: string; probability: number }
  | { kind: "archive_empty_copy"; school: string; deal: string; reason: string }
  | { kind: "relink_orphan_quote"; school: string; quote: string; to: string }
  | { kind: "skipped"; school: string; reason: string };

function norm(value: string | undefined | null) {
  return (value ?? "").trim().toLowerCase();
}

export const mergeDuplicateSchoolOpportunities = internalMutation({
  args: { actorUserId: v.id("users"), dryRun: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor) throw new Error("Actor not found.");
    const [allDeals, quotes, leads, schools] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_schools").collect(),
    ]);
    const schoolNameById = new Map(schools.map((school) => [String(school._id), school.name]));
    const leadById = new Map(leads.map((lead) => [String(lead._id), lead]));
    const dealById = new Map(allDeals.map((deal) => [String(deal._id), deal]));
    const visible = (await visibleForecastDeals(ctx, allDeals)).filter((deal) => deal.status !== "Closed Lost");
    const quotesByDeal = groupCampaignQuotesByDeal(quotes);
    const anyQuoteDealIds = new Set(quotes.filter((quote) => quote.sourceDealId).map((quote) => String(quote.sourceDealId)));
    // A deal belongs to a school by its school record or by name; copies often differ in one of them.
    const schoolKeys = (deal: Doc<"crm_deals">) => {
      const schoolId = deal.schoolId ?? (deal.sourceLeadId ? leadById.get(String(deal.sourceLeadId))?.schoolId : undefined);
      return [
        schoolId ? `id:${schoolId}` : null,
        `name:${norm(deal.account)}`,
        schoolId ? `name:${norm(schoolNameById.get(String(schoolId)))}` : null,
      ].filter((key): key is string => Boolean(key) && key !== "name:");
    };
    const parent = new Map<string, string>();
    const find = (key: string): string => {
      const next = parent.get(key) ?? key;
      if (next === key) return key;
      const root = find(next);
      parent.set(key, root);
      return root;
    };
    for (const deal of visible) {
      const [first, ...rest] = [`deal:${deal._id}`, ...schoolKeys(deal)];
      for (const key of rest) parent.set(find(key), find(first));
    }
    const groups = new Map<string, Doc<"crm_deals">[]>();
    for (const deal of visible) {
      const root = find(`deal:${deal._id}`);
      groups.set(root, [...(groups.get(root) ?? []), deal]);
    }

    const actions: Action[] = [];
    const now = new Date().toISOString();
    const touchedTargets = new Set<Id<"crm_deals">>();
    const archive = async (deal: Doc<"crm_deals">, reason: string, school: string) => {
      actions.push({ kind: "archive_empty_copy", school, deal: `${deal.name} (${deal.probability}%, R${Math.round(deal.value)})`, reason });
      if (args.dryRun) return;
      await ctx.db.patch(deal._id, { archivedAt: now, archivedByUserId: actor._id, updatedAt: now, updatedByUserId: actor._id });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now, actorUserId: actor._id, actorDisplayName: actor.fullName, eventType: "deal.archived",
        aggregateType: "deal", aggregateId: deal._id,
        detail: `Archived duplicate opportunity ${deal.name}: ${reason}`,
        data: { cleanup: "forecast-duplicate-merge" }, metadata: { source: "forecast-cleanup" },
      });
    };

    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const school = group[0].account;
      const quoted = group.filter((deal) => quotesByDeal.has(String(deal._id)));
      const empty = group.filter((deal) => !quotesByDeal.has(String(deal._id)));
      if (!quoted.length || !empty.length) continue;
      const leadEmpty = empty.filter((deal) => deal.sourceLeadId);
      const standaloneQuoted = quoted.filter((deal) => !deal.sourceLeadId);

      if (leadEmpty.length > 1) {
        actions.push({ kind: "skipped", school, reason: `${leadEmpty.length} lead opportunities without quotes; merge the leads first.` });
        continue;
      }
      if (leadEmpty.length === 1) {
        const target = leadEmpty[0];
        const source = [...standaloneQuoted].sort(
          (left, right) => right.probability - left.probability || right.updatedAt.localeCompare(left.updatedAt),
        )[0];
        if (!source) {
          actions.push({ kind: "skipped", school, reason: "the quotes already belong to another lead's opportunity." });
          continue;
        }
        const sourceQuotes = quotes.filter((quote) => String(quote.sourceDealId) === String(source._id));
        const probability = Math.max(target.probability, source.probability) as ForecastProbability;
        actions.push({
          kind: "move_quotes", school, quotes: sourceQuotes.map((quote) => quote.quoteNumber ?? String(quote._id)),
          from: `${source.name} (${source.probability}%)`, to: `${target.name} (lead opportunity, ${target.contactName || "no contact"})`, probability,
        });
        if (!args.dryRun) {
          for (const quote of sourceQuotes) {
            await ctx.db.patch(quote._id, { sourceDealId: target._id, updatedAt: now, updatedByUserId: actor._id });
          }
          await ctx.db.patch(target._id, {
            probability,
            stage: stageForProbability(probability),
            ...(probability === 100 ? { status: "Closed Won" as const } : {}),
            updatedAt: now,
            updatedByUserId: actor._id,
          });
          touchedTargets.add(target._id);
        }
        await archive(source, `its quotes moved to the lead opportunity for ${school}.`, school);
        continue;
      }
      // Only standalone copies: copies that never had any quote are empty duplicates. Copies whose
      // own quote was declined or archived are left alone (Campaigns already hides them at 50%+).
      for (const deal of empty) {
        if (anyQuoteDealIds.has(String(deal._id)) || deal.probability >= 100) continue;
        await archive(deal, `another opportunity for ${school} holds the quote.`, school);
      }
    }

    // Quotes whose opportunity no longer exists go to the school's single visible lead opportunity.
    for (const quote of quotes) {
      if (!quote.sourceDealId || dealById.has(String(quote.sourceDealId)) || quote.archivedAt) continue;
      const candidates = visible.filter(
        (deal) => deal.sourceLeadId && (String(deal.schoolId ?? "") === String(quote.schoolId ?? "-") || norm(deal.account) === norm(quote.schoolName)),
      );
      if (candidates.length !== 1) {
        actions.push({ kind: "skipped", school: quote.schoolName, reason: `orphan quote ${quote.quoteNumber} has ${candidates.length} possible opportunities.` });
        continue;
      }
      actions.push({ kind: "relink_orphan_quote", school: quote.schoolName, quote: quote.quoteNumber ?? String(quote._id), to: candidates[0].name });
      if (!args.dryRun) {
        await ctx.db.patch(quote._id, { sourceDealId: candidates[0]._id, updatedAt: now, updatedByUserId: actor._id });
        touchedTargets.add(candidates[0]._id);
      }
    }

    if (!args.dryRun) {
      for (const dealId of touchedTargets) await syncQuoteOpportunity(ctx, dealId, actor._id);
    }
    return { dryRun: args.dryRun, actions };
  },
});
