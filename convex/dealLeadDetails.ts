import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { canonicalizeLeadInput, findAssignableOwnerByName } from "./leads";
import { canAssignLeads, isAssignableLeadOwner } from "./leadOwnership.lib";
import { sharedDealLeadKeys, syncLeadDealDetails } from "./dealLeadProjection.lib";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { resolvePrimaryLeadOpportunity } from "./leadOpportunity.lib";

const optionalText = v.optional(v.string());
const sharedFieldValidators = Object.fromEntries(sharedDealLeadKeys.map(key => [key, optionalText])) as
  Record<typeof sharedDealLeadKeys[number], typeof optionalText>;
export const dealLeadValidators = {
  leadDetails: v.optional(v.object(sharedFieldValidators)),
  ownerUserId: v.optional(v.id("users")),
};

type SharedInput = {
  account: string; contactName?: string; contactEmail?: string; ownerName?: string;
  ownerUserId?: Id<"users">; description?: string; leadSource?: string;
  leadDetails?: Partial<Record<typeof sharedDealLeadKeys[number], string>>; value?: number;
};

export async function saveDealLead(ctx: MutationCtx, actor: Doc<"users">, input: SharedInput, deal?: Doc<"crm_deals">) {
  if (!canAssignLeads(actor.profileKey)) throw new ConvexError("You do not have permission to edit shared lead details.");
  const existing = deal?.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  if (deal?.sourceLeadId && !existing) throw new ConvexError("The linked lead could not be found.");
  if (input.contactEmail?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail.trim())) {
    throw new ConvexError("Enter a valid email address.");
  }
  const owner = input.ownerUserId ? await ctx.db.get(input.ownerUserId)
    : existing?.ownerUserId ? await ctx.db.get(existing.ownerUserId)
    : existing ? await findAssignableOwnerByName(ctx, existing.leadOwner || existing.ownerName) : actor;
  if ((!existing || input.ownerUserId) && (!owner || !isAssignableLeadOwner(owner))) {
    throw new ConvexError("Select an active user who can work with leads as the Lead Owner.");
  }
  const ownerName = owner?.fullName ?? existing?.leadOwner ?? existing?.ownerName ?? actor.fullName;
  const details = { ...existing, ...input.leadDetails };
  if (details.terms && !["Third term", "Fourth term"].includes(details.terms)) {
    throw new ConvexError("Select Three Term or Four Term.");
  }
  const number = (key: "numberOfTimesContacted" | "leadConversionTime" | "overallSalesDuration") => {
    const raw = details[key];
    if (raw === undefined || raw === "") return undefined;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) throw new ConvexError(`${key} must be a non-negative number.`);
    return value;
  };
  const lead = await canonicalizeLeadInput(ctx, {
    ...existing, ...input.leadDetails,
    firstName: details.firstName ?? "", lastName: details.lastName ?? "",
    company: input.account, contactName: input.contactName, email: input.contactEmail ?? "",
    leadOwner: ownerName,
    // An existing Lead's Description is read-only "Lead source details"; only a new Lead takes it.
    description: existing ? existing.description : input.description, leadSource: input.leadSource,
    terms: (details.terms || undefined) as "Third term" | "Fourth term" | undefined,
    numberOfTimesContacted: number("numberOfTimesContacted"),
    leadConversionTime: number("leadConversionTime"), overallSalesDuration: number("overallSalesDuration"),
  }, actor.fullName, { requireContactDetails: !deal });
  const now = new Date().toISOString();
  // Primary opportunity value is mirrored on its lead so later lead edits cannot reset it.
  const primary = existing ? await resolvePrimaryLeadOpportunity(ctx, existing) : null;
  const value = !existing || primary?._id === deal?._id ? input.value ?? existing?.value ?? 0 : existing.value;
  // Last Contact Date is read-only here; recordLeadActivity refreshes it.
  const record = { ...lead, lastContactDate: existing?.lastContactDate, value, annualRevenue: value, ownerUserId: owner?._id ?? existing?.ownerUserId, organizationId: lead.organizationId ?? existing?.organizationId ?? deal?.organizationId,
    updatedAt: now, updatedByUserId: actor._id };
  const id = existing ? existing._id : await ctx.db.insert("crm_leads", {
    ...record, notes: [], createdAt: now, createdByUserId: actor._id, primaryOpportunityId: deal?._id,
  });
  if (existing) await ctx.db.patch(id, record);
  if (existing && primary && !existing.primaryOpportunityId) await ctx.db.patch(id, { primaryOpportunityId: primary._id });
  if (deal && !deal.sourceLeadId) await ctx.db.patch(deal._id, { sourceLeadId: id });
  const saved = (await ctx.db.get(id))!;
  await syncLeadDealDetails(ctx, saved);
  await appendAdminAuditEvent(ctx, { occurredAt: now, actorUserId: actor._id, actorDisplayName: actor.fullName,
    eventType: existing ? "lead.updated" : "lead.created", aggregateType: "lead", aggregateId: id,
    detail: "Saved shared lead information from Deals.", data: { changedFields: Object.keys(record) }, metadata: { source: "deal-form" } });
  return saved;
}
