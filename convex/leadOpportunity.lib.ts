import type { Doc, Id } from "./_generated/dataModel";
import { ConvexError } from "convex/values";
import { manualProbabilityError } from "./proformaRule";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { recordLeadActivity } from "./crmActivity.lib";
import {
  assertForecastProbability,
  stageForProbability,
  type ForecastProbability,
} from "./forecastShared";
import { choosePrimaryLeadOpportunity, hasLeadContactEvidence } from "./leadOpportunityRules.lib";
import { automaticProbability, contactProbability, type DealEvidence } from "./forecastRules.lib";
import { isCampaignQuote } from "./forecastCampaignValue.lib";
import { isApprovedRevision } from "./quoteReview.lib";
export {
  activeOpportunityLeadStatuses,
  choosePrimaryLeadOpportunity,
  hasLeadContactEvidence,
} from "./leadOpportunityRules.lib";

export async function resolvePrimaryLeadOpportunity(
  ctx: QueryCtx | MutationCtx,
  lead: Doc<"crm_leads">,
) {
  if (lead.primaryOpportunityId) {
    const linked = await ctx.db.get(lead.primaryOpportunityId);
    if (linked?.sourceLeadId === lead._id) return linked;
  }
  const linkedDeals = await ctx.db
    .query("crm_deals")
    .withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id))
    .collect();
  return choosePrimaryLeadOpportunity(linkedDeals);
}

