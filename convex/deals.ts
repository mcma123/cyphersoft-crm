import { internal } from "./_generated/api";
import { CLOSED_WON_PROBABILITY, MANUAL_CLOSED_WON_ERROR, MANUAL_PROFORMA_ERROR, PROFORMA_PROBABILITY } from "./proformaRule.lib";
import { manualProbabilityError } from "./proformaRule";
import { hasInvalidRepeatedFilters, resolveRegion } from "./region.lib";
import { allOrganizationRegions, loadOrganizationRegions } from "./organizationRegions";
import { tryPrepareDemoConfirmation } from "./demoConfirmation.lib";
import { isBookableDeal } from "./demoBooking.lib";
import { latestActivityTimestamp, recordLeadActivity, recordDealActivity, successfulSendRecorded } from "./crmActivity.lib";
import { syncQuoteOpportunity } from "./quoteOpportunitySync";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import {
  canDeleteDeals,
  canEditDealDetails,
  canViewDeals,
  canWriteDeals,
  isDealOwnedByActor,
} from "./dealAccess.lib";
import {
  archivePatch,
  canActorArchiveRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch, ownershipRefusalMessage } from "./recordArchive.lib";
import { DEAL_FILTER_COLUMNS, MAX_DEAL_FILTERS, filterDealsExact, searchDeals, type DealFilter } from "./dealFilters.lib";
import { resolveAddedRange } from "./addedPeriod";
import { isAddedInRange } from "./addedPeriod.lib";
import { normalizeListedOption, optionKey } from "./dropdownOptions.lib";
import { loadOptions } from "./dropdownOptions";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import {
  DEAL_BULK_UPDATE_AUDIT_EVENT,
  DEAL_BULK_UPDATE_LABELS,
  DEAL_LEAD_PROJECTED_FIELDS,
  normalizeDealBulkUpdate,
  type NormalizedDealBulkUpdate,
} from "./dealBulkUpdate.lib";
import { isAssignableLeadOwner } from "./leadOwnership.lib";
import type { AdminAuditEventType } from "./adminAudit.lib";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import { getDemoTiming, normalizeDemoType, tryGetDemoTiming } from "./demoScheduling";
import {
  normalizeForecastRecipientEmail,
  suppressionReasonLabel,
} from "./forecastEmailSuppression";
import { requireDemoEditor, requireOrganizationEditor } from "./organizationManagementAccess";
import { organizationTypes } from "./organizationManagementValidators";
import {
  ensurePrimaryLeadOpportunity,
  reclassifyDealOpportunity,
  reclassifyLeadOpportunity,
  resolvePrimaryLeadOpportunity,
} from "./leadOpportunity.lib";
import { stageForProbability, type ForecastProbability } from "./forecastShared";
import { normalizeLossReason } from "./lossReasons.lib";
import { canonicalLeadSource } from "./leadSources.lib";
import { incrementDailyActivity, requirePastOrTodayDate } from "./activityCounters";
import { insertCompletedDemo } from "./demos";
import { isDealPipelineVisible } from "./dealVisibility.lib";
import { dealLeadValidators, saveDealLead } from "./dealLeadDetails";
import { leadDetailsForDeal, sharedDealProjection, syncLeadDealDetails } from "./dealLeadProjection.lib";
import { externalDisplayName } from "./ownerMatching.lib";

const dealStages = [
  "Uncontacted",
  "Contacted",
  "Demo Given",
  "Quote Pending Approval",
  "Quote Sent",
  "Approved",
  "Closed Won",
] as const;

const dealStatuses = ["On Track", "At Risk", "Blocked", "Closed Won", "Closed Lost"] as const;

// Deals module stages: an opportunity becomes a deal at 40% (quote created).
const dealPipelineStages = ["Quote Pending Approval", "Quote Sent", "Approved", "Closed Won"] as const;
const DEAL_LOST_COLUMN = "Closed Lost";

type DealStage = (typeof dealStages)[number];
type DealStatus = (typeof dealStatuses)[number];
type DealProbability = ForecastProbability;

const DEFAULT_TIME_ZONE = "Africa/Johannesburg";
const MAX_ACTIVITY_NOTE_LENGTH = 10_000;

const dealFilterColumnValidator = v.union(
  v.literal("name"),
  v.literal("account"),
  v.literal("region"),
  v.literal("contactName"),
  v.literal("stage"),
  v.literal("status"),
  v.literal("value"),
  v.literal("probability"),
  v.literal("closeDate"),
  v.literal("owner"),
  v.literal("leadSource"),
  v.literal("lastContactedAt"),
  v.literal("lossReason"),
  v.literal("description"),
  v.literal("tag"),
);

const dealFilterValidator = v.object({
  column: dealFilterColumnValidator,
  value: v.string(),
});

const bulkDealProbabilityValidator = v.union(
  v.literal(10),
  v.literal(20),
  v.literal(40),
  v.literal(50),
  v.literal(80),
  v.literal(100),
);

const dealImportFieldValidators = {
  name: v.string(),
  account: v.string(),
  contactName: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  stage: v.optional(v.string()),
  status: v.optional(v.string()),
  value: v.optional(v.number()),
  probability: v.optional(v.number()),
  closeDate: v.optional(v.string()),
  ownerName: v.optional(v.string()),
  description: v.optional(v.string()),
  lastContactedAt: v.optional(v.string()),
  leadSource: v.optional(v.string()),
  lossReason: v.optional(v.string()),
  productId: v.optional(v.string()),
  quantity: v.optional(v.number()),
};

type DealImportInput = {
  name: string;
  account: string;
  contactName?: string;
  contactEmail?: string;
  stage?: string;
  status?: string;
  value?: number;
  probability?: number;
  closeDate?: string;
  ownerName?: string;
  description?: string;
  lastContactedAt?: string;
  leadSource?: string;
  lossReason?: string;
  productId?: string;
  quantity?: number;
};

const stageProbability: Record<DealStage, DealProbability> = {
  Uncontacted: 0,
  Contacted: 10,
  "Demo Given": 20,
  "Quote Pending Approval": 40,
  "Quote Sent": 50,
  Approved: 80,
  "Closed Won": 100,
};

const salesImportColumns = [
  "Date",
  "Transaction Type",
  "Invoice / Receipt No.",
  "Customer",
  "Product Description",
  "Qty Sold",
  "Product Category",
  "Source",
] as const;

const seedDeals = [
  {
    name: "Standard Bank - Core upgrade",
    account: "Standard Bank",
    contactName: "Barry Doyle",
    contactEmail: "barry@example.com",
    stage: "Quote Sent",
    status: "On Track",
    value: 980000,
    probability: 50,
    closeDate: "2026-07-15",
    ownerName: "Barry",
  },
  {
    name: "Takealot - Analytics platform",
    account: "Takealot Group",
    contactName: "Andrew Smit",
    contactEmail: "andrew@example.com",
    stage: "Contacted",
    status: "On Track",
    value: 412000,
    probability: 20,
    closeDate: "2026-08-02",
    ownerName: "Andrew",
  },
  {
    name: "Discovery - Member portal",
    account: "Discovery Health",
    contactName: "Mike Dlamini",
    contactEmail: "mike@example.com",
    stage: "Approved",
    status: "On Track",
    value: 1240000,
    probability: 80,
    closeDate: "2026-06-30",
    ownerName: "Mike",
  },
  {
    name: "Vodacom - Field ops rollout",
    account: "Vodacom",
    contactName: "Ntabiseng Mokoena",
    contactEmail: "ntabiseng@example.com",
    stage: "Approved",
    status: "On Track",
    value: 720000,
    probability: 80,
    closeDate: "2026-06-20",
    ownerName: "Ntabiseng",
  },
  {
    name: "Woolworths - Loyalty refresh",
    account: "Woolworths",
    contactName: "Julie Naidoo",
    contactEmail: "julie@example.com",
    stage: "Quote Sent",
    status: "At Risk",
    value: 540000,
    probability: 50,
    closeDate: "2026-07-22",
    ownerName: "Julie",
  },
  {
    name: "Capitec - Onboarding flow",
    account: "Capitec Bank",
    contactName: "Barry Doyle",
    contactEmail: "barry@example.com",
    stage: "Contacted",
    status: "On Track",
    value: 880000,
    probability: 20,
    closeDate: "2026-09-10",
    ownerName: "Barry",
  },
  {
    name: "MTN - Dealer dashboard",
    account: "MTN Group",
    contactName: "Andrew Smit",
    contactEmail: "andrew@example.com",
    stage: "Approved",
    status: "On Track",
    value: 1050000,
    probability: 80,
    closeDate: "2026-07-05",
    ownerName: "Andrew",
  },
  {
    name: "Shoprite - POS integration",
    account: "Shoprite Holdings",
    contactName: "Mike Dlamini",
    contactEmail: "mike@example.com",
    stage: "Closed Won",
    status: "Closed Won",
    value: 320000,
    probability: 100,
    closeDate: "2026-05-28",
    ownerName: "Mike",
  },
  {
    name: "Nedbank - Mobile pilot",
    account: "Standard Bank",
    contactName: "Ntabiseng Mokoena",
    contactEmail: "ntabiseng@example.com",
    stage: "Approved",
    status: "On Track",
    value: 260000,
    probability: 80,
    closeDate: "2026-06-25",
    ownerName: "Ntabiseng",
  },
] as const;

const dealBootstrapKey = "default";

function assertDealNotArchived(deal: Pick<Doc<"crm_deals">, "archivedAt">) {
  if (isRecordArchived(deal)) {
    throw new ConvexError("Restore this deal before editing it.");
  }
}

async function requireDealViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  if (!canViewDeals(user.profileKey)) {
    throw new ConvexError("You do not have access to Deals.");
  }

  return user;
}

async function requireDealEditor(ctx: QueryCtx | MutationCtx) {
  const user = await requireDealViewer(ctx);
  if (!canWriteDeals(user.profileKey)) {
    throw new ConvexError("You do not have permission to change deals.");
  }

  return user;
}

