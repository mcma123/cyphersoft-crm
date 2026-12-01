// One-off: puts an owner's tagged leads back to 0% "Uncontacted" so they can be worked from the
// 0% filter (2026-11-26: Mcmarsh's "Support Your School information session 24 Nov" AI Lab
// registrants, before WhatsApp follow-up). Each lead's primary opportunity goes to 0%
// (audited as forecast.probability_changed), and the contact evidence that registration stamped
// (lead lastContactDate, deal lastContactedAt) is cleared so automation doesn't lift it back to
// 10% until real contact happens (a WhatsApp send moves 0% -> 10%). Leads with real contact on
// record (contact count, first contact date), archived leads, and opportunities above 10% are
// skipped. Idempotent.
//
//   npx convex run leadUncontactedReset:run '{"ownerUserId":"...","tag":"...","dryRun":true}'
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { writeDealProbability } from "./leadOpportunity.lib";

export const run = internalMutation({
  args: { ownerUserId: v.id("users"), tag: v.string(), dryRun: v.boolean() },
  handler: async (ctx, args) => {
    const owner = await ctx.db.get(args.ownerUserId);
    if (!owner) throw new Error("Owner not found.");
    const leads = (await ctx.db.query("crm_leads").collect()).filter(
      (lead) => lead.ownerUserId === args.ownerUserId && lead.tag === args.tag,
    );
    const now = new Date().toISOString();
    const result = { matched: leads.length, reset: 0, alreadyUncontacted: 0, skipped: [] as string[] };
    for (const lead of leads) {
      const label = `${lead.company || lead.name} (${lead._id})`;
      const deal = lead.primaryOpportunityId ? await ctx.db.get(lead.primaryOpportunityId) : null;
      if (lead.archivedAt) {
        result.skipped.push(`${label}: archived`);
        continue;
      }
      if ((lead.numberOfTimesContacted ?? 0) > 0 || lead.firstContactDate?.trim()) {
        result.skipped.push(`${label}: has contact on record`);
        continue;
      }
      if (!deal || deal.sourceLeadId !== lead._id) {
        result.skipped.push(`${label}: no primary opportunity`);
        continue;
      }
      if (deal.probability > 10 || deal.status === "Closed Lost") {
        result.skipped.push(`${label}: opportunity at ${deal.probability}% / ${deal.status}`);
        continue;
      }
      if (deal.probability === 0 && !lead.lastContactDate && !deal.lastContactedAt) {
        result.alreadyUncontacted += 1;
        continue;
      }
      result.reset += 1;
      if (args.dryRun) continue;
      await ctx.db.patch(lead._id, { lastContactDate: undefined, updatedAt: now });
      await ctx.db.patch(deal._id, { lastContactedAt: undefined });
      if (deal.probability !== 0) {
        await writeDealProbability(ctx, deal, owner, 0, {
          reason: "reset-to-uncontacted",
          source: "data-fix",
          automatic: false,
          now,
        });
      }
    }
    console.log(JSON.stringify({ dryRun: args.dryRun, ...result }));
    return result;
  },
});
