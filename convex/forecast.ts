import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
import { manualProbabilityError } from "./proformaRule";
import { personalizeEmailDocument } from "./emailDocument.lib";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { isRecordArchived } from "./recordArchive.lib";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { latestActivityTimestamp, recordDealActivity } from "./crmActivity.lib";
import { noteMentionsWhatsApp } from "./leadActivity.lib";
import { getUserEmailSender } from "./emailSenderSettingsData";
import {
  canEditForecast,
  requireForecastAdmin,
  requireForecastDeleter,
  requireForecastEditor,
  requireForecastViewer,
} from "./forecastAccess";
import {
  assertForecastProbability,
  forecastProbabilities,
  forecastProbabilityValidator,
  isValidEmail,
  migrationProbability,
  normalizeTemplateText,
  renderTemplate,
  stageForProbability,
  validateTemplateVariables,
  type ForecastProbability,
  type TemplateVariables,
} from "./forecastShared";
import {
  buildForecastEmailAudience,
  buildForecastEmailSuppressionMap,
  normalizeForecastRecipientEmail,
  suppressionReasonLabel,
} from "./forecastEmailSuppression";
import {
  isForecastImportedLeadOpportunity,
  paginateForecastOpportunities,
} from "./forecastOpportunity.lib";
import { normalizeListSort, sortRecords } from "./listSort.lib";
import { normalizeLossReason } from "./lossReasons.lib";
import { loadOptions } from "./dropdownOptions";
import { uniqueBulkUpdateBatch } from "./bulkUpdate.lib";
import {
  DEFAULT_FORECAST_SORT,
  FORECAST_SORT_ACCESSORS,
  FORECAST_SORT_OPTIONS,
} from "./forecastSort.lib";
import {
  campaignOpportunityValue,
  groupCampaignQuotesByDeal,
  isCampaignQuote,
  isCampaignVisible,
} from "./forecastCampaignValue.lib";
import { effectiveReviewStatus, isApprovedRevision, quoteApprovalBucket } from "./quoteReview.lib";
import {
  approvedPipelineValue,
  approvedQuoteTotalsByDeal,
  isRawPipelineContributor,
  isWeightedPipelineProbability,
  summarizeCampaignPipeline,
  countActiveForecastOpportunities,
} from "./forecastPipeline.lib";
import {
  activeOpportunityLeadStatuses,
  choosePrimaryLeadOpportunity,
  reclassifyDealOpportunity,
  resolvePrimaryLeadOpportunity,
} from "./leadOpportunity.lib";
import { externalDisplayName } from "./ownerMatching.lib";
import { preferredLeadSource } from "./forecastDashboard.lib";

const selectionValidator = v.object({
  productId: v.id("crm_products"),
  templateId: v.id("crm_forecast_email_templates"),
});

function plusDays(days: number) {
  const value = new Date();
  value.setDate(value.getDate() + days);
  return value.toISOString().slice(0, 10);
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? "";
}

function mapOpportunity(
  deal: Doc<"crm_deals">,
  product: Doc<"crm_products"> | null,
  approvedQuoteTotals: ReadonlyMap<string, number> = new Map(),
) {
  const probability = forecastProbabilities.includes(deal.probability as ForecastProbability)
    ? (deal.probability as ForecastProbability)
    : migrationProbability(deal.stage, deal.status);
  return {
    id: deal._id,
    name: deal.name,
    account: deal.account,
    organizationId: deal.organizationId ?? null,
    contactName: deal.contactName,
    contactEmail: deal.contactEmail,
    probability,
    sourceQuoteId: deal.sourceQuoteId ?? null,
    quoteProducts: deal.quoteProducts ?? [],
    value: deal.value,
    weightedValue: approvedPipelineValue(
      { id: String(deal._id), probability, value: deal.value },
      approvedQuoteTotals,
    ),
    ownerName: deal.ownerName,
    productId: product?._id ?? null,
    productName: deal.quoteProducts?.length ? deal.quoteProducts.map(p => p.name).join(", ") : product?.name ?? "Product not linked",
    sourceLeadId: deal.sourceLeadId ?? null,
    sourceContactId: deal.sourceContactId ?? null,
    leadSource: deal.leadSource?.trim() ?? "",
    lastContactedAt: deal.lastContactedAt ?? null,
    lastActivityAt: latestActivityTimestamp(deal.lastActivityAt, deal.lastContactedAt),
    status: deal.status,
    lossReason: deal.lossReason ?? "",
    closeDate: deal.closeDate,
    createdAt: deal.createdAt,
    updatedAt: deal.updatedAt,
  };
}

async function loadProducts(ctx: QueryCtx | MutationCtx) {
  const products = await ctx.db.query("crm_products").collect();
  return {
    products,
    byId: new Map(products.map((product) => [String(product._id), product])),
  };
}

// Archived opportunities, and opportunities of archived Leads, never appear in Campaigns or its KPIs.
async function isForecastDealArchived(ctx: QueryCtx | MutationCtx, deal: Doc<"crm_deals">) {
  if (isRecordArchived(deal)) return true;
  if (!deal.sourceLeadId) return false;
  const lead = await ctx.db.get(deal.sourceLeadId);
  return Boolean(lead && isRecordArchived(lead));
}

export async function visibleForecastDeals(ctx: QueryCtx | MutationCtx, allDeals: Doc<"crm_deals">[]) {
  const deals: Doc<"crm_deals">[] = [];
  for (const deal of allDeals) {
    if (!(await isForecastDealArchived(ctx, deal))) deals.push(deal);
  }
  const leadDeals = new Map<string, Doc<"crm_deals">[]>();
  for (const deal of deals) {
    if (!deal.sourceLeadId) continue;
    const key = String(deal.sourceLeadId);
    leadDeals.set(key, [...(leadDeals.get(key) ?? []), deal]);
  }
  const primaryIds = new Set<string>();
  for (const [leadId, linkedDeals] of leadDeals) {
    const normalizedLeadId = ctx.db.normalizeId("crm_leads", leadId);
    const lead = normalizedLeadId ? await ctx.db.get(normalizedLeadId) : null;
    if (lead?.status === "Disqualified") continue;
    const selected =
      linkedDeals.find((deal) => deal._id === lead?.primaryOpportunityId) ??
      choosePrimaryLeadOpportunity(linkedDeals);
    if (selected) primaryIds.add(String(selected._id));
  }
  return deals.filter((deal) => !deal.sourceLeadId || primaryIds.has(String(deal._id)));
}