async function requireDealDetailsEditor(ctx: MutationCtx) {
  const user = await requireDealViewer(ctx);
  if (!canEditDealDetails(user.profileKey)) {
    throw new ConvexError("You do not have permission to edit deal details.");
  }

  return user;
}

async function requireDealEditorByUserId(ctx: MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewDeals(user.profileKey) || !canWriteDeals(user.profileKey)) {
    throw new ConvexError("You do not have permission to email deals.");
  }
  return user;
}

async function requireDealDeleter(ctx: QueryCtx | MutationCtx) {
  const user = await requireDealViewer(ctx);
  if (!canDeleteDeals(user.profileKey)) {
    throw new ConvexError("You do not have permission to delete deals.");
  }

  return user;
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeOptionalText(value: string | undefined) {
  return value?.trim() ?? "";
}

function validateDealFilters(filters: readonly DealFilter[]) {
  if (filters.length > MAX_DEAL_FILTERS) {
    throw new ConvexError(`No more than ${MAX_DEAL_FILTERS} deal filters may be active.`);
  }
  // Only Region may repeat (several regions; any matches).
  if (hasInvalidRepeatedFilters(filters) || filters.some((filter) => !filter.value.trim())) {
    throw new ConvexError("Deal filters must use unique columns and non-empty values.");
  }
  return filters.map((filter) => ({ ...filter, value: filter.value.trim() }));
}

function validateActivityCounter(value: number, fieldName: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ConvexError(`${fieldName} must be a non-negative whole number.`);
  }
  return value;
}

function addActivityCounter(current: number, increment: number, fieldName: string) {
  const total = current + increment;
  if (!Number.isSafeInteger(total)) {
    throw new ConvexError(`${fieldName} total is too large.`);
  }
  return total;
}

async function getWorkspaceTimeZone(ctx: QueryCtx | MutationCtx) {
  const settings = (await ctx.db.query("workspace_settings").take(1))[0];
  const timeZone = settings?.timeZone || DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function dateKeyInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return `${byType.get("year")}-${byType.get("month")}-${byType.get("day")}`;
}

