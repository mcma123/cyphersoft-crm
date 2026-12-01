import { internalMutation, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { historicalUserActivity, latestActivityTimestamp, recordDealActivity, recordLeadActivity } from "./crmActivity.lib";

async function auditTimes(ctx: MutationCtx, aggregateType: "lead" | "deal" | "forecast" | "quote" | "invoice", aggregateId: string) {
  const events = await ctx.db.query("audit_events").withIndex("by_aggregate", q => q.eq("aggregateType", aggregateType).eq("aggregateId", aggregateId)).collect();
  return events.map(historicalUserActivity);
}

export async function backfillActivityBatch(ctx: MutationCtx, args: { phase: "leads" | "deals"; cursor: string | null; limit?: number }) {
  const page = await ctx.db.query(args.phase === "leads" ? "crm_leads" : "crm_deals").order("asc").paginate({ cursor: args.cursor, numItems: Math.min(50, Math.max(1, Math.floor(args.limit ?? 25))) });
  // Older detail activity may predate the dedicated entry tables.
  const legacyActivity = (await Promise.all(["activity.logged", "activity.updated"].map(eventType =>
    ctx.db.query("audit_events").withIndex("by_eventType", q => q.eq("eventType", eventType as "activity.logged" | "activity.updated")).collect()))).flat();
  let updated = 0;
  for (const document of page.page) {
    if (args.phase === "leads") {
      const lead = document as Doc<"crm_leads">;
      const entries = await ctx.db.query("crm_lead_activity_entries").withIndex("by_lead_createdAt", q => q.eq("leadId", lead._id)).collect();
      const time = latestActivityTimestamp(lead.lastActivityAt, ...(await auditTimes(ctx, "lead", lead._id)),
        ...entries.map(e => e.createdAt), ...lead.notes.map(n => n.createdAt),
        ...legacyActivity.filter(e => e.data?.leadId === lead._id).map(historicalUserActivity));
      if (time && await recordLeadActivity(ctx, lead._id, time)) updated++;
    } else {
      const deal = document as Doc<"crm_deals">;
      const [entries, notes, quotes, emailActivities, lead] = await Promise.all([
        ctx.db.query("crm_deal_activity_entries").withIndex("by_deal_createdAt", q => q.eq("dealId", deal._id)).collect(),
        ctx.db.query("crm_forecast_notes").withIndex("by_deal", q => q.eq("dealId", deal._id)).collect(),
        ctx.db.query("crm_quotes").withIndex("by_sourceDealId", q => q.eq("sourceDealId", deal._id)).collect(),
        ctx.db.query("crm_forecast_email_activities").withIndex("by_deal", q => q.eq("dealId", deal._id)).collect(),
        deal.sourceLeadId ? ctx.db.get(deal.sourceLeadId) : null,
      ]);
      const times = [deal.lastActivityAt, deal.lastContactedAt, lead?.lastActivityAt,
        ...(await auditTimes(ctx, "deal", deal._id)), ...(await auditTimes(ctx, "forecast", deal._id)),
        ...entries.map(e => e.createdAt), ...notes.map(n => n.createdAt),
        ...legacyActivity.filter(e => e.data?.dealId === deal._id).map(historicalUserActivity),
        ...emailActivities.map(e => e.acceptedAt),
      ];
      for (const quote of quotes) {
        times.push(quote.lastSentAt, ...(await auditTimes(ctx, "quote", quote._id)));
        const invoices = await ctx.db.query("crm_invoices").withIndex("by_sourceQuoteId", q => q.eq("sourceQuoteId", quote._id)).collect();
        for (const invoice of invoices) times.push(...(await auditTimes(ctx, "invoice", invoice._id)));
      }
      for (const email of emailActivities) {
        if (email.acceptedAt || !email.providerEmailId || email.status === "queued" || email.status === "failed") continue;
        const events = await ctx.db.query("audit_events").withIndex("by_aggregate", q => q.eq("aggregateType", "forecast").eq("aggregateId", email.campaignId)).collect();
        times.push(...events.filter(event => event.eventType === "forecast.campaign_sent" && event.data?.sentCount > 0).map(event => event.occurredAt));
      }
      // No guessed campaign send time: updatedAt can be a later provider callback.
      const time = latestActivityTimestamp(...times);
      if (time && await recordDealActivity(ctx, deal._id, time)) updated++;
    }
  }
  return { updated, scanned: page.page.length, cursor: page.continueCursor, isDone: page.isDone };
}

export const backfill = internalMutation({
  args: { actorUserId: v.id("users"), phase: v.union(v.literal("leads"), v.literal("deals")), cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor || actor.status !== "active" || actor.profileKey !== "admin") throw new ConvexError("Administrator access required.");
    return backfillActivityBatch(ctx, args);
  },
});