// Campaigns view of the visible opportunities: values come only from the linked quote, and
// quote-stage (50%+) opportunities without a linked quote are left out entirely.
async function campaignForecastDeals(
  ctx: QueryCtx | MutationCtx,
  allDeals: Doc<"crm_deals">[],
  quotes: Doc<"crm_quotes">[],
) {
  const quotesByDeal = groupCampaignQuotesByDeal(quotes);
  return (await visibleForecastDeals(ctx, allDeals)).flatMap((deal) => {
    const { hasQuote, value } = campaignOpportunityValue(quotesByDeal.get(String(deal._id)) ?? []);
    const probability = forecastProbabilities.includes(deal.probability as ForecastProbability)
      ? deal.probability
      : migrationProbability(deal.stage, deal.status);
    return isCampaignVisible(probability, hasQuote) ? [{ ...deal, value }] : [];
  });
}

type ForecastImportResult =
  | { status: "created"; id: Id<"crm_deals"> }
  | { status: "existing"; id: Id<"crm_deals"> }
  | { status: "missing" };

async function importOpportunityRecord(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  product: Doc<"crm_products">,
  sourceType: "lead" | "contact",
  sourceId: string,
): Promise<ForecastImportResult> {
  const now = new Date().toISOString();
  let sourceLeadId: Id<"crm_leads"> | undefined;
  let sourceContactId: Id<"crm_contacts"> | undefined;
  let account = "";
  let contactName = "";
  let contactEmail = "";
  let ownerName = viewer.fullName;
  let organizationId: Id<"crm_organizations"> | undefined;
  let value = product.priceZar;
  let probability: ForecastProbability = 0;

  if (sourceType === "lead") {
    sourceLeadId = ctx.db.normalizeId("crm_leads", sourceId) ?? undefined;
    if (!sourceLeadId) return { status: "missing" };
    const lead = await ctx.db.get(sourceLeadId);
    if (!lead) return { status: "missing" };
    const existing = await ctx.db
      .query("crm_deals")
      .withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", sourceLeadId))
      .collect();
    const duplicate = choosePrimaryLeadOpportunity(existing);
    if (duplicate) {
      if (!duplicate.productId) {
        await ctx.db.patch(duplicate._id, {
          productId: String(product._id),
          name: `${lead.company} - ${product.name}`,
          updatedAt: now,
          updatedByUserId: viewer._id,
        });
      }
      if (lead.primaryOpportunityId !== duplicate._id) {
        await ctx.db.patch(lead._id, {
          primaryOpportunityId: duplicate._id,
          updatedAt: now,
          updatedByUserId: viewer._id,
        });
      }
      return { status: "existing", id: duplicate._id };
    }
    account = lead.company;
    contactName = lead.name;
    contactEmail = lead.email;
    ownerName = lead.ownerName || viewer.fullName;
    organizationId = lead.organizationId;
    value = lead.value > 0 ? lead.value : product.priceZar;
  } else {
    probability = 10;
    sourceContactId = ctx.db.normalizeId("crm_contacts", sourceId) ?? undefined;
    if (!sourceContactId) return { status: "missing" };
    const contact = await ctx.db.get(sourceContactId);
    if (!contact) return { status: "missing" };
    const existing = await ctx.db
      .query("crm_deals")
      .withIndex("by_sourceContactId", (index) => index.eq("sourceContactId", sourceContactId))
      .collect();
    const duplicate = existing.find((deal) => deal.productId === String(product._id));
    if (duplicate) return { status: "existing", id: duplicate._id };
    const organization = contact.organizationId ? await ctx.db.get(contact.organizationId) : null;
    const accountRecord = contact.accountId ? await ctx.db.get(contact.accountId) : null;
    account = organization?.name || accountRecord?.name || contact.fullName;
    contactName = contact.fullName;
    contactEmail = contact.email;
    ownerName = contact.ownerName || viewer.fullName;
    organizationId = contact.organizationId;
  }

  const dealId = await ctx.db.insert("crm_deals", {
    name: `${account} - ${product.name}`,
    account,
    organizationId,
    contactName,
    contactEmail,
    stage: stageForProbability(probability),
    status: "On Track",
    value,
    probability,
    closeDate: plusDays(30),
    ownerName,
    productId: String(product._id),
    quantity: 1,
    sourceLeadId,
    sourceContactId,
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });
  if (sourceLeadId) {
    await ctx.db.patch(sourceLeadId, {
      primaryOpportunityId: dealId,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
  }
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "forecast.imported",
    aggregateType: "forecast",
    aggregateId: dealId,
    detail: `Imported ${account} into Forecast for ${product.name}.`,
    data: { sourceType, sourceId, productId: product._id, probability },
  });
  return { status: "created", id: dealId };
}

// Stage cards and pipeline KPIs for the Campaigns page, over the given opportunities.
function campaignTotals(
  opportunities: ReturnType<typeof mapOpportunity>[],
  approvedQuoteTotals: ReadonlyMap<string, number>,
  lostOpportunities: ReturnType<typeof mapOpportunity>[],
) {
  const pipelineSummary = summarizeCampaignPipeline(opportunities, approvedQuoteTotals);
  return {
    // Closed lost card: lost opportunities are kept out of every other bucket and KPI.
    lost: {
      count: lostOpportunities.length,
      value: lostOpportunities.reduce((total, item) => total + item.value, 0),
    },
    probabilities: forecastProbabilities.map((probability) => {
      const bucket = opportunities.filter((item) => item.probability === probability);
      return {
        probability,
        count: bucket.length,
        value: bucket.reduce(
          (total, item) =>
            total + (isWeightedPipelineProbability(probability) ? item.weightedValue : item.value),
          0,
        ),
      };
    }),
    opportunitySummary: {
      totalCount: countActiveForecastOpportunities(opportunities),
      rawValue: pipelineSummary.rawValue,
      weightedValue: pipelineSummary.weightedValue,
    },
  };
}

// Campaign totals narrowed to one salesperson ("all" keeps every owner), matching the table's owner filter.
export const getCampaignTotals = query({
  args: { owner: v.string() },
  handler: async (ctx, args) => {
    await requireForecastViewer(ctx);
    const [{ byId }, deals, quotes] = await Promise.all([
      loadProducts(ctx),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
    ]);
    const approvedQuoteTotals = approvedQuoteTotalsByDeal(quotes);
    const ownerDeals = (await campaignForecastDeals(ctx, deals, quotes))
      .filter((deal) => args.owner === "all" || deal.ownerName === args.owner)
      .map((deal) => mapOpportunity(deal, byId.get(deal.productId) ?? null, approvedQuoteTotals));
    return campaignTotals(
      ownerDeals.filter((deal) => deal.status !== "Closed Lost"),
      approvedQuoteTotals,
      ownerDeals.filter((deal) => deal.status === "Closed Lost"),
    );
  },
});