function normalizeTextForMatch(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function inferOrganizationForDeal(ctx: QueryCtx | MutationCtx, deal: Doc<"crm_deals">) {
  if (deal.organizationId) {
    const organization = await ctx.db.get(deal.organizationId);
    if (organization) return organization;
  }
  if (deal.sourceContactId) {
    const contact = await ctx.db.get(deal.sourceContactId);
    if (contact?.organizationId) {
      const organization = await ctx.db.get(contact.organizationId);
      if (organization) return organization;
    }
  }
  if (deal.sourceLeadId) {
    const lead = await ctx.db.get(deal.sourceLeadId);
    if (lead?.organizationId) {
      const organization = await ctx.db.get(lead.organizationId);
      if (organization) return organization;
    }
  }

  const normalizedAccount = normalizeTextForMatch(deal.account);
  const organizations = await ctx.db.query("crm_organizations").collect();
  const exact = organizations.find((organization) => normalizeTextForMatch(organization.name) === normalizedAccount);
  if (exact) return exact;

  const domain = deal.contactEmail.split("@")[1]?.toLowerCase() ?? "";
  if (domain) {
    const domainMatch = organizations.find((organization) => {
      const website = organization.website.trim().toLowerCase();
      return (
        website &&
        (website.includes(domain) || domain.includes(website.replace(/^https?:\/\//, "")))
      );
    });
    if (domainMatch) return domainMatch;
  }

  return (
    organizations.find((organization) => {
      const normalizedOrganization = normalizeTextForMatch(organization.name);
      return (
        normalizedOrganization.includes(normalizedAccount) || normalizedAccount.includes(normalizedOrganization)
      );
    }) ?? null
  );
}

// `checkPermission: false` is for system bookings (public booking links) with no signed-in user.
export async function resolveOrganizationForDealDemo(
  ctx: MutationCtx,
  deal: Doc<"crm_deals">,
  actor: Doc<"users">,
  nowIso: string,
  checkPermission = true,
) {
  const inferred = await inferOrganizationForDeal(ctx, deal);
  if (inferred) {
    if (deal.organizationId !== inferred._id) {
      await ctx.db.patch(deal._id, {
        organizationId: inferred._id,
        updatedAt: nowIso,
        updatedByUserId: actor._id,
      });
    }
    return inferred;
  }

  if (checkPermission) await requireOrganizationEditor(ctx);
  const sourceLead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  const normalizedOrganizationType = sourceLead?.organizationType?.trim().toLowerCase() ?? "";
  const organizationType =
    organizationTypes.find((type) => type.toLowerCase() === normalizedOrganizationType) ?? "Primary";
  const organizationId = await ctx.db.insert("crm_organizations", {
    name: normalizeRequiredText(deal.account, "Deal account"),
    type: organizationType,
    status: "Prospect",
    location: "Not provided",
    region: "Not provided",
    website: "",
    phone: sourceLead?.mobile?.trim() || sourceLead?.phone.trim() || "",
    email: deal.contactEmail.trim(),
    sizeLabel: "",
    learnerCount: 0,
    gradeBands: [],
    currentSolutions: [],
    ownerUserId: actor._id,
    ownerName: actor.fullName,
    notes: `Created automatically when a demo was booked from deal ${deal.name}.`,
    lastContactAt: "",
    nextFollowUpAt: "",
    createdAt: nowIso,
    updatedAt: nowIso,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });
  const organization = await ctx.db.get(organizationId);
  if (!organization) throw new ConvexError("The deal's organization could not be created.");
  await ctx.db.patch(deal._id, { organizationId, updatedAt: nowIso, updatedByUserId: actor._id });
  return organization;
}

function normalizeRequiredDate(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized.slice(0, 10);
}

function normalizeNonNegativeQuantity(value: number | undefined, field: string) {
  if (value === undefined) {
    return 0;
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new ConvexError(`${field} must be 0 or greater.`);
  }

  return Math.round(value);
}

function normalizeNonNegativeNumber(value: number | undefined, field: string) {
  if (value === undefined) {
    return 0;
  }

  if (!Number.isFinite(value) || value < 0) {
    throw new ConvexError(`${field} must be 0 or greater.`);
  }

  return value;
}

function normalizeStage(value: string | undefined): DealStage {
  if (dealStages.includes(value as DealStage)) return value as DealStage;

  switch (normalizeOptionalText(value).toLowerCase()) {
    case "proposal":
    case "identify decision makers":
    case "negotiation":
    case "closing":
    case "proposal/price quote":
    case "negotiation/review":
      return "Quote Sent";
    case "closed won":
      return "Closed Won";
    case "qualification":
    case "needs analysis":
    default:
      return "Contacted";
  }
}

function importedStatusForStage(value: string | undefined) {
  const normalized = normalizeOptionalText(value).toLowerCase();
  if (normalized === "closed won") return "Closed Won" as const;
  if (normalized === "closed lost") return "Closed Lost" as const;
  return undefined;
}

function normalizeStatus(value: string | undefined, stage: DealStage): DealStatus {
  if (stage === "Closed Won") {
    return "Closed Won";
  }

  return dealStatuses.includes(value as DealStatus) ? (value as DealStatus) : "On Track";
}

function normalizeProbability(
  _value: number | undefined,
  stage: DealStage,
  status: DealStatus,
): DealProbability {
  if (status === "Closed Won") {
    return 100;
  }

  if (status === "Closed Lost") {
    return 0;
  }

  return stageProbability[stage];
}

function normalizeClassification(stageValue: string | undefined, statusValue: string | undefined) {
  let stage = normalizeStage(stageValue);
  let status = normalizeStatus(statusValue, stage);
  if (status === "Closed Won") stage = "Closed Won";
  if (status === "Closed Lost") stage = "Contacted";
  status = normalizeStatus(status, stage);
  return { stage, status, probability: normalizeProbability(undefined, stage, status) };
}


// Manual Deal saves pick a tag from the shared option list; an unchanged legacy tag stays valid.
async function requireListedTag(ctx: MutationCtx, value: string | undefined, previous?: string) {
  if (!optionKey(value)) return undefined;
  const listed = normalizeListedOption(value, await loadOptions(ctx, "tag"), previous, "Choose a tag from the list.");
  if (!listed.ok) throw new ConvexError(listed.error);
  return listed.value;
}

// Loss reasons come from Settings > Dropdown fields (field "lossReason").
function requireLossReason(value: string | undefined, previous: string | undefined, options: readonly string[]) {
  const reason = normalizeLossReason(value, previous, options);
  if (!reason.ok) throw new ConvexError(reason.error);
  return reason.value;
}

// Status changes: won → Closed Won stage, lost → Contacted/0%, and reopening a lost or won deal
// returns it to the first deal stage (40%) so it stays in the Deals module.
function stageForStatusChange(existingStage: string, requestedStatus: DealStatus): DealStage {
  if (requestedStatus === "Closed Won") return "Closed Won";
  if (requestedStatus === "Closed Lost") return "Contacted";
  const stage = normalizeStage(existingStage);
  if (stage === "Closed Won" || !(dealPipelineStages as readonly string[]).includes(stage)) {
    return "Quote Pending Approval";
  }
  return stage;
}

function canonicalizeDealImport(input: DealImportInput, fallbackOwnerName: string, leadSourceOptions: readonly string[]) {
  const classification = normalizeClassification(
    input.stage,
    input.status ?? importedStatusForStage(input.stage),
  );

  return {
    name: normalizeRequiredText(input.name, "Deal name"),
    account: normalizeRequiredText(input.account, "Account"),
    contactName: normalizeOptionalText(input.contactName),
    contactEmail: normalizeOptionalText(input.contactEmail),
    stage: classification.stage,
    status: classification.status,
    value: normalizeNonNegativeNumber(input.value, "Value"),
    probability: classification.probability,
    closeDate: normalizeOptionalText(input.closeDate).slice(0, 10),
    ownerName: fallbackOwnerName,
    description: normalizeOptionalText(input.description),
    lastContactedAt: normalizeOptionalText(input.lastContactedAt),
    leadSource: canonicalLeadSource(normalizeOptionalText(input.leadSource), leadSourceOptions),
    lossReason: normalizeOptionalText(input.lossReason),
    productId: normalizeOptionalText(input.productId),
    quantity: Math.max(1, Math.round(normalizeNonNegativeNumber(input.quantity, "Quantity") || 1)),
  };
}

function dealImportKey(deal: Pick<DealImportInput, "name" | "account">) {
  return `${deal.name.trim().toLowerCase()}::${deal.account.trim().toLowerCase()}`;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

async function findAccountByName(ctx: MutationCtx, accountName: string) {
  const matches = await ctx.db
    .query("crm_accounts")
    .withIndex("by_name", (queryBuilder) => queryBuilder.eq("name", accountName))
    .take(1);
  return matches[0] ?? null;
}

async function syncAccountMetrics(
  ctx: MutationCtx,
  accountName: string,
  fallbackOwnerName: string,
  fallbackContactName: string,
  actor: { _id: Id<"users">; fullName: string },
) {
  if (!accountName.trim()) {
    return;
  }

  const deals = await ctx.db
    .query("crm_deals")
    .withIndex("by_account", (queryBuilder) => queryBuilder.eq("account", accountName))
    .collect();
  const openDeals = deals.filter(
    (deal) => deal.status !== "Closed Won" && deal.status !== "Closed Lost",
  ).length;
  const totalValueZar = deals.reduce((sum, deal) => sum + deal.value, 0);
  const account = await findAccountByName(ctx, accountName);
  const now = new Date().toISOString();
  const latestOwner = deals[0]?.ownerName ?? fallbackOwnerName;
  const latestContact = deals[0]?.contactName ?? fallbackContactName;

  if (account) {
    await ctx.db.patch(account._id, {
      dealsCount: deals.length,
      openDeals,
      totalValueZar,
      ownerName: latestOwner || account.ownerName,
      contactName: latestContact || account.contactName,
      updatedAt: now,
    });
    return;
  }

  if (deals.length === 0) {
    return;
  }

  await ctx.db.insert("crm_accounts", {
    name: accountName,
    contactName: latestContact,
    dealsCount: deals.length,
    openDeals,
    touchpoints: 0,
    lastContactAt: "",
    totalValueZar,
    ownerName: latestOwner || fallbackOwnerName || actor.fullName,
    industry: "",
    city: "",
    website: "",
    employeeBand: "",
    notes: "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });
}

export function mapDeal(document: {
  _id: string;
  name: string;
  account: string;
  contactName: string;
  contactEmail: string;
  organizationId?: string;
  stage: string;
  status: DealStatus;
  value: number;
  probability: number;
  closeDate: string;
  ownerName: string;
  description?: string;
  leadSource?: string;
  lossReason?: string;
  tag?: string;
  productId: string;
  quantity: number;
  sourceLeadId?: string;
  sourceQuoteId?: string;
  sourceContactId?: string;
  lastContactedAt?: string;
  lastActivityAt?: string;
  archivedAt?: string;
  createdAt?: string;
  updatedAt: string;
}, lead?: Doc<"crm_leads"> | null, organizationRegions?: ReadonlyMap<string, string>) {
  const organizationId = document.organizationId ?? lead?.organizationId;
  return {
    leadDetails: leadDetailsForDeal(lead),
    ownerUserId: lead?.ownerUserId ?? null,
    id: document._id,
    name: document.name,
    account: lead?.company ?? document.account,
    // The lead's Region, else the organization's (region.lib.ts); "" without either.
    region: resolveRegion(lead?.state, organizationId ? organizationRegions?.get(String(organizationId)) : undefined),
    organizationId: document.organizationId ?? null,
    contactName: lead?.contactName ?? document.contactName,
    contactEmail: lead?.email ?? document.contactEmail,
    stage: normalizeStage(document.stage),
    status: document.status,
    value: document.value,
    probability: document.probability,
    closeDate: document.closeDate,
    owner: lead?.ownerName ?? document.ownerName,
    description: lead?.description ?? document.description ?? "",
    leadSource: lead?.leadSource ?? document.leadSource ?? "",
    lossReason: document.lossReason ?? "",
    // Deal-only; never read from the linked Lead.
    tag: document.tag ?? "",
    productId: document.productId || null,
    quantity: document.quantity,
    sourceLeadId: document.sourceLeadId ?? null,
    sourceQuoteId: document.sourceQuoteId ?? null,
    sourceContactId: document.sourceContactId ?? null,
    lastContactedAt: document.lastContactedAt ?? null,
    // Any update to the Deal (or its Lead) counts as its Last Contact.
    lastActivityAt: latestActivityTimestamp(document.lastActivityAt, document.lastContactedAt),
    archivedAt: document.archivedAt ?? null,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt,
  };
}

function mapSale(document: Doc<"crm_deal_sales">) {
  return {
    id: document._id,
    transactionDate: document.transactionDate,
    transactionType: document.transactionType,
    invoiceReceiptNo: document.invoiceReceiptNo,
    customer: document.customer,
    productDescription: document.productDescription,
    qtySold: document.qtySold,
    productCategory: document.productCategory,
    source: document.source,
    updatedAt: document.updatedAt,
  };
}

function matchesSaleSearch(sale: ReturnType<typeof mapSale>, search: string) {
  if (!search) {
    return true;
  }

  const haystack = [
    sale.transactionDate,
    sale.transactionType,
    sale.invoiceReceiptNo,
    sale.customer,
    sale.productDescription,
    sale.productCategory,
    sale.source,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(search);
}

const salesFieldValidators = {
  transactionDate: v.string(),
  transactionType: v.optional(v.string()),
  invoiceReceiptNo: v.optional(v.string()),
  customer: v.string(),
  productDescription: v.string(),
  qtySold: v.optional(v.number()),
  productCategory: v.optional(v.string()),
  source: v.optional(v.string()),
};

type SaleInput = {
  transactionDate: string;
  transactionType?: string;
  invoiceReceiptNo?: string;
  customer: string;
  productDescription: string;
  qtySold?: number;
  productCategory?: string;
  source?: string;
};

function canonicalizeSaleInput(input: SaleInput) {
  return {
    transactionDate: normalizeRequiredDate(input.transactionDate, "Date"),
    transactionType: normalizeOptionalText(input.transactionType) || "Sale",
    invoiceReceiptNo: normalizeOptionalText(input.invoiceReceiptNo),
    customer: normalizeRequiredText(input.customer, "Customer"),
    productDescription: normalizeOptionalText(input.productDescription) || "Unspecified",
    qtySold: normalizeNonNegativeQuantity(input.qtySold, "Qty sold"),
    productCategory: normalizeOptionalText(input.productCategory) || "Uncategorized",
    source: normalizeOptionalText(input.source) || "Unknown",
  };
}

function saleImportKey(sale: ReturnType<typeof canonicalizeSaleInput>) {
  return [
    sale.transactionDate,
    sale.transactionType,
    sale.invoiceReceiptNo,
    sale.customer,
    sale.productDescription,
    sale.qtySold,
    sale.productCategory,
    sale.source,
  ]
    .map((value) => String(value).trim().toLowerCase())
    .join("::");
}

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireDealEditor(ctx);
    const bootstrapState = await ctx.db
      .query("crm_deal_bootstrap_state")
      .withIndex("by_key", (queryBuilder) => queryBuilder.eq("key", dealBootstrapKey))
      .take(1);
    if (bootstrapState.length > 0) {
      return { seeded: false };
    }

    const existing = await ctx.db.query("crm_deals").take(1);
    if (existing.length > 0) {
      const now = new Date().toISOString();
      await ctx.db.insert("crm_deal_bootstrap_state", {
        key: dealBootstrapKey,
        seededAt: now,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
      return { seeded: false };
    }

    const now = new Date().toISOString();
    for (const deal of seedDeals) {
      await ctx.db.insert("crm_deals", {
        ...deal,
        stage: deal.stage as DealStage,
        status: deal.status as DealStatus,
        productId: "",
        quantity: 1,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }

    await ctx.db.insert("crm_deal_bootstrap_state", {
      key: dealBootstrapKey,
      seededAt: now,
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    return { seeded: true };
  },
});

export const getOverview = query({
  args: {
    filters: v.optional(v.array(dealFilterValidator)),
    search: v.optional(v.string()),
    archiveScope: v.optional(v.string()),
    addedPeriod: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireDealViewer(ctx);
    const filters = validateDealFilters(args.filters ?? []);
    const archiveScope = normalizeArchiveScope(args.archiveScope);
    const leads = new Map((await ctx.db.query("crm_leads").collect()).map(lead => [String(lead._id), lead]));
    const organizationRegions = await allOrganizationRegions(ctx);
    const visibleDeals = (await ctx.db.query("crm_deals").collect())
      .filter(deal => matchesArchiveScope(deal, archiveScope))
      .map(deal => mapDeal(deal, deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined, organizationRegions))
      .filter(isDealPipelineVisible);
    const addedRange = await resolveAddedRange(ctx, args.addedPeriod);
    const deals = searchDeals(
      filterDealsExact(visibleDeals, filters).filter((deal) => isAddedInRange(deal.createdAt ?? undefined, addedRange)),
      args.search ?? "",
    ).sort(
      (left, right) => right.updatedAt.localeCompare(left.updatedAt),
    );

    // Open deals only, matching the Home dashboard's Active Deals and Pipeline Value: Closed
    // Won/Lost rows are listed here as history but are no longer pipeline.
    const openDeals = deals.filter(
      (deal) => deal.status !== "Closed Won" && deal.status !== "Closed Lost",
    );

    return {
      deals,
      summary: {
        totalDeals: deals.length,
        openDeals: openDeals.length,
        totalPipelineValue: openDeals.reduce((sum, deal) => sum + deal.value, 0),
      },
      // Kanban: the quote-stage pipeline columns, then lost history grouped by status.
      stages: [...dealPipelineStages, DEAL_LOST_COLUMN].map((stage) => {
        const stageDeals = deals.filter((deal) =>
          stage === DEAL_LOST_COLUMN
            ? deal.status === "Closed Lost"
            : deal.status !== "Closed Lost" && deal.stage === stage,
        );
        return {
          id: stage,
          name: stage,
          deals: stageDeals,
          totalValue: stageDeals.reduce((sum, deal) => sum + deal.value, 0),
        };
      }),
    };
  },
});

export const getDealById = query({
  args: { dealId: v.id("crm_deals") },
  handler: async (ctx, args) => {
    await requireDealViewer(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal || !isDealPipelineVisible(deal)) return null;
    const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : undefined;
    const organizationRegions = await loadOrganizationRegions(ctx, [deal.organizationId ?? lead?.organizationId]);
    return mapDeal(deal, lead, organizationRegions);
  },
});

export const listDealFilterOptions = query({
  args: { column: dealFilterColumnValidator },
  handler: async (ctx, args) => {
    await requireDealViewer(ctx);
    const leads = new Map((await ctx.db.query("crm_leads").collect()).map(lead => [String(lead._id), lead]));
    const organizationRegions = await allOrganizationRegions(ctx);
    const deals = (await ctx.db.query("crm_deals").collect())
      .filter(deal => !isRecordArchived(deal))
      .map(deal => mapDeal(deal, deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined, organizationRegions))
      .filter(isDealPipelineVisible);
    const values = new Set<string>();
    for (const deal of deals) {
      const rawValue = deal[args.column];
      const value = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
      if (value) values.add(value);
    }
    return Array.from(values).sort((left, right) =>
      left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }),
    );
  },
});

export const listDealIds = query({
  args: {
    filters: v.array(dealFilterValidator),
    search: v.optional(v.string()),
    archiveScope: v.optional(v.string()),
    addedPeriod: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireDealEditor(ctx);
    const filters = validateDealFilters(args.filters);
    const archiveScope = normalizeArchiveScope(args.archiveScope);
    const leads = new Map((await ctx.db.query("crm_leads").collect()).map(lead => [String(lead._id), lead]));
    const organizationRegions = await allOrganizationRegions(ctx);
    const visibleDeals = (await ctx.db.query("crm_deals").collect())
      .filter(deal => matchesArchiveScope(deal, archiveScope))
      .map(deal => mapDeal(deal, deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined, organizationRegions))
      .filter(isDealPipelineVisible);
    const addedRange = await resolveAddedRange(ctx, args.addedPeriod);
    const deals = searchDeals(
      filterDealsExact(visibleDeals, filters).filter((deal) => isAddedInRange(deal.createdAt ?? undefined, addedRange)),
      args.search ?? "",
    );
    return { dealIds: deals.map((deal) => deal.id), total: deals.length };
  },
});

export const getDealActivityHistory = query({
  args: { dealId: v.id("crm_deals") },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Deal not found.");

    const [entries, dealDemos, timeZone] = await Promise.all([
      ctx.db
        .query("crm_deal_activity_entries")
        .withIndex("by_deal_createdAt", (index) => index.eq("dealId", args.dealId))
        .collect(),
      ctx.db
        .query("crm_demos")
        .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", args.dealId))
        .collect(),
      getWorkspaceTimeZone(ctx),
    ]);
    const demoMap = new Map(dealDemos.map((demo) => [demo._id, demo]));
    const mappedEntries = entries
      .map((entry) => {
        const demo = entry.scheduledDemoId ? demoMap.get(entry.scheduledDemoId) : undefined;
        return {
          id: entry._id,
          userId: entry.userId,
          userName: entry.userName,
          activityDate: entry.activityDate,
          callsMade: entry.callsMade,
          demosBooked: entry.demosBooked,
          demosGiven: entry.demosGiven,
          scheduledDemoId: entry.scheduledDemoId ?? null,
          demoScheduledDate: demo?.scheduledDate ?? entry.demoScheduledDate ?? null,
          demoScheduledTime: demo?.scheduledTime ?? entry.demoScheduledTime ?? null,
          demoStatus: demo?.status ?? null,
          confirmationEmail: demo?.confirmationEmail ? { status: demo.confirmationEmail.status, recipientEmail: demo.confirmationEmail.recipientEmail, error: demo.confirmationEmail.error ?? null } : null,
          canRetryConfirmation: Boolean(demo?.confirmationEmail?.status === "failed" && demo.status !== "Cancelled" && canWriteDeals(viewer.profileKey) && (demo.createdByUserId === viewer._id || ["admin", "sales_manager"].includes(viewer.profileKey))),
          note: entry.note,
          createdAt: entry.createdAt,
        };
      })
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const totals = mappedEntries.reduce(
      (current, entry) => ({
        callsMade: current.callsMade + entry.callsMade,
        demosBooked: current.demosBooked + entry.demosBooked,
        demosGiven: current.demosGiven + entry.demosGiven,
      }),
      { callsMade: 0, demosBooked: 0, demosGiven: 0 },
    );
    // Demos completed come from the deal's completed demos (logged counts remain for history).
    totals.demosGiven += dealDemos.filter((demo) => demo.status === "Completed").length;
    const nowIso = new Date().toISOString();
    const nextDemo = dealDemos
      .filter((demo) => demo.status === "Scheduled" || demo.status === "Rescheduled")
      .map((demo) => ({
        demo,
        scheduledAt:
          demo.scheduledAt ??
          tryGetDemoTiming(demo.scheduledDate, demo.scheduledTime, timeZone)?.scheduledAt ??
          "",
      }))
      .filter((item) => item.scheduledAt > nowIso)
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))[0];

    let mobile = "";
    let phone = "";
    if (deal.sourceContactId) {
      const contact = await ctx.db.get(deal.sourceContactId);
      mobile = contact?.whatsapp ?? "";
      phone = contact?.phone ?? "";
    }
    if (!mobile && !phone && deal.sourceLeadId) {
      const lead = await ctx.db.get(deal.sourceLeadId);
      mobile = lead?.mobile ?? "";
      phone = lead?.phone ?? "";
    }
    if (!mobile && !phone && deal.contactEmail.trim()) {
      const contact = await ctx.db
        .query("crm_contacts")
        .withIndex("by_email", (index) => index.eq("email", deal.contactEmail.trim().toLowerCase()))
        .first();
      mobile = contact?.whatsapp ?? "";
      phone = contact?.phone ?? "";
    }
    const resolvedOrganization = await inferOrganizationForDeal(ctx, deal);

    return {
      totals,
      nextDemo: nextDemo
        ? {
            id: nextDemo.demo._id,
            scheduledDate: nextDemo.demo.scheduledDate,
            scheduledTime: nextDemo.demo.scheduledTime,
            scheduledAt: nextDemo.scheduledAt,
            type: nextDemo.demo.type,
            productLabel: nextDemo.demo.productLabel,
            status: nextDemo.demo.status,
          }
        : null,
      contactChannels: { mobile, phone },
      resolvedOrganizationId: resolvedOrganization?._id ?? null,
      timeZone,
      entries: mappedEntries.slice(0, 100),
      totalEntries: mappedEntries.length,
      hasMore: mappedEntries.length > 100,
    };
  },
});

export const prepareDealEmail = internalMutation({
  args: { actorUserId: v.id("users"), dealId: v.id("crm_deals") },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditorByUserId(ctx, args.actorUserId);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Deal not found.");
    assertDealNotArchived(deal);
    const recipientEmail = normalizeForecastRecipientEmail(deal.contactEmail);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 254) {
      throw new ConvexError("This deal does not have a valid contact email address.");
    }
    const suppression = await ctx.db
      .query("crm_forecast_email_suppressions")
      .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
      .unique();
    if (suppression) throw new ConvexError(suppressionReasonLabel(suppression.reason));
    const sender = await requireUserEmailSender(ctx, viewer);
    return {
      recipientEmail,
      actorName: externalDisplayName(viewer),
      recipientName: deal.contactName || "",
      targetLabel: deal.account || deal.contactName || "",
      ...sender,
    };
  },
});

export const recordDealEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    dealId: v.id("crm_deals"),
    recipientEmail: v.string(),
    subject: v.string(),
    providerEmailId: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditorByUserId(ctx, args.actorUserId);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Deal not found.");
    if (normalizeForecastRecipientEmail(deal.contactEmail) !== args.recipientEmail) {
      throw new ConvexError("The deal contact email changed before the message was recorded.");
    }
    if (await successfulSendRecorded(ctx, "deal", deal._id, args.providerEmailId)) return { id: deal._id, lastContactedAt: deal.lastContactedAt };
    const nowIso = new Date().toISOString();
    await ctx.db.patch(deal._id, {
      lastContactedAt: nowIso,
      updatedAt: nowIso,
      updatedByUserId: viewer._id,
    });
    await recordDealActivity(ctx, deal._id, nowIso, true);
    await reclassifyDealOpportunity(ctx, deal._id, viewer, "deal-email-accepted", { contacted: true }, nowIso, {
      contactOnly: true,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: nowIso,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "deal.email_sent",
      aggregateType: "deal",
      aggregateId: deal._id,
      detail: `${viewer.fullName} emailed ${deal.contactName || deal.account}.`,
      data: {
        recipientEmail: args.recipientEmail,
        subject: args.subject,
        providerEmailId: args.providerEmailId,
        senderEmail: args.senderEmail,
      },
      metadata: { source: "deal-detail" },
    });
    return { id: deal._id, lastContactedAt: nowIso };
  },
});

export const logDealActivity = mutation({
  args: {
    dealId: v.id("crm_deals"),
    submissionKey: v.optional(v.string()),
    callsMade: v.number(),
    demosGiven: v.number(),
    note: v.string(),
    demoBooking: v.optional(
      v.object({
        scheduledDate: v.string(),
        scheduledTime: v.string(),
        type: v.string(),
        productLabel: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Deal not found.");
    assertDealNotArchived(deal);
    const submissionKey = args.submissionKey?.trim();
    if (submissionKey && submissionKey.length > 100) throw new ConvexError("Invalid submission key.");
    if (submissionKey) {
      const previous = await ctx.db.query("crm_deal_activity_entries").withIndex("by_user_submissionKey", q => q.eq("userId", viewer._id).eq("submissionKey", submissionKey)).unique();
      if (previous) {
        if (previous.dealId !== deal._id) throw new ConvexError("This submission belongs to a different deal.");
        const demo = previous.scheduledDemoId ? await ctx.db.get(previous.scheduledDemoId) : null;
        const priorLog = await ctx.db.query("crm_activity_logs").withIndex("by_user_date", q => q.eq("userId", viewer._id).eq("activityDate", previous.activityDate)).first();
        return { dealActivityId: previous._id, activityDate: previous.activityDate, userId: viewer._id, userName: previous.userName, totals: { callsMade: priorLog?.callsMade ?? 0, demosBooked: priorLog?.demosBooked ?? 0, demosGiven: priorLog?.demosGiven ?? 0 }, noteAdded: Boolean(previous.note), scheduledDemoId: previous.scheduledDemoId ?? null, demoScheduledAt: demo?.scheduledAt ?? null };
      }
    }
    const callsMade = validateActivityCounter(args.callsMade, "Calls made");
    const demosGiven = validateActivityCounter(args.demosGiven, "Demos given");
    const demosBooked = args.demoBooking ? 1 : 0;
    if (args.note.length > MAX_ACTIVITY_NOTE_LENGTH) {
      throw new ConvexError(
        `Notes must be ${MAX_ACTIVITY_NOTE_LENGTH.toLocaleString("en-US")} characters or fewer.`,
      );
    }
    const note = args.note.trim();
    if (!callsMade && !demosGiven && !demosBooked && !note) {
      throw new ConvexError("Enter activity, book a demo, or add a note before saving.");
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = dateKeyInTimeZone(now, timeZone);
    let scheduledDemoId: Id<"crm_demos"> | undefined;
    let demoSchedule: ReturnType<typeof getDemoTiming> | undefined;
    let confirmationSkippedReason: string | null = null;

    if (args.demoBooking) {
      await requireDemoEditor(ctx);
      const type = normalizeDemoType(args.demoBooking.type, true);
      const productLabel = normalizeRequiredText(args.demoBooking.productLabel, "Product");
      if (productLabel.length > 200)
        throw new ConvexError("Product must be 200 characters or fewer.");
      demoSchedule = getDemoTiming(
        args.demoBooking.scheduledDate,
        args.demoBooking.scheduledTime,
        timeZone,
        { requireFuture: true, now },
      );
      const prepared = await tryPrepareDemoConfirmation(ctx, viewer, deal, { ...demoSchedule, type, productLabel }, timeZone);
      const confirmationEmail = prepared.confirmation;
      confirmationSkippedReason = prepared.skippedReason;
      const organization = await resolveOrganizationForDealDemo(ctx, deal, viewer, nowIso);
      const sourceContact = deal.sourceContactId ? await ctx.db.get(deal.sourceContactId) : null;
      scheduledDemoId = await ctx.db.insert("crm_demos", {
        confirmationEmail,
        organizationId: organization._id,
        contactId: sourceContact?._id,
        sourceDealId: deal._id,
        salespersonUserId: viewer._id,
        salespersonName: viewer.fullName,
        ...demoSchedule,
        type,
        productLabel,
        attendees: deal.contactName.trim() ? [deal.contactName.trim()] : [],
        status: "Scheduled",
        outcome: "",
        notes: "",
        nextAction: "",
        followUpDate: "",
        createdAt: nowIso,
        updatedAt: nowIso,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
      // Online demos get their Google Meet / Zoom link on the server (invitations go out with it).
      if (type === "Online") {
        await ctx.scheduler.runAfter(0, internal.demoMeetingActions.ensureDemoMeeting, {
          demoId: scheduledDemoId,
          actorUserId: viewer._id,
        });
      }
      if (confirmationEmail) {
        await ctx.scheduler.runAfter(0, internal.demoConfirmationEmails.sendConfirmation, { demoId: scheduledDemoId });
      }
      await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "demo.scheduled",
        aggregateType: "demo",
        aggregateId: scheduledDemoId,
        detail: `Scheduled demo for ${organization.name} from deal ${deal.name}.`,
        data: {
          dealId: deal._id,
          organizationId: organization._id,
          scheduledDate: demoSchedule.scheduledDate,
          scheduledTime: demoSchedule.scheduledTime,
          type,
          productLabel,
        },
        metadata: { source: "deal-detail" },
      });
    }

    const existingLog = await ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) =>
        index.eq("userId", viewer._id).eq("activityDate", activityDate),
      )
      .first();
    const totals = {
      callsMade: addActivityCounter(existingLog?.callsMade ?? 0, callsMade, "Calls made"),
      demosBooked: addActivityCounter(existingLog?.demosBooked ?? 0, demosBooked, "Demos booked"),
      demosGiven: addActivityCounter(existingLog?.demosGiven ?? 0, demosGiven, "Demos given"),
    };
    let activityLogId: Id<"crm_activity_logs">;
    if (existingLog) {
      activityLogId = existingLog._id;
      await ctx.db.patch(existingLog._id, {
        ...totals,
        updatedAt: nowIso,
        updatedByUserId: viewer._id,
      });
    } else {
      activityLogId = await ctx.db.insert("crm_activity_logs", {
        userId: viewer._id,
        activityDate,
        ...totals,
        notes: "",
        createdAt: nowIso,
        updatedAt: nowIso,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }
    const auditEventId = await appendAdminAuditEvent(ctx, {
      occurredAt: nowIso,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: existingLog ? "activity.updated" : "activity.logged",
      aggregateType: "activity",
      aggregateId: activityLogId,
      detail: `${viewer.fullName} logged activity from deal ${deal.name} for ${activityDate}.`,
      data: {
        activityDate,
        dealId: deal._id,
        callsMade,
        demosBooked,
        demosGiven,
        scheduledDemoId: scheduledDemoId ?? null,
        demoScheduledDate: demoSchedule?.scheduledDate ?? null,
        demoScheduledTime: demoSchedule?.scheduledTime ?? null,
      },
      metadata: { source: "deal-detail" },
    });
    const dealActivityId = await ctx.db.insert("crm_deal_activity_entries", {
      submissionKey,
      dealId: deal._id,
      userId: viewer._id,
      userName: viewer.fullName,
      activityDate,
      callsMade,
      demosBooked,
      demosGiven,
      scheduledDemoId,
      demoScheduledDate: demoSchedule?.scheduledDate,
      demoScheduledTime: demoSchedule?.scheduledTime,
      note,
      createdAt: nowIso,
      sourceAuditEventId: auditEventId,
    });
    await recordDealActivity(ctx, deal._id, nowIso, callsMade > 0 || demosGiven > 0);
    if (callsMade > 0 || demosGiven > 0) {
      await reclassifyDealOpportunity(
        ctx,
        deal._id,
        viewer,
        demosGiven > 0 ? "deal-demo-given-logged" : "deal-call-logged",
        { contacted: true, demoCompleted: demosGiven > 0 },
        nowIso,
        { contactOnly: demosGiven === 0 },
      );
    }
    return {
      dealActivityId,
      activityDate,
      userId: viewer._id,
      userName: viewer.fullName,
      totals,
      noteAdded: Boolean(note),
      scheduledDemoId: scheduledDemoId ?? null,
      demoScheduledAt: demoSchedule?.scheduledAt ?? null,
      confirmationSkippedReason,
    };
  },
});

// "Chat on WhatsApp" on a Deal counts as contact, like the Lead button: it refreshes the Deal's
// contact time and moves it to Contacted (10%) when lower.
export const recordDealWhatsAppContact = mutation({
  args: { dealId: v.id("crm_deals") },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const deal = await ctx.db.get(args.dealId);
    if (!deal) throw new ConvexError("Deal not found.");
    assertDealNotArchived(deal);
    const nowIso = new Date().toISOString();
    await recordDealActivity(ctx, deal._id, nowIso, true);
    await reclassifyDealOpportunity(ctx, deal._id, viewer, "deal-whatsapp-click", { contacted: true }, nowIso, {
      contactOnly: true,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: nowIso,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "deal.whatsapp_opened",
      aggregateType: "deal",
      aggregateId: deal._id,
      detail: `${viewer.fullName} opened WhatsApp for deal ${deal.name}.`,
      data: { channel: "whatsapp" },
      metadata: { source: "deal-detail" },
    });
    return { id: deal._id };
  },
});

// Deals bulk "Log activity": one call and/or one completed (impromptu, optionally backdated) demo
// per selected deal, matching leads.bulkLogLeadActivity.
export const bulkLogDealActivity = mutation({
  args: {
    dealIds: v.array(v.id("crm_deals")),
    activityDate: v.string(),
    callMade: v.boolean(),
    demoCompleted: v.optional(
      v.object({ type: v.string(), productLabel: v.string(), outcome: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    if (!args.callMade && !args.demoCompleted) {
      throw new ConvexError("Choose Call made, Demo completed, or both.");
    }
    if (args.demoCompleted) await requireDemoEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.dealIds);
    if (batch.error) throw new ConvexError(batch.error);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = requirePastOrTodayDate(args.activityDate, timeZone, "Activity date");
    const productLabel = args.demoCompleted
      ? normalizeRequiredText(args.demoCompleted.productLabel, "Product")
      : "";
    const nowIso = new Date().toISOString();
    let calls = 0;
    let demos = 0;
    let skipped = 0;
    for (const dealId of batch.ids) {
      const deal = await ctx.db.get(dealId);
      if (!deal || deal.archivedAt || (args.demoCompleted && !isBookableDeal(deal))) {
        skipped++;
        continue;
      }
      let demoId: Id<"crm_demos"> | undefined;
      if (args.demoCompleted) {
        const organization = await resolveOrganizationForDealDemo(ctx, deal, viewer, nowIso);
        const sourceContact = deal.sourceContactId ? await ctx.db.get(deal.sourceContactId) : null;
        demoId = await insertCompletedDemo(ctx, viewer, {
          organizationId: organization._id,
          contactId: sourceContact?._id,
          sourceDealId: deal._id,
          salespersonUserId: viewer._id,
          salespersonName: viewer.fullName,
          completedDate: activityDate,
          type: args.demoCompleted.type,
          productLabel,
          attendees: deal.contactName.trim() ? [deal.contactName.trim()] : [],
          outcome: args.demoCompleted.outcome,
        });
        demos++;
      }
      const auditEventId = await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "activity.logged",
        aggregateType: "deal",
        aggregateId: deal._id,
        detail: `${viewer.fullName} bulk-logged activity on deal ${deal.name} for ${activityDate}.`,
        data: { activityDate, callMade: args.callMade, demoId: demoId ?? null },
        metadata: { source: "deals-bulk-activity" },
      });
      // Demos count through their completed crm_demos row, so the entry only links it.
      await ctx.db.insert("crm_deal_activity_entries", {
        dealId: deal._id,
        userId: viewer._id,
        userName: viewer.fullName,
        activityDate,
        callsMade: args.callMade ? 1 : 0,
        demosBooked: 0,
        demosGiven: 0,
        scheduledDemoId: demoId,
        note: "",
        createdAt: nowIso,
        sourceAuditEventId: auditEventId,
      });
      if (args.callMade) {
        calls++;
        await reclassifyDealOpportunity(ctx, deal._id, viewer, "deal-call-logged", { contacted: true }, nowIso, {
          contactOnly: true,
        });
      }
      await recordDealActivity(ctx, deal._id, nowIso, true);
    }
    await incrementDailyActivity(ctx, viewer._id, activityDate, { callsMade: calls });
    return { calls, demos, skipped };
  },
});

export const listSales = query({
  args: {},
  handler: async (ctx) => {
    await requireDealViewer(ctx);
    const sales = (await ctx.db.query("crm_deal_sales").collect())
      .map(mapSale)
      .sort(
        (left, right) =>
          right.transactionDate.localeCompare(left.transactionDate) ||
          right.updatedAt.localeCompare(left.updatedAt),
      );

    return {
      sales,
      summary: {
        totalSales: sales.length,
        totalQtySold: sales.reduce((sum, sale) => sum + sale.qtySold, 0),
      },
    };
  },
});

export const importSales = mutation({
  args: {
    sales: v.array(v.object(salesFieldValidators)),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    if (args.sales.length > 200) {
      throw new ConvexError("Import batches are limited to 200 sales records.");
    }

    const existingSales = await ctx.db.query("crm_deal_sales").collect();
    const existingByKey = new Map(existingSales.map((sale) => [saleImportKey(sale), sale]));

    let created = 0;
    let updated = 0;

    for (const [index, input] of args.sales.entries()) {
      try {
        const sale = canonicalizeSaleInput(input);
        const now = new Date().toISOString();
        const key = saleImportKey(sale);
        const existing = existingByKey.get(key);

        if (existing) {
          await ctx.db.patch(existing._id, {
            ...sale,
            updatedAt: now,
            updatedByUserId: viewer._id,
          });
          updated += 1;
        } else {
          const id = await ctx.db.insert("crm_deal_sales", {
            ...sale,
            createdAt: now,
            updatedAt: now,
            createdByUserId: viewer._id,
            updatedByUserId: viewer._id,
          });
          existingByKey.set(key, { _id: id } as (typeof existingSales)[number]);
          created += 1;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid sales data.";
        throw new ConvexError(`Row ${index + 2}: ${message}`);
      }
    }

    return { created, updated, total: created + updated };
  },
});

export const createDeal = mutation({
  args: {
    ...dealLeadValidators,
    name: v.string(),
    account: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    stage: v.optional(v.string()),
    status: v.optional(v.string()),
    value: v.optional(v.number()),
    closeDate: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    description: v.optional(v.string()),
    leadSource: v.optional(v.string()),
    lossReason: v.optional(v.string()),
    tag: v.optional(v.string()),
    productId: v.optional(v.string()),
    quantity: v.optional(v.number()),
    sourceLeadId: v.optional(v.id("crm_leads")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const now = new Date().toISOString();
    const classification = normalizeClassification(args.stage, args.status);
    const blocked = await manualProbabilityError(ctx, undefined, classification.probability, undefined);
    if (blocked) throw new ConvexError(blocked);
    const account = normalizeRequiredText(args.account, "Account");
    const value = normalizeNonNegativeNumber(args.value, "Value");
    const quantity = Math.max(
      1,
      Math.round(normalizeNonNegativeNumber(args.quantity, "Quantity") || 1),
    );

    if (args.sourceLeadId) throw new ConvexError("Use the existing lead opportunity rather than creating a duplicate deal.");
    const lead = await saveDealLead(ctx, viewer, { ...args, account, value });
    const id = await ctx.db.insert("crm_deals", {
      name: normalizeRequiredText(args.name, "Deal name"),
      stage: classification.stage,
      status: classification.status,
      value,
      probability: classification.probability,
      closeDate: normalizeOptionalText(args.closeDate),
      lossReason: requireLossReason(args.lossReason, undefined, await loadOptions(ctx, "lossReason")),
      tag: await requireListedTag(ctx, args.tag),
      productId: normalizeOptionalText(args.productId),
      quantity,
      ...sharedDealProjection(lead),
      sourceLeadId: lead._id,
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    await ctx.db.patch(lead._id, { primaryOpportunityId: id });
    await syncAccountMetrics(ctx, account, lead.ownerName, lead.contactName ?? lead.name, viewer);
    return { id };
  },
});

export const importDeals = mutation({
  args: {
    deals: v.array(v.object(dealImportFieldValidators)),
    rowOffset: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    if (args.deals.length === 0) {
      throw new ConvexError("The import does not contain any deals.");
    }
    if (args.deals.length > 200) {
      throw new ConvexError("Import batches are limited to 200 deals.");
    }

    const existingDeals = await ctx.db.query("crm_deals").collect();
    const leadSourceOptions = await loadOptions(ctx, "leadSource");
    const existingByKey = new Map<string, Id<"crm_deals">>(
      existingDeals.map((deal) => [dealImportKey(deal), deal._id]),
    );
    const touchedAccounts = new Map<string, { ownerName: string; contactName: string }>();
    let created = 0;
    let updated = 0;

    for (const [index, input] of args.deals.entries()) {
      try {
        const deal = canonicalizeDealImport(input, viewer.fullName, leadSourceOptions);
        const now = new Date().toISOString();
        const key = dealImportKey(deal);
        const existingId = existingByKey.get(key);

        if (existingId) {
          await ctx.db.patch(existingId, {
            ...deal,
            updatedAt: now,
            updatedByUserId: viewer._id,
          });
          updated += 1;
        } else {
          const id = await ctx.db.insert("crm_deals", {
            ...deal,
            createdAt: now,
            updatedAt: now,
            createdByUserId: viewer._id,
            updatedByUserId: viewer._id,
          });
          existingByKey.set(key, id);
          created += 1;
        }

        touchedAccounts.set(deal.account, {
          ownerName: deal.ownerName,
          contactName: deal.contactName,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid deal data.";
        throw new ConvexError(`Row ${(args.rowOffset ?? 0) + index + 2}: ${message}`);
      }
    }

    for (const [account, details] of touchedAccounts) {
      await syncAccountMetrics(ctx, account, details.ownerName, details.contactName, viewer);
    }

    return { created, updated, total: created + updated };
  },
});

export const updateDeal = mutation({
  args: {
    ...dealLeadValidators,
    dealId: v.id("crm_deals"),
    name: v.string(),
    account: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    stage: v.optional(v.string()),
    status: v.optional(v.string()),
    value: v.optional(v.number()),
    closeDate: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    description: v.optional(v.string()),
    leadSource: v.optional(v.string()),
    lossReason: v.optional(v.string()),
    // Omitted keeps the current tag; "" clears it.
    tag: v.optional(v.string()),
    productId: v.optional(v.string()),
    quantity: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealDetailsEditor(ctx);
    const existing = await ctx.db.get(args.dealId);
    if (!existing) {
      throw new ConvexError("Deal not found.");
    }
    assertDealNotArchived(existing);

    const classification = normalizeClassification(args.stage, args.status);
    const blocked = await manualProbabilityError(ctx, existing._id, classification.probability, existing.probability);
    if (blocked) throw new ConvexError(blocked);
    const account = normalizeRequiredText(args.account, "Account");
    const ownerName = normalizeOptionalText(args.ownerName) || viewer.fullName;
    const contactName = normalizeOptionalText(args.contactName);

    const linkedLead = existing.sourceLeadId ? await ctx.db.get(existing.sourceLeadId) : null;
    const currentShared = linkedLead ? { ...existing, ...sharedDealProjection(linkedLead) } : existing;
    const currentDetails = leadDetailsForDeal(linkedLead);
    const sharedChanged = Object.entries(args.leadDetails ?? {}).some(([key, value]) => value !== currentDetails[key]) ||
      (args.ownerUserId !== undefined && args.ownerUserId !== linkedLead?.ownerUserId) ||
      account !== currentShared.account || contactName !== currentShared.contactName ||
      normalizeOptionalText(args.contactEmail) !== currentShared.contactEmail ||
      ownerName !== currentShared.ownerName ||
      normalizeOptionalText(args.description) !== (currentShared.description ?? "") ||
      normalizeOptionalText(args.leadSource) !== (currentShared.leadSource ?? "");
    let lead: Doc<"crm_leads"> | null = null;
    if (sharedChanged) {
      lead = await saveDealLead(ctx, viewer, { ...args, account, value: args.value }, existing);
    } else if (existing.sourceLeadId) {
      lead = await ctx.db.get(existing.sourceLeadId);
      if (lead && (await resolvePrimaryLeadOpportunity(ctx, lead))?._id === existing._id) await ctx.db.patch(lead._id, { value: normalizeNonNegativeNumber(args.value, "Value"), annualRevenue: normalizeNonNegativeNumber(args.value, "Value") });
    }

    await ctx.db.patch(args.dealId, {
      name: normalizeRequiredText(args.name, "Deal name"),
      account,
      organizationId: args.organizationId ?? existing.organizationId,
      contactName,
      contactEmail: normalizeOptionalText(args.contactEmail),
      stage: classification.stage,
      status: classification.status,
      value: normalizeNonNegativeNumber(args.value, "Value"),
      probability: classification.probability,
      closeDate: normalizeOptionalText(args.closeDate),
      ownerName,
      description: normalizeOptionalText(args.description),
      leadSource: canonicalLeadSource(normalizeOptionalText(args.leadSource), await loadOptions(ctx, "leadSource")),
      lossReason: requireLossReason(args.lossReason, existing.lossReason, await loadOptions(ctx, "lossReason")),
      tag: args.tag === undefined ? existing.tag : await requireListedTag(ctx, args.tag, existing.tag),
      productId: normalizeOptionalText(args.productId),
      quantity: Math.max(1, Math.round(normalizeNonNegativeNumber(args.quantity, "Quantity") || 1)),
      ...(lead ? sharedDealProjection(lead) : {}),
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });

    await syncAccountMetrics(
      ctx,
      existing.account,
      existing.ownerName,
      existing.contactName,
      viewer,
    );
    if (existing.account !== account) {
      await syncAccountMetrics(ctx, account, ownerName, contactName, viewer);
    }

    await syncQuoteOpportunity(ctx, args.dealId, viewer._id);
    const activityTime = new Date().toISOString();
    if (sharedChanged && lead) await recordLeadActivity(ctx, lead._id, activityTime);
    await recordDealActivity(ctx, args.dealId, activityTime);
    return { id: args.dealId };
  },
});

export const updateDealStage = mutation({
  args: {
    dealId: v.id("crm_deals"),
    stage: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const existing = await ctx.db.get(args.dealId);
    if (!existing) {
      throw new ConvexError("Deal not found.");
    }
    assertDealNotArchived(existing);

    const stage = normalizeStage(args.stage);
    const status =
      stage === "Closed Won"
        ? "Closed Won"
        : existing.status === "Closed Won" || existing.status === "Closed Lost"
          ? "On Track"
          : existing.status;
    const probability = normalizeProbability(undefined, stage, status);
    const blocked = await manualProbabilityError(ctx, existing._id, probability, existing.probability);
    if (blocked) throw new ConvexError(blocked);
    await ctx.db.patch(args.dealId, {
      stage,
      status,
      probability,
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });

    await syncAccountMetrics(
      ctx,
      existing.account,
      existing.ownerName,
      existing.contactName,
      viewer,
    );

    await recordDealActivity(ctx, args.dealId, new Date().toISOString());
    return { id: args.dealId };
  },
});

export const bulkUpdateDealClassification = mutation({
  args: {
    dealIds: v.array(v.id("crm_deals")),
    probability: bulkDealProbabilityValidator,
    // When set, only deals currently at this probability change (e.g. 50% → 80% customer approval).
    onlyFromProbability: v.optional(bulkDealProbabilityValidator),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const dealIds = Array.from(new Set(args.dealIds));
    if (dealIds.length === 0) {
      throw new ConvexError("Select at least one deal to update.");
    }
    if (dealIds.length > 100) {
      throw new ConvexError("Deal update batches are limited to 100 deals.");
    }

    if (args.probability === PROFORMA_PROBABILITY) throw new ConvexError(MANUAL_PROFORMA_ERROR);
    if (args.probability === CLOSED_WON_PROBABILITY) throw new ConvexError(MANUAL_CLOSED_WON_ERROR);
    const stage = stageForProbability(args.probability);
    const now = new Date().toISOString();
    const touchedAccounts = new Map<string, { ownerName: string; contactName: string }>();
    let changed = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const dealId of dealIds) {
      const existing = await ctx.db.get(dealId);
      if (!existing) {
        unchanged += 1;
        continue;
      }
      if (
        args.onlyFromProbability !== undefined &&
        (existing.probability !== args.onlyFromProbability || isRecordArchived(existing))
      ) {
        skipped += 1;
        continue;
      }
      assertDealNotArchived(existing);
      const status: DealStatus =
        stage === "Closed Won"
          ? "Closed Won"
          : existing.status === "Closed Won" || existing.status === "Closed Lost"
            ? "On Track"
            : existing.status;
      if (
        normalizeStage(existing.stage) === stage &&
        existing.probability === args.probability &&
        existing.status === status
      ) {
        unchanged += 1;
        continue;
      }

      await ctx.db.patch(dealId, {
        stage,
        status,
        probability: args.probability,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "forecast.probability_changed",
        aggregateType: "forecast",
        aggregateId: dealId,
        detail: `Changed ${existing.account} from ${existing.probability}% to ${args.probability}%.`,
        data: { before: existing.probability, after: args.probability, reason: "deal-bulk-classification" },
        metadata: { source: "deal-bulk-classification" },
      });
      touchedAccounts.set(existing.account, {
        ownerName: existing.ownerName,
        contactName: existing.contactName,
      });
      await recordDealActivity(ctx, dealId, now);
      changed += 1;
    }

    for (const [account, details] of touchedAccounts) {
      await syncAccountMetrics(ctx, account, details.ownerName, details.contactName, viewer);
    }

    return { changed, unchanged, skipped };
  },
});

export const updateDealStatus = mutation({
  args: {
    dealId: v.id("crm_deals"),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const existing = await ctx.db.get(args.dealId);
    if (!existing) {
      throw new ConvexError("Deal not found.");
    }
    assertDealNotArchived(existing);

    const requestedStatus = dealStatuses.includes(args.status as DealStatus)
      ? (args.status as DealStatus)
      : "On Track";
    const stage = stageForStatusChange(existing.stage, requestedStatus);
    const status = normalizeStatus(requestedStatus, stage);
    const probability = normalizeProbability(undefined, stage, status);
    const blocked = await manualProbabilityError(ctx, existing._id, probability, existing.probability);
    if (blocked) throw new ConvexError(blocked);
    await ctx.db.patch(args.dealId, {
      stage,
      status,
      probability,
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });

    await syncAccountMetrics(
      ctx,
      existing.account,
      existing.ownerName,
      existing.contactName,
      viewer,
    );
    await recordDealActivity(ctx, args.dealId, new Date().toISOString());
    // A reopened deal with an approved quote goes straight back to 50%.
    if (status !== "Closed Lost" && status !== "Closed Won") {
      await reclassifyDealOpportunity(ctx, args.dealId, viewer, "deal-reopened");
    }
    return { id: args.dealId };
  },
});

async function removeDealRecord(
  ctx: MutationCtx,
  dealId: Doc<"crm_deals">["_id"],
  actor: { _id: Id<"users">; fullName: string },
) {
  const existing = (await ctx.db.get(dealId)) as Doc<"crm_deals"> | null;
  if (!existing) {
    return null;
  }

  const sourceLeadId = existing.sourceLeadId;
  const [activityEntries, demos, linkedQuotes] = await Promise.all([
    ctx.db
      .query("crm_deal_activity_entries")
      .withIndex("by_deal_createdAt", (index) => index.eq("dealId", dealId))
      .collect(),
    ctx.db
      .query("crm_demos")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", dealId))
      .collect(),
    ctx.db
      .query("crm_quotes")
      .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", dealId))
      .collect(),
  ]);
  for (const activityEntry of activityEntries) await ctx.db.delete(activityEntry._id);
  for (const demo of demos) {
    await ctx.db.patch(demo._id, { sourceDealId: undefined, updatedAt: new Date().toISOString() });
  }
  // Detach quotes so they read as unlinked instead of pointing at a deleted deal.
  for (const quote of linkedQuotes) await ctx.db.patch(quote._id, { sourceDealId: undefined });
  await ctx.db.delete(dealId);

  if (sourceLeadId) {
    const lead = await ctx.db.get(sourceLeadId);
    if (lead) {
      await ctx.db.patch(sourceLeadId, {
        status: "Qualified",
        convertedDealId: undefined,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  await syncAccountMetrics(ctx, existing.account, existing.ownerName, existing.contactName, actor);
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "deal.deleted",
    aggregateType: "deal",
    aggregateId: dealId,
    detail: `Deleted deal ${existing.name} from ${existing.account}.`,
    data: {
      account: existing.account,
      sourceLeadId: sourceLeadId ?? null,
    },
    metadata: { source: "deals" },
  });
  return existing;
}

// Bulk "Update field" for Deals on up to 100 deals. Lead-linked deals change the shared Lead fields
// (owner, lead source) and re-project them, so Deal and Lead stay aligned.
// Lead-linked Deals read these from their Lead (sharedDealProjection), so bulk updates write the Lead.
const dealLeadProjectedKeys = {
  leadSource: "leadSource",
} as const;

async function applyDealFieldUpdate(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  dealIds: readonly Id<"crm_deals">[],
  update: NormalizedDealBulkUpdate,
  now: string,
) {
  const outcomes = new BulkOutcomes();
  let owner: Doc<"users"> | null = null;
  if (update.field === "owner") {
    const ownerId = ctx.db.normalizeId("users", update.value);
    owner = ownerId ? await ctx.db.get(ownerId) : null;
    if (!owner || !isAssignableLeadOwner(owner)) {
      throw new ConvexError("Choose an owner from the list of CRM users.");
    }
  }
  const syncedLeadIds = new Set<string>();

  for (const dealId of dealIds) {
    const deal = await ctx.db.get(dealId);
    if (!deal || isRecordArchived(deal)) {
      outcomes.mark(dealId, "skipped");
      continue;
    }
    const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
    const linkedLead = lead && !isRecordArchived(lead) ? lead : null;
    let previous: string;
    let next: string;

    if (update.field === "owner" && owner) {
        previous = linkedLead ? (linkedLead.leadOwner ?? linkedLead.ownerName) : deal.ownerName;
        next = owner.fullName;
        const leadUnchanged =
          !linkedLead ||
          (linkedLead.ownerUserId === owner._id &&
            linkedLead.ownerName === owner.fullName &&
            linkedLead.leadOwner === owner.fullName);
        if (leadUnchanged && deal.ownerName === owner.fullName) {
          outcomes.mark(deal._id, "unchanged");
          continue;
        }
        if (linkedLead) {
          if (!syncedLeadIds.has(linkedLead._id)) {
            syncedLeadIds.add(linkedLead._id);
            await ctx.db.patch(linkedLead._id, {
              ownerUserId: owner._id,
              ownerName: owner.fullName,
              leadOwner: owner.fullName,
              updatedAt: now,
              updatedByUserId: viewer._id,
            });
            const updatedLead = await ctx.db.get(linkedLead._id);
            if (updatedLead) await syncLeadDealDetails(ctx, updatedLead);
            const opportunity = await resolvePrimaryLeadOpportunity(ctx, linkedLead);
            if (opportunity) {
              await ctx.db.patch(opportunity._id, { ownerName: owner.fullName, updatedAt: now, updatedByUserId: viewer._id });
            }
            await appendAdminAuditEvent(ctx, {
              occurredAt: now,
              actorUserId: viewer._id,
              actorDisplayName: viewer.fullName,
              eventType: "lead.reassigned",
              aggregateType: "lead",
              aggregateId: linkedLead._id,
              detail: `Reassigned lead ${linkedLead.name} from ${previous} to ${owner.fullName} via Deals bulk update.`,
              data: {
                company: linkedLead.company,
                previousOwnerName: previous,
                previousOwnerUserId: linkedLead.ownerUserId ?? null,
                nextOwnerName: owner.fullName,
                nextOwnerUserId: owner._id,
              },
              metadata: { source: "deals-bulk-update" },
            });
          }
        } else {
          await ctx.db.patch(deal._id, { ownerName: owner.fullName, updatedAt: now, updatedByUserId: viewer._id });
        }
    } else if (update.field === "status") {
      previous = deal.status;
      const stage = stageForStatusChange(deal.stage, update.value);
      const status = normalizeStatus(update.value, stage);
      next = status;
      if (deal.status === status && normalizeStage(deal.stage) === stage) {
        outcomes.mark(deal._id, "unchanged");
        continue;
      }
      // Closed won comes only from a paid invoice; those deals are skipped.
      if (await manualProbabilityError(ctx, deal._id, normalizeProbability(undefined, stage, status), deal.probability)) {
        outcomes.mark(deal._id, "skipped");
        continue;
      }
      await ctx.db.patch(deal._id, {
        stage,
        status,
        probability: normalizeProbability(undefined, stage, status),
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
      await syncAccountMetrics(ctx, deal.account, deal.ownerName, deal.contactName, viewer);
      await recordDealActivity(ctx, deal._id, now);
      if (status !== "Closed Lost" && status !== "Closed Won") {
        await reclassifyDealOpportunity(ctx, deal._id, viewer, "deal-reopened");
      }
    } else if (update.field === "closeDate" || update.field === "lossReason") {
      previous = deal[update.field] ?? "";
      next = update.value;
      if (previous === next) {
        outcomes.mark(deal._id, "unchanged");
        continue;
      }
      await ctx.db.patch(deal._id, { [update.field]: next, updatedAt: now, updatedByUserId: viewer._id });
    } else if (update.field === "tag") {
      // Deal-only: the linked Lead keeps its own tag.
      previous = deal.tag ?? "";
      next = update.value;
      if (previous === next) {
        outcomes.mark(deal._id, "unchanged");
        continue;
      }
      await ctx.db.patch(deal._id, { tag: next || undefined, updatedAt: now, updatedByUserId: viewer._id });
    } else {
      const field = update.field as keyof typeof dealLeadProjectedKeys;
      const leadKey = dealLeadProjectedKeys[field];
      previous = linkedLead ? String(linkedLead[leadKey] ?? "") : String(deal[field] ?? "");
      next = update.value;
      if (previous === next && String(deal[field] ?? "") === next) {
        outcomes.mark(deal._id, "unchanged");
        continue;
      }
      if (linkedLead) {
        if (!syncedLeadIds.has(linkedLead._id)) {
          syncedLeadIds.add(linkedLead._id);
          await ctx.db.patch(linkedLead._id, { [leadKey]: next, updatedAt: now, updatedByUserId: viewer._id });
          const updatedLead = await ctx.db.get(linkedLead._id);
          if (updatedLead) await syncLeadDealDetails(ctx, updatedLead);
        }
      } else {
        await ctx.db.patch(deal._id, { [field]: next, updatedAt: now, updatedByUserId: viewer._id });
      }
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: DEAL_BULK_UPDATE_AUDIT_EVENT as AdminAuditEventType,
      aggregateType: "deal",
      aggregateId: deal._id,
      detail: `Bulk-updated ${DEAL_BULK_UPDATE_LABELS[update.field].toLowerCase()} on deal ${deal.name}.`,
      data: {
        field: update.field,
        previousValue: previous,
        nextValue: next,
        viaLinkedLead:
          Boolean(linkedLead) && (DEAL_LEAD_PROJECTED_FIELDS as readonly string[]).includes(update.field),
      },
      metadata: { source: "deals-bulk-update" },
    });
    await recordDealActivity(ctx, deal._id, now);
    outcomes.mark(deal._id, "changed");
  }
  return outcomes;
}

// Bulk update: one or more column/value pairs applied to up to 100 Deals in one transaction.
export const bulkUpdateDealFields = mutation({
  args: {
    dealIds: v.array(v.id("crm_deals")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const viewer = await requireDealEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.dealIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const [tagOptions, sourceOptions, lossReasonOptions] = await Promise.all([
      loadOptions(ctx, "tag"),
      loadOptions(ctx, "leadSource"),
      loadOptions(ctx, "lossReason"),
    ]);
    const updates = requested.updates.map((item) => {
      const normalized = normalizeDealBulkUpdate(item.field, item.value);
      if (!normalized.ok) throw new ConvexError(normalized.error);
      if (normalized.update.field === "lossReason") requireLossReason(normalized.update.value, undefined, lossReasonOptions);
      if (normalized.update.field === "leadSource")
        return { ...normalized.update, value: canonicalLeadSource(normalized.update.value, sourceOptions) };
      if (normalized.update.field === "tag") {
        const tag = normalizeListedOption(normalized.update.value, tagOptions, undefined, "Choose a tag from the list.");
        if (!tag.ok) throw new ConvexError(tag.error);
        return { ...normalized.update, value: tag.value ?? "" };
      }
      return normalized.update;
    });
    const now = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyDealFieldUpdate(ctx, viewer, batch.ids, update, now));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

export const setDealsArchived = mutation({
  args: {
    dealIds: v.array(v.id("crm_deals")),
    archived: v.boolean(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const batch = uniqueArchiveBatch(args.dealIds);
    if (batch.error) throw new ConvexError(batch.error);
    const actor = { id: viewer._id, fullName: viewer.fullName, username: viewer.username };
    const deals: Doc<"crm_deals">[] = [];
    const blocked: Array<{ label: string; owner: string }> = [];
    for (const dealId of batch.ids) {
      const deal = await ctx.db.get(dealId);
      if (!deal) continue;
      const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
      if (!canActorArchiveRecord(viewer.profileKey, isDealOwnedByActor(actor, deal, lead))) {
        blocked.push({
          label: deal.name || deal.account,
          owner: lead?.ownerName || lead?.leadOwner || deal.ownerName,
        });
        continue;
      }
      deals.push(deal);
    }
    if (blocked.length) {
      throw new ConvexError(
        ownershipRefusalMessage({
          noun: { singular: "deal", plural: "deals" },
          archived: args.archived,
          selectedCount: deals.length + blocked.length,
          blocked,
        }),
      );
    }

    const now = new Date().toISOString();
    let affected = 0;
    let unchanged = 0;
    for (const deal of deals) {
      if (isRecordArchived(deal) === args.archived) {
        unchanged += 1;
        continue;
      }
      await ctx.db.patch(deal._id, archivePatch(args.archived, viewer._id, now));
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: args.archived ? "deal.archived" : "deal.restored",
        aggregateType: "deal",
        aggregateId: deal._id,
        detail: `${args.archived ? "Archived" : "Restored"} deal ${deal.name} from ${deal.account}.`,
        metadata: { source: "deals" },
      });
      affected += 1;
    }
    return { affected, unchanged, forbidden: 0 };
  },
});

export const deleteDeal = mutation({
  args: {
    dealId: v.id("crm_deals"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealDeleter(ctx);
    const deleted = await removeDealRecord(ctx, args.dealId, viewer);
    if (!deleted) {
      throw new ConvexError("Deal not found.");
    }

    return { id: args.dealId };
  },
});

export const deleteDeals = mutation({
  args: {
    dealIds: v.array(v.id("crm_deals")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealDeleter(ctx);
    const dealIds = Array.from(new Set(args.dealIds));
    if (dealIds.length === 0) {
      throw new ConvexError("Select at least one deal to delete.");
    }
    if (dealIds.length > 200) {
      throw new ConvexError("Delete batches are limited to 200 deals.");
    }

    let deleted = 0;
    for (const dealId of dealIds) {
      const removed = await removeDealRecord(ctx, dealId, viewer);
      if (removed) {
        deleted += 1;
      }
    }

    return { deleted };
  },
});

export const convertLeadToDeal = mutation({
  args: {
    leadId: v.id("crm_leads"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDealEditor(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new ConvexError("Lead not found.");
    }

    if (lead.convertedDealId) {
      return { id: lead.convertedDealId, alreadyConverted: true };
    }

    const createdAt = new Date().toISOString();
    const primary = await ensurePrimaryLeadOpportunity(ctx, lead, viewer, createdAt);
    await reclassifyLeadOpportunity(
      ctx,
      lead,
      viewer,
      "lead-converted-to-deal",
      { contacted: true },
      createdAt,
    );
    const dealId = primary._id;

    await ctx.db.patch(args.leadId, {
      status: "Converted",
      leadStatus: "Converted",
      convertedDealId: dealId,
      primaryOpportunityId: dealId,
      updatedAt: createdAt,
      updatedByUserId: viewer._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: createdAt,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.converted",
      aggregateType: "lead",
      aggregateId: lead._id,
      detail: `Converted lead ${lead.company} into a deal.`,
      data: {
        dealId,
        organizationId: lead.organizationId ?? null,
        ownerName: lead.ownerName || viewer.fullName,
      },
      metadata: { source: "qualified-leads" },
    });

    await syncAccountMetrics(
      ctx,
      lead.company,
      lead.ownerName || viewer.fullName,
      lead.name,
      viewer,
    );
    return { id: dealId, alreadyConverted: false };
  },
});
