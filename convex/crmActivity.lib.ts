import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { dateKeyInTimeZone } from "./activityCounters";
import { getWorkspaceTimeZone } from "./demoScheduling";

export async function successfulSendRecorded(ctx: MutationCtx, aggregateType: "lead" | "deal" | "quote" | "invoice", aggregateId: string, providerId: string) {
  const events = await ctx.db.query("audit_events").withIndex("by_aggregate", q => q.eq("aggregateType", aggregateType).eq("aggregateId", aggregateId)).collect();
  return events.some(event => event.eventType === `${aggregateType}.email_sent` && (event.data?.providerEmailId === providerId || event.data?.emailId === providerId));
}

// Date-only legacy fields cannot establish a contact time.
export function latestActivityTimestamp(...values: Array<string | null | undefined>): string | null {
  const times = values.filter((value): value is string => Boolean(value && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)))
    .map(value => Date.parse(value)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

export function historicalUserActivity(event: { eventType: string; occurredAt: string; metadata?: { source?: string }; data?: { automatic?: boolean } }) {
  if (/import|backfill|migration|reconciliation/i.test(event.metadata?.source ?? "") || event.metadata?.source === "automation" || event.data?.automatic) return null;
  return new Set(["lead.updated", "lead.reassigned", "lead.merged", "lead.email_sent", "lead.whatsapp_opened", "lead.whatsapp_sent", "deal.email_sent", "deal.whatsapp_sent",
    "forecast.probability_changed", "forecast.note_added", "quote.email_sent", "invoice.email_sent", "activity.logged", "activity.updated"])
    .has(event.eventType) ? latestActivityTimestamp(event.occurredAt) : null;
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** The workspace day of a user update, or null when the stored Last Contact is already as recent. */
async function nextLastContactDate(ctx: MutationCtx, current: string | undefined, occurredAt: string) {
  const time = latestActivityTimestamp(occurredAt);
  if (!time) return null;
  const day = dateKeyInTimeZone(new Date(time), await getWorkspaceTimeZone(ctx));
  // Older free-text values ("19 Oct, 14:30") are replaced by the canonical day.
  return current && DATE_KEY.test(current) && current >= day ? null : day;
}

// Only real contact (an email sent, a logged call, WhatsApp, a booked demo) on a Lead, or on a Deal
// linked to it, sets the Lead's Last Contact Date. Ordinary edits, notes and reassignment do not, so
// Last Contact Date counts as "contacted" evidence (hasLeadContactEvidence) and implies at least 10%.
async function touchLeadLastContact(ctx: MutationCtx, leadId: Id<"crm_leads">, occurredAt: string) {
  const lead = await ctx.db.get(leadId);
  if (!lead) return;
  const lastContactDate = await nextLastContactDate(ctx, lead.lastContactDate, occurredAt);
  if (lastContactDate) await ctx.db.patch(leadId, { lastContactDate });
}

export async function recordDealActivity(ctx: MutationCtx, dealId: Id<"crm_deals"> | undefined, occurredAt: string, contact = false) {
  if (!dealId) return false;
  const deal = await ctx.db.get(dealId);
  if (!deal) return false;
  if (contact && deal.sourceLeadId) await touchLeadLastContact(ctx, deal.sourceLeadId, occurredAt);
  const lastActivityAt = latestActivityTimestamp(deal.lastActivityAt, deal.lastContactedAt, occurredAt);
  if (!lastActivityAt) return false;
  const lastContactedAt = contact ? latestActivityTimestamp(deal.lastContactedAt, occurredAt) : deal.lastContactedAt;
  if (lastActivityAt === deal.lastActivityAt && lastContactedAt === deal.lastContactedAt) return false;
  await ctx.db.patch(dealId, { lastActivityAt, ...(contact && lastContactedAt ? { lastContactedAt } : {}) });
  return true;
}

export async function recordLeadActivity(ctx: MutationCtx, leadId: Id<"crm_leads">, occurredAt: string, contact = false) {
  const lead = await ctx.db.get(leadId);
  if (!lead) return false;
  const lastActivityAt = latestActivityTimestamp(lead.lastActivityAt, occurredAt);
  if (!lastActivityAt) return false;
  const lastContactDate = contact ? await nextLastContactDate(ctx, lead.lastContactDate, occurredAt) : null;
  const changed = lead.lastActivityAt !== lastActivityAt;
  if (changed || lastContactDate) await ctx.db.patch(leadId, { lastActivityAt, ...(lastContactDate ? { lastContactDate } : {}) });
  const deals = await ctx.db.query("crm_deals").withIndex("by_sourceLeadId", q => q.eq("sourceLeadId", leadId)).collect();
  for (const deal of deals) await recordDealActivity(ctx, deal._id, lastActivityAt, false);
  // A delayed contact event must retain its original contact time, not a newer edit time.
  if (contact) for (const deal of deals) await recordDealActivity(ctx, deal._id, occurredAt, true);
  return changed;
}