export const getWorkspace = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireForecastViewer(ctx);
    const emailSender = await getUserEmailSender(ctx, viewer);
    const [{ products, byId }, deals, quotes, emailActivities, suppressions] = await Promise.all([
      loadProducts(ctx),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
      ctx.db.query("crm_forecast_email_activities").collect(),
      ctx.db.query("crm_forecast_email_suppressions").collect(),
    ]);
    const approvedQuoteTotals = approvedQuoteTotalsByDeal(quotes);
    const quoteApprovalByDeal = quoteApprovalStateByDeal(quotes);
    const suppressionByEmail = buildForecastEmailSuppressionMap(suppressions, emailActivities);
    const campaignDeals = await campaignForecastDeals(ctx, deals, quotes);
    const lostOpportunities = campaignDeals
      .filter((deal) => deal.status === "Closed Lost")
      .map((deal) => mapOpportunity(deal, byId.get(deal.productId) ?? null, approvedQuoteTotals));
    const opportunities = campaignDeals
      .filter((deal) => deal.status !== "Closed Lost")
      .map((deal) => {
        const suppression = suppressionByEmail.get(
          normalizeForecastRecipientEmail(deal.contactEmail),
        );
        return {
          ...mapOpportunity(deal, byId.get(deal.productId) ?? null, approvedQuoteTotals),
          quoteApproval: quoteApprovalByDeal.get(deal._id) ?? null,
          emailSuppression: suppression
            ? {
                reason: suppression.reason,
                label: suppressionReasonLabel(suppression.reason),
                updatedAt: suppression.updatedAt,
              }
            : null,
        };
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const emailAudience = buildForecastEmailAudience(opportunities, suppressionByEmail);

    const acceptedStatuses = new Set([
      "sent",
      "delivered",
      "delivery_delayed",
      "bounced",
      "complained",
      "opened",
      "clicked",
    ]);
    const deliveredStatuses = new Set(["delivered", "opened", "clicked"]);
    const acceptedCount = emailActivities.filter((activity) =>
      acceptedStatuses.has(activity.status),
    ).length;
    const deliveredCount = emailActivities.filter((activity) =>
      deliveredStatuses.has(activity.status),
    ).length;
    const bouncedCount = emailActivities.filter((activity) => activity.status === "bounced").length;
    const complainedCount = emailActivities.filter(
      (activity) => activity.status === "complained",
    ).length;
    const failedCount = emailActivities.filter((activity) => activity.status === "failed").length;
    const queuedCount = emailActivities.filter((activity) => activity.status === "queued").length;
    const bounceRate = acceptedCount ? bouncedCount / acceptedCount : 0;
    const warnings: string[] = [];
    if (complainedCount) {
      warnings.push(
        `${complainedCount} spam complaint${complainedCount === 1 ? "" : "s"} recorded; affected recipients are suppressed.`,
      );
    }
    if (bounceRate >= 0.04) {
      warnings.push(`Bounce rate is ${(bounceRate * 100).toFixed(1)}%; review recipient quality.`);
    } else if (bouncedCount) {
      warnings.push(
        `${bouncedCount} bounced address${bouncedCount === 1 ? "" : "es"} automatically suppressed.`,
      );
    }
    if (failedCount) {
      warnings.push(
        `${failedCount} provider or configuration failure${failedCount === 1 ? "" : "s"}.`,
      );
    }
    if (queuedCount) {
      warnings.push(`${queuedCount} message${queuedCount === 1 ? " remains" : "s remain"} queued.`);
    }
    const deliverabilityStatus =
      complainedCount || bounceRate >= 0.04
        ? ("critical" as const)
        : bouncedCount || failedCount || queuedCount
          ? ("attention" as const)
          : acceptedCount
            ? ("healthy" as const)
            : ("building" as const);

    return {
      timeZone: await getWorkspaceTimeZone(ctx),
      viewer: {
        id: viewer._id,
        name: viewer.fullName,
        profileKey: viewer.profileKey,
        canEdit: canEditForecast(viewer.profileKey),
        canDelete: viewer.profileKey === "admin",
        canManageTemplates: viewer.profileKey === "admin",
      },
      ...campaignTotals(opportunities, approvedQuoteTotals, lostOpportunities),
      products: products
        .filter((product) => product.status === "Active")
        .map((product) => ({ id: product._id, name: product.name, priceZar: product.priceZar }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      owners: Array.from(new Set(opportunities.map((item) => item.ownerName))).sort(),
      deliverability: {
        status: deliverabilityStatus,
        replyToEmail: emailSender?.senderEmail ?? "Not configured",
        acceptedCount,
        deliveredCount,
        bouncedCount,
        complainedCount,
        failedCount,
        queuedCount,
        suppressedCount: suppressionByEmail.size,
        bounceRate,
        warnings,
      },
      emailAudience,
    };
  },
});

export const listOpportunitiesPage = query({
  args: {
    cursor: v.union(v.string(), v.null()),
    // "lost" lists Closed Lost opportunities; every other stage excludes them.
    stage: v.union(v.literal("all"), v.literal("lost"), forecastProbabilityValidator),
    search: v.string(),
    productId: v.string(),
    owner: v.string(),
    contactAge: v.string(),
    emailFilter: v.string(),
    sort: v.optional(
      v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
    ),
  },
  handler: async (ctx, args) => {
    await requireForecastViewer(ctx);
    const sort = normalizeListSort(args.sort, FORECAST_SORT_OPTIONS, DEFAULT_FORECAST_SORT);
    if (!new Set(["all", "7", "14", "30"]).has(args.contactAge)) {
      throw new ConvexError("Invalid last-contact filter.");
    }
    if (!new Set(["all", "missing", "present", "suppressed"]).has(args.emailFilter)) {
      throw new ConvexError("Invalid email filter.");
    }
    const offset = args.cursor && /^\d+$/.test(args.cursor) ? Number(args.cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new ConvexError("Invalid opportunity page cursor.");
    }

    const [{ byId }, deals, quotes, activities, suppressions] = await Promise.all([
      loadProducts(ctx),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
      ctx.db.query("crm_forecast_email_activities").collect(),
      ctx.db.query("crm_forecast_email_suppressions").collect(),
    ]);
    const approvedQuoteTotals = approvedQuoteTotalsByDeal(quotes);
    const quoteApprovalByDeal = quoteApprovalStateByDeal(quotes);
    const suppressionByEmail = buildForecastEmailSuppressionMap(suppressions, activities);
    const normalizedSearch = args.search.trim().toLowerCase();
    const minimumAge = args.contactAge === "all" ? null : Number(args.contactAge);
    const filtered = (await campaignForecastDeals(ctx, deals, quotes))
      .filter((deal) => (args.stage === "lost") === (deal.status === "Closed Lost"))
      .map((deal) => {
        const suppression = suppressionByEmail.get(
          normalizeForecastRecipientEmail(deal.contactEmail),
        );
        return {
          ...mapOpportunity(deal, byId.get(deal.productId) ?? null, approvedQuoteTotals),
          quoteApproval: quoteApprovalByDeal.get(deal._id) ?? null,
          emailSuppression: suppression
            ? {
                reason: suppression.reason,
                label: suppressionReasonLabel(suppression.reason),
                updatedAt: suppression.updatedAt,
              }
            : null,
        };
      })
      .filter((item) => {
        if (args.stage !== "all" && args.stage !== "lost" && item.probability !== args.stage) {
          return false;
        }
        if (args.productId !== "all" && item.productId !== args.productId && !item.quoteProducts.some(product => product.productId === args.productId)) return false;
        if (args.owner !== "all" && item.ownerName !== args.owner) return false;
        if (args.emailFilter === "missing" && item.contactEmail.trim()) return false;
        if (args.emailFilter === "present" && !item.contactEmail.trim()) return false;
        if (args.emailFilter === "suppressed" && !item.emailSuppression) return false;
        const age = item.lastActivityAt
          ? Math.floor((Date.now() - new Date(item.lastActivityAt).getTime()) / 86_400_000)
          : Number.POSITIVE_INFINITY;
        if (minimumAge !== null && age < minimumAge) return false;
        return (
          !normalizedSearch ||
          [item.name, item.account, item.contactName, item.productName].some((value) =>
            value.toLowerCase().includes(normalizedSearch),
          )
        );
      });
    const records = sortRecords(filtered, sort, FORECAST_SORT_OPTIONS, FORECAST_SORT_ACCESSORS);
    const page = paginateForecastOpportunities(records, args.cursor);
    // Lead source comes from the source Lead (Lead Source, else Source); standalone deals use their own field.
    const opportunities = await Promise.all(
      page.opportunities.map(async (item) => {
        const lead = item.sourceLeadId ? await ctx.db.get(item.sourceLeadId) : null;
        return { ...item, leadSource: lead ? preferredLeadSource(lead) : item.leadSource || "Unknown" };
      }),
    );
    return {
      opportunities,
      totalCount: records.length,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

// Approval state of each deal's active quotes, so Campaigns can show which 40% opportunities
// are already awaiting the sales manager: any unapproved quote not yet submitted wins ("not_sent"),
// then "pending", then "approved".
type QuoteApprovalState = "not_sent" | "pending" | "approved";
function quoteApprovalStateByDeal(quotes: Doc<"crm_quotes">[]) {
  const rank: Record<QuoteApprovalState, number> = { approved: 0, pending: 1, not_sent: 2 };
  const states = new Map<Id<"crm_deals">, QuoteApprovalState>();
  for (const quote of quotes) {
    if (!quote.sourceDealId) continue;
    const bucket = quoteApprovalBucket(quote);
    if (!bucket) continue;
    const state: QuoteApprovalState =
      bucket === "approved"
        ? "approved"
        : effectiveReviewStatus(quote) === "pending_review"
          ? "pending"
          : "not_sent";
    const current = states.get(quote.sourceDealId);
    if (!current || rank[state] > rank[current]) states.set(quote.sourceDealId, state);
  }
  return states;
}

export const listRawPipelineReportPage = query({
  args: { cursor: v.union(v.string(), v.null()), owner: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireForecastViewer(ctx);
    const [deals, quotes] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
    ]);
    const owner = args.owner ?? "all";
    const records = (await campaignForecastDeals(ctx, deals, quotes))
      .filter(isRawPipelineContributor)
      .filter((deal) => owner === "all" || deal.ownerName === owner)
      .map((deal) => ({
        id: deal._id,
        name: deal.name,
        account: deal.account,
        ownerName: deal.ownerName,
        probability: forecastProbabilities.includes(deal.probability as ForecastProbability)
          ? (deal.probability as ForecastProbability)
          : migrationProbability(deal.stage, deal.status),
        value: deal.value,
        source: deal.sourceLeadId ? "Lead" : deal.sourceContactId ? "Contact" : "Deal",
        updatedAt: deal.updatedAt,
      }))
      .sort(
        (left, right) =>
          right.value - left.value ||
          left.account.localeCompare(right.account) ||
          String(left.id).localeCompare(String(right.id)),
      );
    const page = paginateForecastOpportunities(records, args.cursor);
    return {
      records: page.opportunities,
      totalCount: records.length,
      totalValue: records.reduce((total, record) => total + record.value, 0),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

// Contributors to the Weighted Pipeline KPI: 50% and 80% opportunities at their approved quote total.
// `probability` narrows the report to the 50% or 80% stage card.
export const listWeightedPipelineReportPage = query({
  args: {
    cursor: v.union(v.string(), v.null()),
    owner: v.optional(v.string()),
    probability: v.optional(v.union(v.literal(50), v.literal(80))),
  },
  handler: async (ctx, args) => {
    await requireForecastViewer(ctx);
    const [deals, quotes] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
    ]);
    const approvedQuoteTotals = approvedQuoteTotalsByDeal(quotes);
    const owner = args.owner ?? "all";
    const records = (await campaignForecastDeals(ctx, deals, quotes))
      .filter((deal) => deal.status !== "Closed Lost")
      .filter((deal) => owner === "all" || deal.ownerName === owner)
      .map((deal) => {
        const probability = forecastProbabilities.includes(deal.probability as ForecastProbability)
          ? (deal.probability as ForecastProbability)
          : migrationProbability(deal.stage, deal.status);
        return {
          id: deal._id,
          name: deal.name,
          account: deal.account,
          ownerName: deal.ownerName,
          probability,
          value: approvedPipelineValue(
            { id: String(deal._id), probability, value: deal.value },
            approvedQuoteTotals,
          ),
          source: deal.sourceLeadId ? "Lead" : deal.sourceContactId ? "Contact" : "Deal",
          updatedAt: deal.updatedAt,
        };
      })
      .filter(
        (record) =>
          isWeightedPipelineProbability(record.probability) &&
          (args.probability === undefined || record.probability === args.probability) &&
          record.value > 0,
      )
      .sort(
        (left, right) =>
          right.value - left.value ||
          left.account.localeCompare(right.account) ||
          String(left.id).localeCompare(String(right.id)),
      );
    const page = paginateForecastOpportunities(records, args.cursor);
    return {
      records: page.opportunities,
      totalCount: records.length,
      totalValue: records.reduce((total, record) => total + record.value, 0),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

async function quoteRecommendation(ctx: QueryCtx, deal: Doc<"crm_deals">) {
  const linkedQuotes = await ctx.db
    .query("crm_quotes")
    .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
    .collect();
  const quote = linkedQuotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  const approvedQuoteTotals = approvedQuoteTotalsByDeal(linkedQuotes);
  if (!quote) {
    return {
      quote: null,
      invoice: null,
      suggestedProbability: null,
      approvedQuoteTotalZar: null,
    };
  }
  const invoices = await ctx.db
    .query("crm_invoices")
    .withIndex("by_sourceQuoteId", (index) => index.eq("sourceQuoteId", quote._id))
    .collect();
  const invoice = invoices.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  const activeQuote = isCampaignQuote(quote);
  const suggestedProbability =
    invoice?.status === "Paid"
      ? 100
      : quote.status === "Accepted"
        ? 80
        : activeQuote && isApprovedRevision(quote)
          ? 50
          : activeQuote
            ? 40
            : null;
  return {
    quote: {
      id: quote._id,
      status: quote.status,
      totalZar: quote.totalZar,
      updatedAt: quote.updatedAt,
    },
    invoice: invoice
      ? {
          id: invoice._id,
          number: invoice.invoiceNumber,
          status: invoice.status,
          updatedAt: invoice.updatedAt,
        }
      : null,
    suggestedProbability,
    approvedQuoteTotalZar: approvedQuoteTotals.get(String(deal._id)) ?? null,
  };
}

export const getOpportunityDetails = query({
  args: { dealId: v.id("crm_deals") },
  handler: async (ctx, args) => {
    await requireForecastViewer(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Forecast opportunity not found.");
    const recipientEmail = normalizeForecastRecipientEmail(deal.contactEmail);
    const [{ byId }, notes, activities, recommendation, explicitSuppression, emailHistory] =
      await Promise.all([
        loadProducts(ctx),
        ctx.db
          .query("crm_forecast_notes")
          .withIndex("by_deal_createdAt", (index) => index.eq("dealId", deal._id))
          .collect(),
        ctx.db
          .query("crm_forecast_email_activities")
          .withIndex("by_deal_createdAt", (index) => index.eq("dealId", deal._id))
          .collect(),
        quoteRecommendation(ctx, deal),
        ctx.db
          .query("crm_forecast_email_suppressions")
          .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
          .unique(),
        ctx.db
          .query("crm_forecast_email_activities")
          .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
          .collect(),
      ]);
    const suppression = buildForecastEmailSuppressionMap(
      explicitSuppression ? [explicitSuppression] : [],
      emailHistory,
    ).get(recipientEmail);
    // Same value rule as the Campaigns table: the linked quote total, else R0.
    const linkedQuotes = await ctx.db
      .query("crm_quotes")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
      .collect();
    const campaignValue = campaignOpportunityValue(
      groupCampaignQuotesByDeal(linkedQuotes).get(String(deal._id)) ?? [],
    ).value;
    return {
      opportunity: mapOpportunity(
        { ...deal, value: campaignValue },
        byId.get(deal.productId) ?? null,
        recommendation.approvedQuoteTotalZar === null
          ? new Map()
          : new Map([[String(deal._id), recommendation.approvedQuoteTotalZar]]),
      ),
      recommendation,
      emailSuppression: suppression
        ? {
            reason: suppression.reason,
            label: suppressionReasonLabel(suppression.reason),
            updatedAt: suppression.updatedAt,
          }
        : null,
      notes: notes
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((note) => ({
          id: note._id,
          body: note.body,
          authorName: note.authorName,
          createdAt: note.createdAt,
        })),
      emailActivities: activities
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((activity) => ({
          id: activity._id,
          recipientEmail: activity.recipientEmail,
          subject: activity.subjectSnapshot,
          status: activity.status,
          replyToEmail: activity.replyToEmail ?? null,
          senderEmail: activity.senderEmail ?? null,
          errorMessage: activity.errorMessage ?? null,
          createdAt: activity.createdAt,
          updatedAt: activity.updatedAt,
          sentByName: activity.sentByName,
        })),
    };
  },
});

export const listImportCandidates = query({
  args: {},
  handler: async (ctx) => {
    await requireForecastViewer(ctx);
    const [leads, contacts, deals, organizations, accounts] = await Promise.all([
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_accounts").collect(),
    ]);
    const organizationById = new Map(organizations.map((organization) => [String(organization._id), organization.name]));
    const accountById = new Map(accounts.map((account) => [String(account._id), account.name]));
    return {
      leads: leads.map((lead) => ({
        id: lead._id,
        name: lead.name,
        company: lead.company,
        email: lead.email,
        ownerName: lead.ownerName,
        importedProductIds: deals
          .filter((deal) => deal.sourceLeadId === lead._id)
          .map((deal) => deal.productId),
      })),
      contacts: contacts.map((contact) => ({
        id: contact._id,
        name: contact.fullName,
        company: contact.organizationId
          ? (organizationById.get(String(contact.organizationId)) ?? "Unknown organization")
          : contact.accountId
            ? (accountById.get(String(contact.accountId)) ?? "Unknown account")
            : "Unlinked contact",
        email: contact.email,
        ownerName: contact.ownerName,
        importedProductIds: deals
          .filter((deal) => deal.sourceContactId === contact._id)
          .map((deal) => deal.productId),
      })),
    };
  },
});

export const importOpportunity = mutation({
  args: {
    sourceType: v.union(v.literal("lead"), v.literal("contact")),
    sourceId: v.string(),
    productId: v.id("crm_products"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    const product = await ctx.db.get(args.productId);
    if (!product || product.status !== "Active") throw new ConvexError("Select an active product.");
    const result = await importOpportunityRecord(
      ctx,
      viewer,
      product,
      args.sourceType,
      args.sourceId,
    );
    if (result.status === "missing") {
      throw new ConvexError(args.sourceType === "lead" ? "Lead not found." : "Contact not found.");
    }
    return { id: result.id, alreadyImported: result.status === "existing" };
  },
});

export const importLeadOpportunities = mutation({
  args: {
    leadIds: v.array(v.string()),
    productId: v.id("crm_products"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    if (!args.leadIds.length || args.leadIds.length > 50) {
      throw new ConvexError("Import between 1 and 50 leads at a time.");
    }
    const product = await ctx.db.get(args.productId);
    if (!product || product.status !== "Active") throw new ConvexError("Select an active product.");

    let addedCount = 0;
    let skippedCount = 0;
    const failedLeadIds: string[] = [];
    const uniqueLeadIds = Array.from(new Set(args.leadIds));
    for (const leadId of uniqueLeadIds) {
      const result = await importOpportunityRecord(ctx, viewer, product, "lead", leadId);
      if (result.status === "created") addedCount += 1;
      else if (result.status === "existing") skippedCount += 1;
      else failedLeadIds.push(leadId);
    }
    return {
      requestedCount: uniqueLeadIds.length,
      addedCount,
      skippedCount,
      failedCount: failedLeadIds.length,
      failedLeadIds,
    };
  },
});

async function removeForecastOpportunityRecord(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  deal: Doc<"crm_deals">,
) {
  const [notes, linkedQuotes] = await Promise.all([
    ctx.db
      .query("crm_forecast_notes")
      .withIndex("by_deal", (index) => index.eq("dealId", deal._id))
      .collect(),
    ctx.db
      .query("crm_quotes")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
      .collect(),
  ]);
  for (const note of notes) await ctx.db.delete(note._id);
  for (const quote of linkedQuotes) await ctx.db.patch(quote._id, { sourceDealId: undefined });
  if (deal.sourceLeadId) {
    const lead = await ctx.db.get(deal.sourceLeadId);
    if (lead?.convertedDealId === deal._id) {
      await ctx.db.patch(lead._id, {
        convertedDealId: undefined,
        status: "Qualified",
        updatedAt: new Date().toISOString(),
      });
    }
  }
  await ctx.db.delete(deal._id);
  const now = new Date().toISOString();
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "forecast.deleted",
    aggregateType: "forecast",
    aggregateId: deal._id,
    detail: `Removed ${deal.account} from Forecast opportunities.`,
    data: {
      sourceLeadId: deal.sourceLeadId ?? null,
      sourceContactId: deal.sourceContactId ?? null,
      productId: deal.productId,
    },
  });
}

export const removeForecastOpportunities = mutation({
  args: { dealIds: v.array(v.id("crm_deals")) },
  handler: async (ctx, args) => {
    const viewer = await requireForecastDeleter(ctx);
    const dealIds = Array.from(new Set(args.dealIds));
    if (!dealIds.length || dealIds.length > 40) {
      throw new ConvexError("Remove between 1 and 40 Forecast opportunities at a time.");
    }
    let deletedCount = 0;
    let skippedCount = 0;
    for (const dealId of dealIds) {
      const deal = await ctx.db.get(dealId);
      if (!deal || deal.status === "Closed Lost") {
        skippedCount += 1;
        continue;
      }
      await removeForecastOpportunityRecord(ctx, viewer, deal);
      deletedCount += 1;
    }
    return { deletedCount, skippedCount };
  },
});

export const removeImportedLeadOpportunitiesBatch = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireForecastDeleter(ctx);
    const [deals, importEvents] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db
        .query("audit_events")
        .withIndex("by_eventType", (index) => index.eq("eventType", "forecast.imported"))
        .collect(),
    ]);
    const forecastImportIds = new Set(importEvents.map((event) => event.aggregateId));
    const importedLeadDeals = deals
      .filter((deal) =>
        isForecastImportedLeadOpportunity(
          {
            id: String(deal._id),
            status: deal.status,
            sourceLeadId: deal.sourceLeadId ? String(deal.sourceLeadId) : null,
          },
          forecastImportIds,
        ),
      )
      .sort((left, right) => left._creationTime - right._creationTime);
    const batch = importedLeadDeals.slice(0, 40);
    for (const deal of batch) await removeForecastOpportunityRecord(ctx, viewer, deal);
    return {
      deletedCount: batch.length,
      hasMore: importedLeadDeals.length > batch.length,
    };
  },
});

export const updateOpportunity = mutation({
  args: {
    dealId: v.id("crm_deals"),
    probability: v.optional(forecastProbabilityValidator),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Forecast opportunity not found.");
    if (deal.status === "Closed Lost") {
      throw new ConvexError("This deal is closed lost. Reopen it in Deals before changing it.");
    }
    const now = new Date().toISOString();
    const patch: Partial<Doc<"crm_deals">> = { updatedAt: now, updatedByUserId: viewer._id };
    if (args.probability !== undefined) {
      const probability = assertForecastProbability(args.probability);
      const blocked = await manualProbabilityError(ctx, deal._id, probability, deal.probability);
      if (blocked) throw new ConvexError(blocked);
      patch.probability = probability;
      patch.stage = stageForProbability(probability);
      patch.status =
        probability === 100
          ? "Closed Won"
          : deal.status === "Closed Won"
            ? "On Track"
            : deal.status;
      if (probability !== deal.probability) {
        await appendAdminAuditEvent(ctx, {
          occurredAt: now,
          actorUserId: viewer._id,
          actorDisplayName: viewer.fullName,
          eventType: "forecast.probability_changed",
          aggregateType: "forecast",
          aggregateId: deal._id,
          detail: `Changed ${deal.account} from ${deal.probability}% to ${probability}%.`,
          data: { before: deal.probability, after: probability },
        });
      }
    }
    await ctx.db.patch(deal._id, patch);
    await recordDealActivity(ctx, deal._id, now);
    return { id: deal._id };
  },
});

// Campaigns Lost filter / drawer: set the loss reason on Closed Lost deals only. Other selected
// deals are skipped, and stage/probability never change (reopening still happens in Deals).
export const updateLossReasons = mutation({
  args: { dealIds: v.array(v.id("crm_deals")), lossReason: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.dealIds);
    if (batch.error) throw new ConvexError(batch.error);
    const now = new Date().toISOString();
    const result = { changed: 0, unchanged: 0, skipped: 0 };
    const lossReasonOptions = await loadOptions(ctx, "lossReason");
    for (const dealId of batch.ids) {
      const deal = await ctx.db.get(dealId);
      if (!deal || isRecordArchived(deal) || deal.status !== "Closed Lost") {
        result.skipped++;
        continue;
      }
      const previous = deal.lossReason ?? "";
      const normalized = normalizeLossReason(args.lossReason, previous, lossReasonOptions);
      if (!normalized.ok) throw new ConvexError(normalized.error);
      const next = normalized.value;
      if (next === previous) {
        result.unchanged++;
        continue;
      }
      await ctx.db.patch(deal._id, { lossReason: next, updatedAt: now, updatedByUserId: viewer._id });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "deal.updated",
        aggregateType: "deal",
        aggregateId: deal._id,
        detail: `Updated loss reason on deal ${deal.name}.`,
        data: { field: "lossReason", previousValue: previous, nextValue: next },
        metadata: { source: "forecast-loss-reason" },
      });
      await recordDealActivity(ctx, deal._id, now);
      result.changed++;
    }
    return result;
  },
});

export const addNote = mutation({
  args: { dealId: v.id("crm_deals"), body: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Forecast opportunity not found.");
    const body = normalizeTemplateText(args.body, "Note", 4000);
    const now = new Date().toISOString();
    const id = await ctx.db.insert("crm_forecast_notes", {
      dealId: deal._id,
      body,
      authorUserId: viewer._id,
      authorName: viewer.fullName,
      createdAt: now,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "forecast.note_added",
      aggregateType: "forecast",
      aggregateId: deal._id,
      detail: `Added a note to ${deal.account}.`,
    });
    if (noteMentionsWhatsApp(body)) {
      // A note saying the organization was WhatsApped is contact: Last Contact Date and 0% -> 10%.
      await recordDealActivity(ctx, deal._id, now, true);
      await reclassifyDealOpportunity(ctx, deal._id, viewer, "deal-whatsapp-note", { contacted: true }, now, {
        contactOnly: true,
      });
    } else {
      await recordDealActivity(ctx, deal._id, now);
    }
    return { id };
  },
});

export const listEmailTemplates = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireForecastViewer(ctx);
    const [{ byId }, templates] = await Promise.all([
      loadProducts(ctx),
      ctx.db.query("crm_forecast_email_templates").collect(),
    ]);
    return templates
      .filter((template) => viewer.profileKey === "admin" || template.active)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((template) => ({
        id: template._id,
        productId: template.productId,
        productName: byId.get(String(template.productId))?.name ?? "Deleted product",
        probability: template.probability ?? null,
        name: template.name,
        subject: template.subject,
        body: template.body,
        bodyDocument: template.bodyDocument,
        active: template.active,
        updatedAt: template.updatedAt,
      }));
  },
});