function plusDaysFrom(iso: string, days: number) {
  const value = new Date(iso);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export async function ensurePrimaryLeadOpportunity(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  actor: Pick<Doc<"users">, "_id" | "fullName">,
  now = new Date().toISOString(),
) {
  const existing = await resolvePrimaryLeadOpportunity(ctx, lead);
  if (existing) {
    const needsPrimaryLink = lead.primaryOpportunityId !== existing._id;
    const needsValueSync = !existing.sourceQuoteId && existing.value !== lead.value;
    if (needsPrimaryLink) {
      await ctx.db.patch(lead._id, {
        primaryOpportunityId: existing._id,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    }
    if (needsValueSync) {
      await ctx.db.patch(existing._id, {
        value: lead.value,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
      return { ...existing, value: lead.value, updatedAt: now, updatedByUserId: actor._id };
    }
    return existing;
  }

  const probability: ForecastProbability = hasLeadContactEvidence(lead) ? 10 : 0;
  const dealId = await ctx.db.insert("crm_deals", {
    name: lead.company || lead.name,
    account: lead.company || lead.name,
    organizationId: lead.organizationId,
    contactName: lead.contactName || lead.name,
    contactEmail: lead.email,
    stage: stageForProbability(probability),
    status: "On Track",
    value: lead.value,
    probability,
    closeDate: plusDaysFrom(now, 30),
    ownerName: lead.ownerName || actor.fullName,
    leadSource: lead.leadSource || lead.source,
    productId: "",
    quantity: 1,
    sourceLeadId: lead._id,
    lastActivityAt: lead.lastActivityAt,
    createdAt: now,
    updatedAt: now,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });
  await ctx.db.patch(lead._id, {
    primaryOpportunityId: dealId,
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "forecast.imported",
    aggregateType: "forecast",
    aggregateId: dealId,
    detail: `Created the primary opportunity for lead ${lead.company || lead.name}.`,
    data: { sourceType: "lead", sourceId: lead._id, productId: null, probability },
    metadata: { source: "lead-opportunity-lifecycle" },
  });
  const created = await ctx.db.get(dealId);
  if (!created) throw new Error("The primary opportunity could not be loaded after creation.");
  return created;
}

export async function setLeadOpportunityProbability(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  actor: Pick<Doc<"users">, "_id" | "fullName">,
  requestedProbability: number,
  options: { automatic: boolean; reason: string; now?: string },
) {
  const probability = assertForecastProbability(requestedProbability);
  const now = options.now ?? new Date().toISOString();
  const deal = await ensurePrimaryLeadOpportunity(ctx, lead, actor, now);
  if (!options.automatic) {
    const blocked = await manualProbabilityError(ctx, deal._id, probability, deal.probability);
    if (blocked) throw new ConvexError(blocked);
  }
  if (options.automatic && probability <= deal.probability) {
    return { dealId: deal._id, probability: deal.probability, changed: false };
  }
  if (probability === deal.probability) {
    return { dealId: deal._id, probability, changed: false };
  }
  await ctx.db.patch(deal._id, {
    probability,
    stage: stageForProbability(probability),
    status:
      probability === 100 ? "Closed Won" : deal.status === "Closed Won" ? "On Track" : deal.status,
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  if (!options.automatic) await recordLeadActivity(ctx, lead._id, now);
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "forecast.probability_changed",
    aggregateType: "forecast",
    aggregateId: deal._id,
    detail: `${options.automatic ? "Automatically changed" : "Changed"} ${deal.account} from ${deal.probability}% to ${probability}%.`,
    data: {
      before: deal.probability,
      after: probability,
      leadId: lead._id,
      reason: options.reason,
    },
    metadata: { source: options.automatic ? "automation" : "lead-classifier" },
  });
  return { dealId: deal._id, probability, changed: true };
}

export async function upgradeLinkedDealOpportunity(
  ctx: MutationCtx,
  dealId: Id<"crm_deals"> | undefined,
  actor: Pick<Doc<"users">, "_id" | "fullName">,
  probability: ForecastProbability,
  reason: string,
) {
  if (!dealId) return { changed: false };
  const deal = await ctx.db.get(dealId);
  if (!deal || probability <= deal.probability) return { changed: false };
  const now = new Date().toISOString();
  await ctx.db.patch(deal._id, {
    probability,
    stage: stageForProbability(probability),
    status:
      probability === 100 ? "Closed Won" : deal.status === "Closed Won" ? "On Track" : deal.status,
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "forecast.probability_changed",
    aggregateType: "forecast",
    aggregateId: deal._id,
    detail: `Automatically changed ${deal.account} from ${deal.probability}% to ${probability}%.`,
    data: { before: deal.probability, after: probability, reason },
    metadata: { source: "automation" },
  });
  return { changed: true };
}

type Actor = Pick<Doc<"users">, "_id" | "fullName">;

/** Durable evidence for the probability ladder (forecastRules.lib.ts). `hint` adds an event being recorded now. */
export async function loadDealEvidence(
  ctx: QueryCtx | MutationCtx,
  deal: Doc<"crm_deals">,
  hint: Partial<DealEvidence> = {},
): Promise<DealEvidence> {
  const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  const quotes = (
    await ctx.db
      .query("crm_quotes")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
      .collect()
  ).filter(isCampaignQuote);
  const hasApprovedQuote = quotes.some((quote) => isApprovedRevision(quote));
  const hasPendingQuote = quotes.some((quote) => !isApprovedRevision(quote));

  const contacted =
    Boolean(hint.contacted) ||
    Boolean(deal.lastContactedAt) ||
    Boolean(lead && hasLeadContactEvidence(lead));

  let demoCompleted = Boolean(hint.demoCompleted);
  if (!demoCompleted) {
    const dealDemos = await ctx.db
      .query("crm_demos")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
      .collect();
    demoCompleted = dealDemos.some((demo) => demo.status === "Completed");
  }
  if (!demoCompleted && lead) {
    const leadDemos = await ctx.db
      .query("crm_demos")
      .withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id))
      .collect();
    demoCompleted = leadDemos.some((demo) => demo.status === "Completed");
  }
  if (!demoCompleted) {
    const dealEntries = await ctx.db
      .query("crm_deal_activity_entries")
      .withIndex("by_deal_createdAt", (index) => index.eq("dealId", deal._id))
      .collect();
    demoCompleted = dealEntries.some((entry) => entry.demosGiven > 0);
  }
  if (!demoCompleted && lead) {
    const leadEntries = await ctx.db
      .query("crm_lead_activity_entries")
      .withIndex("by_lead_createdAt", (index) => index.eq("leadId", lead._id))
      .collect();
    demoCompleted = leadEntries.some((entry) => entry.demosGiven > 0);
  }

  return {
    contacted,
    demoCompleted,
    hasPendingQuote: Boolean(hint.hasPendingQuote) || hasPendingQuote,
    hasApprovedQuote: Boolean(hint.hasApprovedQuote) || hasApprovedQuote,
  };
}

export async function writeDealProbability(
  ctx: MutationCtx,
  deal: Doc<"crm_deals">,
  actor: Actor,
  probability: ForecastProbability,
  options: { reason: string; source: string; automatic: boolean; now?: string },
) {
  const now = options.now ?? new Date().toISOString();
  await ctx.db.patch(deal._id, {
    probability,
    stage: stageForProbability(probability),
    status:
      probability === 100 ? "Closed Won" : deal.status === "Closed Won" ? "On Track" : deal.status,
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "forecast.probability_changed",
    aggregateType: "forecast",
    aggregateId: deal._id,
    detail: `${options.automatic ? "Automatically changed" : "Changed"} ${deal.account} from ${deal.probability}% to ${probability}%.`,
    data: { before: deal.probability, after: probability, reason: options.reason },
    metadata: { source: options.source },
  });
}

/** Applies the automatic ladder rules to one deal after a lifecycle event. */
export async function reclassifyDealOpportunity(
  ctx: MutationCtx,
  dealId: Id<"crm_deals"> | undefined,
  actor: Actor,
  reason: string,
  hint: Partial<DealEvidence> = {},
  now?: string,
  /** `contactOnly`: a contact event, which only moves 0% to 10% (contactProbability). */
  options: { quoteEvent?: boolean; contactOnly?: boolean } = {},
) {
  if (!dealId) return { changed: false as const };
  const deal = await ctx.db.get(dealId);
  if (!deal) return { changed: false as const };
  const next = assertForecastProbability(
    options.contactOnly
      ? contactProbability(deal)
      : automaticProbability(deal, await loadDealEvidence(ctx, deal, hint), options),
  );
  if (next === deal.probability) return { changed: false as const, probability: next };
  await writeDealProbability(ctx, deal, actor, next, {
    reason,
    source: "automation",
    automatic: true,
    now,
  });
  return { changed: true as const, probability: next };
}

/** Ensures the lead's primary opportunity exists, then applies the automatic ladder rules. */
export async function reclassifyLeadOpportunity(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  actor: Actor,
  reason: string,
  hint: Partial<DealEvidence> = {},
  now = new Date().toISOString(),
  options: { contactOnly?: boolean } = {},
) {
  const deal = await ensurePrimaryLeadOpportunity(ctx, lead, actor, now);
  const result = await reclassifyDealOpportunity(ctx, deal._id, actor, reason, hint, now, options);
  return { dealId: deal._id, ...result };
}
