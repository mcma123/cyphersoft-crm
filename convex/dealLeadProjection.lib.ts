import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export const sharedDealLeadKeys = ["firstName", "lastName", "title", "phone", "mobile", "leadStatus", "rating", "firstContactDate", "lastContactDate", "numberOfTimesContacted", "organizationType", "terms", "streetAddress", "state", "leadConversionTime", "overallSalesDuration"] as const;

export function leadDetailsForDeal(lead?: Doc<"crm_leads"> | null) {
  return Object.fromEntries(sharedDealLeadKeys.map(key => [key, String(lead?.[key] ?? (key === "leadStatus" ? lead?.status ?? "" : ""))]));
}

export function sharedDealProjection(lead: Doc<"crm_leads">) {
  return {
    account: lead.company,
    contactName: lead.contactName || lead.name,
    contactEmail: lead.email,
    ownerName: lead.leadOwner || lead.ownerName,
    description: lead.description ?? "",
    leadSource: lead.leadSource || lead.source,
    organizationId: lead.organizationId,
  };
}

export async function syncLeadDealDetails(ctx: MutationCtx, lead: Doc<"crm_leads">) {
  const deals = await ctx.db.query("crm_deals").withIndex("by_sourceLeadId", q => q.eq("sourceLeadId", lead._id)).collect();
  for (const deal of deals) await ctx.db.patch(deal._id, {
    ...sharedDealProjection(lead), updatedAt: lead.updatedAt, updatedByUserId: lead.updatedByUserId,
  });
}