export const saveEmailTemplate = mutation({
  args: {
    templateId: v.optional(v.id("crm_forecast_email_templates")),
    productId: v.id("crm_products"),
    probability: v.optional(forecastProbabilityValidator),
    name: v.string(),
    subject: v.string(),
    body: v.string(),
    bodyDocument: v.optional(v.string()),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastAdmin(ctx);
    const product = await ctx.db.get(args.productId);
    if (!product) throw new ConvexError("Product not found.");
    const name = normalizeTemplateText(args.name, "Template name", 120);
    const subject = normalizeTemplateText(args.subject.replace(/[\r\n]+/g, " "), "Subject", 200);
    const formatted = normalizeEmailContent(args.body, args.bodyDocument, 10000);
    const body = formatted.message;
    validateTemplateVariables(subject, body);
    const now = new Date().toISOString();
    let id = args.templateId;
    if (id) {
      const existing = await ctx.db.get(id);
      if (!existing) throw new ConvexError("Email template not found.");
      await ctx.db.patch(id, {
        productId: args.productId,
        probability: args.probability,
        name,
        subject,
        body,
        bodyDocument: formatted.messageDocument,
        active: args.active,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    } else {
      id = await ctx.db.insert("crm_forecast_email_templates", {
        productId: args.productId,
        probability: args.probability,
        name,
        subject,
        body,
        bodyDocument: formatted.messageDocument,
        active: args.active,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "forecast.template_changed",
      aggregateType: "forecast",
      aggregateId: id,
      detail: `${args.templateId ? "Updated" : "Created"} Forecast template ${name}.`,
      data: {
        productId: args.productId,
        probability: args.probability ?? null,
        active: args.active,
      },
    });
    return { id };
  },
});

type CampaignSelection = {
  productId: Id<"crm_products">;
  templateId: Id<"crm_forecast_email_templates">;
};

export async function buildCampaignPreview(
  ctx: QueryCtx | MutationCtx,
  salespersonName: string,
  dealIds: Id<"crm_deals">[],
  selections: CampaignSelection[],
) {
  const uniqueIds = Array.from(new Set(dealIds));
  if (!uniqueIds.length) throw new ConvexError("Select at least one Forecast opportunity.");
  if (uniqueIds.length > 100) throw new ConvexError("A campaign is limited to 100 recipients.");
  const [products, templates, suppressions, emailActivities] = await Promise.all([
    ctx.db.query("crm_products").collect(),
    ctx.db.query("crm_forecast_email_templates").collect(),
    ctx.db.query("crm_forecast_email_suppressions").collect(),
    ctx.db.query("crm_forecast_email_activities").collect(),
  ]);
  const suppressionByEmail = buildForecastEmailSuppressionMap(suppressions, emailActivities);
  const productById = new Map(products.map((product) => [String(product._id), product]));
  const templateById = new Map(templates.map((template) => [String(template._id), template]));
  const overrideByProduct = new Map(
    selections.map((selection) => [String(selection.productId), selection.templateId]),
  );
  const recipients: Array<{
    dealId: Id<"crm_deals">;
    templateId: Id<"crm_forecast_email_templates">;
    productId: Id<"crm_products">;
    productName: string;
    account: string;
    contactName: string;
    recipientEmail: string;
    subject: string;
    body: string;
    bodyDocument?: string;
  }> = [];
  const excluded: Array<{ dealId: Id<"crm_deals">; account: string; reason: string }> = [];
  const seenRecipientEmails = new Set<string>();

  for (const dealId of uniqueIds) {
    const deal = await ctx.db.get(dealId);
    if (!deal || deal.status === "Closed Lost") {
      excluded.push({
        dealId,
        account: "Unavailable opportunity",
        reason: "Opportunity is no longer active.",
      });
      continue;
    }
    if (await isForecastDealArchived(ctx, deal)) {
      excluded.push({ dealId, account: deal.account, reason: "Opportunity or its lead is archived." });
      continue;
    }
    if (!isValidEmail(deal.contactEmail)) {
      excluded.push({
        dealId,
        account: deal.account,
        reason: "Missing or invalid recipient email.",
      });
      continue;
    }
    const recipientEmail = normalizeForecastRecipientEmail(deal.contactEmail);
    const suppression = suppressionByEmail.get(recipientEmail);
    if (suppression) {
      excluded.push({
        dealId,
        account: deal.account,
        reason: suppressionReasonLabel(suppression.reason),
      });
      continue;
    }
    if (seenRecipientEmails.has(recipientEmail)) {
      excluded.push({
        dealId,
        account: deal.account,
        reason: "Duplicate recipient in this campaign.",
      });
      continue;
    }
    const product = productById.get(deal.productId);
    if (!product) {
      excluded.push({ dealId, account: deal.account, reason: "A valid product is required." });
      continue;
    }
    const overrideId = overrideByProduct.get(String(product._id));
    const override = overrideId ? templateById.get(String(overrideId)) : null;
    const probability = assertForecastProbability(deal.probability);
    const recommended = templates
      .filter((template) => template.active && template.productId === product._id)
      .sort((a, b) => {
        const aScore = a.probability === probability ? 2 : a.probability === undefined ? 1 : 0;
        const bScore = b.probability === probability ? 2 : b.probability === undefined ? 1 : 0;
        return bScore - aScore || b.updatedAt.localeCompare(a.updatedAt);
      })
      .find(
        (template) => template.probability === probability || template.probability === undefined,
      );
    const template = override ?? recommended;
    if (!template || !template.active || template.productId !== product._id) {
      excluded.push({
        dealId,
        account: deal.account,
        reason: "No active matching product template.",
      });
      continue;
    }
    const variables: TemplateVariables = {
      contact_first_name: firstName(deal.contactName),
      contact_name: deal.contactName,
      company_name: deal.account,
      salesperson_name: salespersonName,
      product_name: product.name,
    };
    try {
      recipients.push({
        dealId,
        templateId: template._id,
        productId: product._id,
        productName: product.name,
        account: deal.account,
        contactName: deal.contactName,
        recipientEmail,
        subject: renderTemplate(template.subject, variables),
        body: renderTemplate(template.body, variables),
        bodyDocument: template.bodyDocument ? personalizeEmailDocument(template.bodyDocument, text => renderTemplate(text, variables)) : undefined,
      });
      seenRecipientEmails.add(recipientEmail);
    } catch (error) {
      excluded.push({
        dealId,
        account: deal.account,
        reason: error instanceof Error ? error.message : "Template personalization failed.",
      });
    }
  }
  const groups = Array.from(
    new Set(recipients.map((recipient) => String(recipient.productId))),
  ).map((productId) => {
    const groupRecipients = recipients.filter(
      (recipient) => String(recipient.productId) === productId,
    );
    return {
      productId: groupRecipients[0].productId,
      productName: groupRecipients[0].productName,
      templateId: groupRecipients[0].templateId,
      recipientCount: groupRecipients.length,
      example: groupRecipients[0],
    };
  });
  return { requestedCount: uniqueIds.length, recipients, excluded, groups };
}

export const previewCampaign = query({
  args: {
    dealIds: v.array(v.id("crm_deals")),
    templateSelections: v.array(selectionValidator),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastViewer(ctx);
    if (!canEditForecast(viewer.profileKey)) {
      throw new ConvexError("You do not have permission to send Forecast emails.");
    }
    return buildCampaignPreview(ctx, externalDisplayName(viewer), args.dealIds, args.templateSelections);
  },
});

// Stored probability when valid (stage is re-derived from it), else the legacy stage mapping.
function canonicalProbability(deal: Doc<"crm_deals">): ForecastProbability {
  return forecastProbabilities.includes(deal.probability as ForecastProbability)
    ? (deal.probability as ForecastProbability)
    : migrationProbability(deal.stage, deal.status);
}

export const getMigrationReport = query({
  args: {},
  handler: async (ctx) => {
    await requireForecastAdmin(ctx);
    const [deals, leads] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_leads").collect(),
    ]);
    const dealsByLead = new Map<string, Doc<"crm_deals">[]>();
    for (const deal of deals) {
      if (!deal.sourceLeadId) continue;
      const leadId = String(deal.sourceLeadId);
      dealsByLead.set(leadId, [...(dealsByLead.get(leadId) ?? []), deal]);
    }
    const leadValueMismatches = leads.filter((lead) => {
      if (!activeOpportunityLeadStatuses.has(lead.status)) return false;
      const linkedDeals = dealsByLead.get(String(lead._id)) ?? [];
      const opportunity =
        linkedDeals.find((deal) => deal._id === lead.primaryOpportunityId) ??
        choosePrimaryLeadOpportunity(linkedDeals);
      return opportunity !== null && opportunity.value !== lead.value;
    }).length;
    return {
      total: deals.length,
      invalid: deals.filter(
        (deal) => !forecastProbabilities.includes(deal.probability as ForecastProbability),
      ).length,
      changedIfRun: deals.filter((deal) => {
        const probability = canonicalProbability(deal);
        const stage = stageForProbability(probability);
        const status = probability === 100 ? "Closed Won" : deal.status;
        return deal.probability !== probability || deal.stage !== stage || deal.status !== status;
      }).length,
      mappedCounts: forecastProbabilities.map((probability) => ({
        probability,
        count: deals.filter((deal) => canonicalProbability(deal) === probability).length,
      })),
      leadValueMismatches,
    };
  },
});

export const backfillLeadOpportunityValues = mutation({
  args: {
    cursor: v.union(v.string(), v.null()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastAdmin(ctx);
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 100), 1), 100);
    const page = await ctx.db.query("crm_leads").order("asc").paginate({
      cursor: args.cursor,
      numItems: limit,
    });
    let changed = 0;
    let skipped = 0;
    const now = new Date().toISOString();
    for (const lead of page.page) {
      if (!activeOpportunityLeadStatuses.has(lead.status)) {
        skipped += 1;
        continue;
      }
      const opportunity = await resolvePrimaryLeadOpportunity(ctx, lead);
      if (!opportunity || opportunity.value === lead.value) continue;
      await ctx.db.patch(opportunity._id, {
        value: lead.value,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
      changed += 1;
    }
    return {
      scanned: page.page.length,
      changed,
      skipped,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const backfillProbabilities = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireForecastAdmin(ctx);
    const deals = await ctx.db.query("crm_deals").collect();
    let changed = 0;
    for (const deal of deals) {
      const probability = canonicalProbability(deal);
      const stage = stageForProbability(probability);
      const status = probability === 100 ? "Closed Won" : deal.status;
      if (deal.probability !== probability || deal.stage !== stage || deal.status !== status) {
        await ctx.db.patch(deal._id, {
          probability,
          stage,
          status,
          updatedAt: new Date().toISOString(),
          updatedByUserId: viewer._id,
        });
        changed += 1;
      }
    }
    return { total: deals.length, changed };
  },
});
