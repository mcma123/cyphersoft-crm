import { internal } from "./_generated/api";
import { contactCountAfterCall, noteMentionsWhatsApp } from "./leadActivity.lib";
import {
  leadHasProductInterest,
  leadProductInterests,
  normalizeProductInterests,
  productInterestFromText,
} from "./leadProductInterest.lib";
import { EMAIL_FOLLOW_UP_VALUES, emailFollowUpStatus, isBookingDemo, leadEmailFollowUpMap } from "./leadEmailFollowUp.lib";
import {
  hasWhatsAppFollowUpFilter,
  leadWhatsAppFollowUpMap,
  WHATSAPP_FOLLOW_UP_VALUES,
} from "./leadWhatsAppFollowUp.lib";
import { normalizeWhatsAppNumber } from "./whatsapp.lib";
import { canEditLeadNote, isSameLeadNote, isSystemLeadNote, MAX_LEAD_NOTE_LENGTH } from "./leadNotes.lib";
import { recordLeadActivity, successfulSendRecorded } from "./crmActivity.lib";
import { syncQuoteOpportunity } from "./quoteOpportunitySync";
import { syncLeadDealDetails } from "./dealLeadProjection.lib";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v, type ObjectType } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { FilterBuilder, NamedTableInfo } from "convex/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import { getDemoTiming, normalizeDemoType, tryGetDemoTiming } from "./demoScheduling";
import {
  normalizeForecastRecipientEmail,
  suppressionReasonLabel,
} from "./forecastEmailSuppression";
import {
  addIdentityKeys,
  emptyDuplicateReasonCounts,
  findDuplicateReason,
  leadDuplicateIdentities,
  normalizeIdentityText as normalizeTextForMatch,
} from "./importDeduplication.lib";
import {
  importedLeadDisplayName,
  importedLeadHasIdentity,
  leadPersonCompanyKey,
  leadScoreForRatingAndStatus,
  safeLeadImportPatch,
} from "./leadImport.lib";
import {
  canAssignLeads,
  isAssignableLeadOwner,
  resolveLeadOwner,
  type LeadOwnershipMode,
} from "./leadOwnership.lib";
import { canActorDeleteLead, canDeleteOwnedLeads, canViewLeads } from "./leadAccess.lib";
import { searchLeads } from "./leadSearch.lib";
import { matchesLeadBlankFilter } from "./leadViewCounts.lib";
import { LEAD_SORT_OPTIONS, leadSortAccessors } from "./leadSort.lib";
import { DEFAULT_LIST_SORT, normalizeListSort, sameListSort, sortRecords } from "./listSort.lib";
import { setLeadRecordsArchived } from "./leadArchive.lib";
import {
  isRecordArchived,
  normalizeArchiveScope,
  uniqueArchiveBatch,
} from "./recordArchive.lib";
import {
  activeOpportunityLeadStatuses,
  ensurePrimaryLeadOpportunity,
  resolvePrimaryLeadOpportunity,
  reclassifyLeadOpportunity,
  setLeadOpportunityProbability,
} from "./leadOpportunity.lib";
import { leadProbabilityMap, PROBABILITY_FILTER_VALUES } from "./leadProbability.lib";
import {
  distinctRegions,
  hasInvalidRepeatedFilters,
  matchesFilterGroups,
  resolveRegion,
  sameRegion,
} from "./region.lib";
import { loadOrganizationRegions } from "./organizationRegions";
import {
  leadNextFollowUpMap,
  leadTaskTagsMap,
  matchesLeadTag,
  matchesNextFollowUp,
  nextFollowUpOptions,
} from "./leadFollowUp.lib";
import { organizationTypes } from "./organizationManagementValidators";
import { forecastProbabilityValidator } from "./forecastShared";
import { normalizeLossReason } from "./lossReasons.lib";
import { canonicalLeadSource, normalizeLeadSource } from "./leadSources.lib";
import {
  requireContactViewer,
  requireDemoEditor,
  requireQualifiedLeadEditor,
  requireQualifiedLeadViewer,
  requireOrganizationEditor,
} from "./organizationManagementAccess";
import {
  buildMergePatch,
  mergeUniqueNotes,
  normalizeMergeIdentity,
  normalizeMergePhone,
  sharedMergeSignals,
} from "./recordMerge.lib";
import { externalDisplayName } from "./ownerMatching.lib";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import { incrementDailyActivity, requirePastOrTodayDate } from "./activityCounters";
import { insertCompletedDemo } from "./demos";
import { isValidLeadContactEmail, normalizeLeadBulkUpdate, type LeadBulkUpdate } from "./leadBulkUpdate.lib";
import { resolveAddedRange } from "./addedPeriod";
import { notifyAssignment } from "./notificationEmails";
import { periodFieldForSort, type AddedRange, type PeriodField } from "./addedPeriod.lib";
import { canonicalOption, normalizeListedOption, normalizeOptionName } from "./dropdownOptions.lib";
import { ensureOption, loadOptions, loadProductInterestOptions } from "./dropdownOptions";
import {
  CONTACT_LEAD_SOURCE,
  contactToLeadInput,
  emptyContactLeadResult,
  matchesOpenLead,
  type ContactLeadSkipReason,
} from "./contactLead.lib";

const leadMergeFields = [
  "name",
  "firstName",
  "lastName",
  "contactName",
  "company",
  "title",
  "email",
  "phone",
  "mobile",
  "source",
  "leadSource",
  "score",
  "status",
  "ownerName",
  "value",
  "industry",
  "annualRevenue",
  "rating",
  "description",
  "organizationType",
  "terms",
  "streetAddress",
  "state",
  "dataSource",
  "leadConversionTime",
  "overallSalesDuration",
  "lossReason",
  "tag",
  "productInterested",
  "organizationId",
] as const;

const leadMergeChoiceValidator = v.object({ field: v.string(), sourceId: v.id("crm_leads") });

const leadStatuses = ["New", "Working", "Qualified", "Disqualified", "Converted"] as const;
const QUALIFIED_LEAD_SCORE_THRESHOLD = 75;
const DEFAULT_TIME_ZONE = "Africa/Johannesburg";
const MAX_ACTIVITY_NOTE_LENGTH = 10_000;

const leadPageSizeValidator = v.union(v.literal(30), v.literal(50), v.literal(100));

const leadFilterColumnValidator = v.union(
  v.literal("leadOwner"),
  v.literal("firstName"),
  v.literal("lastName"),
  v.literal("contactName"),
  v.literal("company"),
  v.literal("title"),
  v.literal("phone"),
  v.literal("mobile"),
  v.literal("email"),
  v.literal("notes"),
  v.literal("leadSource"),
  v.literal("leadStatus"),
  v.literal("industry"),
  v.literal("annualRevenue"),
  v.literal("rating"),
  v.literal("description"),
  v.literal("firstContactDate"),
  v.literal("lastContactDate"),
  v.literal("numberOfTimesContacted"),
  v.literal("organizationType"),
  v.literal("dataSource"),
  v.literal("leadConversionTime"),
  v.literal("overallSalesDuration"),
  v.literal("lossReason"),
  v.literal("tag"),
  v.literal("productInterested"),
  // When the lead came in (receivedAt, else createdAt). Display-only: not offered as a filter.
  v.literal("receivedAt"),
  // Derived columns, matched in memory: the primary opportunity's probability
  // (leadProbability.lib.ts) and the earliest open follow-up task's due date (leadFollowUp.lib.ts).
  v.literal("probability"),
  v.literal("nextFollowUp"),
  // The lead's Region (state), else its linked organization's region (region.lib.ts).
  v.literal("region"),
  // Bulk-emailed 10% leads that have not booked (leadEmailFollowUp.lib.ts).
  v.literal("emailFollowUp"),
  // Bulk-emailed 10% leads with no demo, booking, WhatsApp reply or recent WhatsApp (leadWhatsAppFollowUp.lib.ts).
  v.literal("whatsAppFollowUp"),
);

const leadFilterValidator = v.object({
  column: leadFilterColumnValidator,
  value: v.string(),
  operator: v.optional(v.literal("isBlank")),
});

type LeadFilterColumn =
  | "receivedAt"
  | "leadOwner"
  | "firstName"
  | "lastName"
  | "contactName"
  | "company"
  | "title"
  | "phone"
  | "mobile"
  | "email"
  | "notes"
  | "leadSource"
  | "leadStatus"
  | "industry"
  | "annualRevenue"
  | "rating"
  | "description"
  | "firstContactDate"
  | "lastContactDate"
  | "numberOfTimesContacted"
  | "organizationType"
  | "dataSource"
  | "leadConversionTime"
  | "overallSalesDuration"
  | "lossReason"
  | "tag"
  | "productInterested"
  | "emailFollowUp"
  | "whatsAppFollowUp"
  | "probability"
  | "nextFollowUp"
  | "region";

export const leadFieldValidators = {
  leadOwner: v.optional(v.string()),
  firstName: v.string(),
  lastName: v.string(),
  contactName: v.optional(v.string()),
  company: v.string(),
  title: v.optional(v.string()),
  phone: v.optional(v.string()),
  mobile: v.optional(v.string()),
  email: v.string(),
  leadSource: v.optional(v.string()),
  leadStatus: v.optional(v.string()),
  industry: v.optional(v.string()),
  annualRevenue: v.optional(v.number()),
  rating: v.optional(v.string()),
  description: v.optional(v.string()),
  firstContactDate: v.optional(v.string()),
  lastContactDate: v.optional(v.string()),
  numberOfTimesContacted: v.optional(v.number()),
  organizationType: v.optional(v.string()),
  streetAddress: v.optional(v.string()),
  state: v.optional(v.string()),
  dataSource: v.optional(v.string()),
  leadConversionTime: v.optional(v.number()),
  overallSalesDuration: v.optional(v.number()),
  lossReason: v.optional(v.string()),
  tag: v.optional(v.string()),
  productInterested: v.optional(v.string()),
  // Every product the lead is interested in; when sent it replaces the list (productInterested follows).
  productsInterested: v.optional(v.array(v.string())),
};

type LeadInput = {
  leadOwner?: string;
  firstName: string;
  lastName: string;
  contactName?: string;
  company: string;
  title?: string;
  phone?: string;
  mobile?: string;
  email: string;
  leadSource?: string;
  leadStatus?: string;
  industry?: string;
  annualRevenue?: number;
  rating?: string;
  description?: string;
  firstContactDate?: string;
  lastContactDate?: string;
  numberOfTimesContacted?: number;
  organizationType?: string;
  streetAddress?: string;
  state?: string;
  dataSource?: string;
  leadConversionTime?: number;
  overallSalesDuration?: number;
  lossReason?: string;
  tag?: string;
  productInterested?: string;
  productsInterested?: string[];
};

function canWriteLeads(profileKey: string) {
  return canAssignLeads(profileKey);
}

async function requireLeadViewer(ctx: QueryCtx | MutationCtx) {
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

  if (!canViewLeads(user.profileKey)) {
    throw new ConvexError("You do not have access to Leads.");
  }

  return user;
}

async function requireLeadEditor(ctx: MutationCtx) {
  const user = await requireLeadViewer(ctx);
  if (!canWriteLeads(user.profileKey)) {
    throw new ConvexError("You do not have permission to change leads.");
  }

  return user;
}

async function requireLeadAssigner(ctx: QueryCtx | MutationCtx) {
  const user = await requireLeadViewer(ctx);
  if (!canAssignLeads(user.profileKey)) {
    throw new ConvexError("You do not have permission to assign leads.");
  }

  return user;
}

export async function findAssignableOwnerByName(ctx: MutationCtx, ownerName: string) {
  const normalized = ownerName.trim().toLowerCase();
  if (!normalized) return null;

  const users = await ctx.db
    .query("users")
    .withIndex("by_status", (builder) => builder.eq("status", "active"))
    .collect();
  return (
    users.find(
      (user) =>
        isAssignableLeadOwner(user) &&
        [user.fullName, user.username].some((value) => value.trim().toLowerCase() === normalized),
    ) ?? null
  );
}

/**
 * requireLeadEditor for a server-derived user id, for background work (scheduled actions, AI
 * assistant tools) where the signed-in session is not available. `purpose` words the refusal.
 */
export async function requireLeadEditorByUserId(
  ctx: MutationCtx,
  userId: Id<"users">,
  purpose = "change leads",
) {
  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }
  if (!canViewLeads(user.profileKey) || !canWriteLeads(user.profileKey)) {
    throw new ConvexError(`You do not have permission to ${purpose}.`);
  }
  return user;
}

async function requireLeadDeleter(ctx: QueryCtx | MutationCtx) {
  const user = await requireLeadViewer(ctx);
  if (!canDeleteOwnedLeads(user.profileKey)) {
    throw new ConvexError("You do not have permission to delete leads.");
  }
  return user;
}

function leadAccessActor(actor: Doc<"users">) {
  return {
    id: actor._id,
    fullName: actor.fullName,
    username: actor.username,
    profileKey: actor.profileKey,
  };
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

export async function getWorkspaceTimeZone(ctx: QueryCtx | MutationCtx) {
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

export function formatLeadNoteDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function asRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readLegacyActivityCounter(data: Record<string, unknown>, key: string) {
  const value = data[key];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function mapStoredLeadActivity(entry: Doc<"crm_lead_activity_entries">, demo?: Doc<"crm_demos">) {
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
    note: entry.note,
    createdAt: entry.createdAt,
    sourceAuditEventId: entry.sourceAuditEventId ?? null,
  };
}

function mapLegacyLeadActivity(event: Doc<"audit_events">, leadId: string) {
  const data = asRecord(event.data);
  const metadata = asRecord(event.metadata);
  if (!data || metadata?.source !== "lead-detail" || data.leadId !== leadId) {
    return null;
  }

  const callsMade = readLegacyActivityCounter(data, "callsMade");
  const demosBooked = readLegacyActivityCounter(data, "demosBooked");
  const demosGiven = readLegacyActivityCounter(data, "demosGiven");
  const activityDate = data.activityDate;
  if (
    callsMade === null ||
    demosBooked === null ||
    demosGiven === null ||
    typeof activityDate !== "string"
  ) {
    return null;
  }

  return {
    id: `audit:${event._id}`,
    userId: event.actorUserId ?? null,
    userName: event.actorDisplayName,
    activityDate,
    callsMade,
    demosBooked,
    demosGiven,
    scheduledDemoId: null,
    demoScheduledDate: null,
    demoScheduledTime: null,
    demoStatus: null,
    note: "",
    createdAt: event.occurredAt,
    sourceAuditEventId: event._id,
  };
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

function normalizeOptionalNonNegativeNumber(value: number | undefined, field: string) {
  if (value === undefined) return undefined;
  return normalizeNonNegativeNumber(value, field);
}

function normalizeLeadStatus(value: string | undefined) {
  return leadStatuses.includes(value as (typeof leadStatuses)[number])
    ? (value as (typeof leadStatuses)[number])
    : "New";
}

function splitLeadName(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
  };
}

export async function canonicalizeLeadInput(
  ctx: MutationCtx,
  input: LeadInput,
  actorName: string,
  options: {
    requireContactDetails?: boolean;
    requireCompany?: boolean;
    ownershipMode?: LeadOwnershipMode;
    // Manual saves pick from LOSS_REASONS; `previous` keeps an unchanged legacy reason valid.
    // Imports leave this unset so historic free-text reasons are preserved.
    lossReason?: { previous?: string };
    // Manual saves pick from LEAD_SOURCES (same legacy rule); imports leave this unset.
    leadSource?: { previous?: string };
    // Manual saves pick from the tag option list (same legacy rule); imports keep free text but take
    // a listed option's spelling when one matches.
    tag?: { previous?: string };
    // Manual saves of `productsInterested` pick from the managed list + Active catalogue products;
    // the lead's previous products stay valid so unrelated edits don't fail.
    products?: { previous?: readonly string[] };
  } = {},
) {
  // Option lists are managed in Settings > Dropdown fields.
  if (options.lossReason) {
    const reason = normalizeLossReason(input.lossReason, options.lossReason.previous, await loadOptions(ctx, "lossReason"));
    if (!reason.ok) throw new ConvexError(reason.error);
  }
  const leadSourceOptions = await loadOptions(ctx, "leadSource");
  if (options.leadSource) {
    const source = normalizeLeadSource(input.leadSource, options.leadSource.previous, leadSourceOptions);
    if (!source.ok) throw new ConvexError(source.error);
  }
  let tag: string | undefined;
  if (input.tag !== undefined && normalizeOptionName(input.tag)) {
    const tagOptions = await loadOptions(ctx, "tag");
    if (options.tag) {
      const listed = normalizeListedOption(input.tag, tagOptions, options.tag.previous, "Choose a tag from the list.");
      if (!listed.ok) throw new ConvexError(listed.error);
      tag = listed.value;
    } else {
      tag = canonicalOption(input.tag, tagOptions);
    }
  }
  const firstName = options.requireContactDetails
    ? normalizeRequiredText(input.firstName, "First name")
    : normalizeOptionalText(input.firstName);
  const lastName = options.requireContactDetails
    ? normalizeRequiredText(input.lastName, "Last name")
    : normalizeOptionalText(input.lastName);
  const company =
    options.requireCompany === false
      ? normalizeOptionalText(input.company)
      : normalizeRequiredText(input.company, "Company");
  const email = options.requireContactDetails
    ? normalizeRequiredText(input.email, "Email")
    : normalizeOptionalText(input.email);
  const leadOwner = resolveLeadOwner(
    input.leadOwner,
    actorName,
    options.ownershipMode ?? "requested-or-actor",
  );
  const leadSource = canonicalLeadSource(normalizeOptionalText(input.leadSource), leadSourceOptions) || "Other";
  const leadStatus = normalizeLeadStatus(input.leadStatus);
  const rating = normalizeOptionalText(input.rating) || "Unrated";
  const annualRevenue = normalizeNonNegativeNumber(input.annualRevenue, "Annual revenue");
  const numberOfTimesContacted = normalizeNonNegativeNumber(
    input.numberOfTimesContacted,
    "Number of times contacted",
  );
  const organizationId = await inferOrganizationIdForLead(ctx, { company, email });
  const contactName = [firstName, lastName].filter(Boolean).join(" ");
  const importedContactName = normalizeOptionalText(input.contactName) || contactName;
  const phone = normalizeOptionalText(input.phone);
  const mobile = normalizeOptionalText(input.mobile);

  if (
    options.requireCompany === false &&
    !importedLeadHasIdentity({
      firstName,
      lastName,
      contactName: importedContactName,
      company,
      email,
      phone,
      mobile,
    })
  ) {
    throw new ConvexError(
      "A lead requires at least a contact name, company, email, phone, or mobile number.",
    );
  }

  return {
    name: importedLeadDisplayName({
      firstName,
      lastName,
      contactName: importedContactName,
      company,
      email,
      phone,
      mobile,
    }),
    leadOwner,
    firstName,
    lastName,
    contactName: importedContactName,
    company,
    title: normalizeOptionalText(input.title),
    organizationId,
    email,
    phone,
    mobile,
    source: leadSource,
    leadSource,
    score: leadScoreForRatingAndStatus(rating, leadStatus),
    status: leadStatus,
    leadStatus,
    ownerName: leadOwner,
    value: annualRevenue,
    industry: normalizeOptionalText(input.industry),
    annualRevenue,
    rating,
    description: normalizeOptionalText(input.description),
    firstContactDate: normalizeOptionalText(input.firstContactDate),
    lastContactDate: normalizeOptionalText(input.lastContactDate),
    numberOfTimesContacted,
    organizationType: normalizeOptionalText(input.organizationType),
    streetAddress: normalizeOptionalText(input.streetAddress),
    state: normalizeOptionalText(input.state),
    dataSource: normalizeOptionalText(input.dataSource),
    leadConversionTime: normalizeOptionalNonNegativeNumber(
      input.leadConversionTime,
      "Lead conversion time",
    ),
    overallSalesDuration: normalizeOptionalNonNegativeNumber(
      input.overallSalesDuration,
      "Overall sales duration",
    ),
    lossReason: normalizeOptionalText(input.lossReason),
    // Omitted keeps the stored tag on patches (e.g. Deal edits saving the linked Lead); "" clears it.
    ...(input.tag === undefined ? {} : { tag }),
    ...(await resolveProductInterests(ctx, input, tag ?? input.tag, options.products)),
  };
}

/**
 * Product Interested fields for a save. A `productsInterested` list (lead pop-up) is validated
 * against the managed list + Active catalogue products and stored with `productInterested` as its
 * first entry. Otherwise the single value is kept (listed spelling). Either way an empty choice falls
 * back to the product the description/tag names; "" / [] when none.
 */
async function resolveProductInterests(
  ctx: MutationCtx,
  input: LeadInput,
  tag: string | undefined,
  options: { previous?: readonly string[] } | undefined,
) {
  // The catalogue is only read when a value is validated or there is text to auto-fill from.
  const productFromText = async () =>
    input.description?.trim() || tag?.trim()
      ? productInterestFromText(input.description, tag, await loadProductInterestOptions(ctx))
      : "";
  if (input.productsInterested !== undefined) {
    const result = normalizeProductInterests(
      input.productsInterested,
      await loadProductInterestOptions(ctx),
      options?.previous ?? [],
    );
    if (!result.ok) throw new ConvexError(result.error);
    const list = result.value.length ? result.value : [await productFromText()].filter(Boolean);
    return { productInterested: list[0] ?? "", productsInterested: list };
  }
  const single =
    (input.productInterested && normalizeOptionName(input.productInterested)
      ? canonicalOption(input.productInterested, await loadOptions(ctx, "productInterested"))
      : "") || (await productFromText());
  return { productInterested: single };
}

function scoreBandForLead(score: number) {
  if (score >= 90) {
    return "90+";
  }

  if (score >= 80) {
    return "80-89";
  }

  return "75-79";
}

function isQualifiedLead(input: { score: number; status: (typeof leadStatuses)[number] }) {
  return input.score >= QUALIFIED_LEAD_SCORE_THRESHOLD && input.status !== "Disqualified";
}

function isQualifiedLeadCandidate(input: {
  score: number;
  status: (typeof leadStatuses)[number];
  convertedDealId?: string;
}) {
  return isQualifiedLead(input) && !input.convertedDealId;
}

async function inferOrganizationIdForLead(
  ctx: QueryCtx | MutationCtx,
  input: {
    company: string;
    email?: string;
    organizationId?: string;
  },
) {
  if (input.organizationId) {
    return input.organizationId as never;
  }

  const normalizedCompany = normalizeTextForMatch(input.company);
  if (!normalizedCompany) {
    return undefined;
  }

  const organizations = await ctx.db.query("crm_organizations").collect();
  const exactMatch = organizations.find(
    (organization) => normalizeTextForMatch(organization.name) === normalizedCompany,
  );
  if (exactMatch) {
    return exactMatch._id;
  }

  const domain = input.email?.split("@")[1]?.toLowerCase() ?? "";
  if (domain) {
    const domainMatch = organizations.find((organization) => {
      const website = organization.website.trim().toLowerCase();
      return (
        website &&
        (website.includes(domain) || domain.includes(website.replace(/^https?:\/\//, "")))
      );
    });
    if (domainMatch) {
      return domainMatch._id;
    }
  }

  const fuzzyMatch = organizations.find((organization) => {
    const normalizedOrganization = normalizeTextForMatch(organization.name);
    return (
      normalizedOrganization.includes(normalizedCompany) || normalizedCompany.includes(normalizedOrganization)
    );
  });
  return fuzzyMatch?._id;
}

function organizationTypeFromLead(value: string | undefined) {
  const normalized = value?.trim().toLowerCase() ?? "";
  return organizationTypes.find((type) => type.toLowerCase() === normalized) ?? "Private company";
}

// `checkPermission: false` is for system bookings (public booking links) with no signed-in user.
export async function resolveOrganizationForLeadDemo(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  actor: Doc<"users">,
  nowIso: string,
  checkPermission = true,
) {
  if (lead.organizationId) {
    const linkedOrganization = await ctx.db.get(lead.organizationId);
    if (linkedOrganization) return linkedOrganization;
  }

  const inferredOrganizationId = await inferOrganizationIdForLead(ctx, {
    company: lead.company,
    email: lead.email,
  });
  if (inferredOrganizationId) {
    const inferredOrganization = await ctx.db.get(inferredOrganizationId as Id<"crm_organizations">);
    if (inferredOrganization) {
      await ctx.db.patch(lead._id, {
        organizationId: inferredOrganization._id,
        updatedAt: nowIso,
        updatedByUserId: actor._id,
      });
      return inferredOrganization;
    }
  }

  if (checkPermission) await requireOrganizationEditor(ctx);
  const organizationId = await ctx.db.insert("crm_organizations", {
    name: normalizeRequiredText(lead.company || lead.name, "Lead company"),
    type: organizationTypeFromLead(lead.organizationType),
    status: "Prospect",
    location: "Not provided",
    region: "Not provided",
    website: "",
    phone: lead.mobile?.trim() || lead.phone.trim(),
    email: lead.email.trim(),
    employeeCount: 0,
    currentSolutions: [],
    ownerUserId: actor._id,
    ownerName: actor.fullName,
    notes: `Created automatically when a demo was booked from lead ${lead.company}.`,
    lastContactAt: "",
    nextFollowUpAt: "",
    createdAt: nowIso,
    updatedAt: nowIso,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });
  const organization = await ctx.db.get(organizationId);
  if (!organization) {
    throw new ConvexError("The lead's organization could not be created.");
  }

  await ctx.db.patch(lead._id, {
    organizationId,
    updatedAt: nowIso,
    updatedByUserId: actor._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: nowIso,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "organization.created",
    aggregateType: "organization",
    aggregateId: organizationId,
    detail: `Created organization ${organization.name} from lead demo booking.`,
    data: { leadId: lead._id, status: organization.status },
    metadata: { source: "lead-detail" },
  });

  return organization;
}

async function appendLeadAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: string;
    actorDisplayName: string;
    eventType:
      | "lead.created"
      | "lead.updated"
      | "lead.qualified"
      | "lead.converted"
      | "lead.deleted"
      | "lead.reassigned";
    leadId: string;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId as never,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "lead",
    aggregateId: input.leadId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "qualified-leads" },
  });
}

function mapLead(document: {
  _id: string;
  archivedAt?: string;
  name: string;
  ownerUserId?: string;
  leadOwner?: string;
  firstName?: string;
  lastName?: string;
  contactName?: string;
  company: string;
  title?: string;
  organizationId?: string;
  email: string;
  phone: string;
  mobile?: string;
  source: string;
  leadSource?: string;
  score: number;
  status: (typeof leadStatuses)[number];
  leadStatus?: string;
  ownerName: string;
  value: number;
  industry?: string;
  annualRevenue?: number;
  rating?: string;
  description?: string;
  firstContactDate?: string;
  lastContactDate?: string;
  numberOfTimesContacted?: number;
  organizationType?: string;
  streetAddress?: string;
  state?: string;
  dataSource?: string;
  leadConversionTime?: number;
  overallSalesDuration?: number;
  lossReason?: string;
  tag?: string;
  productInterested?: string;
  productsInterested?: string[];
  notes: Array<{
    date: string;
    text: string;
    authorUserId?: string;
    authorName?: string;
    createdAt?: string;
  }>;
  convertedDealId?: string;
  receivedAt?: string;
  createdAt: string;
  updatedAt: string;
}) {
  const legacyName = splitLeadName(document.name);
  const leadOwner = document.leadOwner ?? document.ownerName;
  const leadSource = document.leadSource ?? document.source;
  const leadStatus = normalizeLeadStatus(document.leadStatus ?? document.status);
  return {
    id: document._id,
    name: document.name,
    ownerUserId: document.ownerUserId ?? null,
    leadOwner,
    firstName: document.firstName ?? legacyName.firstName,
    lastName: document.lastName ?? legacyName.lastName,
    contactName: document.contactName ?? document.name,
    company: document.company,
    title: document.title ?? "",
    organizationId: document.organizationId ?? null,
    email: document.email,
    phone: document.phone,
    mobile: document.mobile ?? "",
    leadSource,
    leadStatus,
    industry: document.industry ?? "",
    annualRevenue: document.annualRevenue ?? document.value,
    rating: document.rating ?? String(document.score),
    description: document.description ?? "",
    firstContactDate: document.firstContactDate ?? "",
    lastContactDate: document.lastContactDate ?? "",
    numberOfTimesContacted: document.numberOfTimesContacted ?? document.notes.length,
    organizationType: document.organizationType ?? "",
    streetAddress: document.streetAddress ?? "",
    state: document.state ?? "",
    dataSource: document.dataSource ?? "Legacy CRM",
    leadConversionTime: document.leadConversionTime ?? null,
    overallSalesDuration: document.overallSalesDuration ?? null,
    lossReason: document.lossReason ?? "",
    tag: document.tag ?? "",
    productInterested: document.productInterested ?? "",
    productsInterested: leadProductInterests(document),
    source: leadSource,
    score: document.score,
    status: leadStatus,
    owner: leadOwner,
    ownerName: leadOwner,
    value: document.annualRevenue ?? document.value,
    notes: document.notes,
    convertedDealId: document.convertedDealId ?? null,
    archivedAt: document.archivedAt ?? null,
    receivedAt: document.receivedAt ?? document.createdAt,
    updatedAt: document.updatedAt,
  };
}

const addedPeriodValidator = v.optional(
  v.union(v.literal("any"), v.literal("today"), v.literal("yesterday"), v.literal("7d"), v.literal("90d")),
);
const archiveScopeValidator = v.optional(v.union(v.literal("active"), v.literal("archived")));
const leadListSortValidator = v.optional(
  v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
);

// Unknown sort keys fall back to the default (updatedAt desc), which keeps the indexed path.
function resolveLeadListSort(value: unknown) {
  const sort = normalizeListSort(value, LEAD_SORT_OPTIONS, DEFAULT_LIST_SORT);
  return { sort, isDefault: sameListSort(sort, DEFAULT_LIST_SORT) };
}

// Sort menu period (Today, Yesterday, Past 7 days) on the date the sort chose; mirrors isRecordInPeriod.
// Last activity also matches the day-only Last Contact Date, which deal activity keeps current.
function leadPeriodClauses(
  q: FilterBuilder<NamedTableInfo<DataModel, "crm_leads">>,
  field: PeriodField,
  range: AddedRange | null,
) {
  if (!range) return [];
  const within = (
    name: PeriodField | "lastContactDate",
    from: string,
    to: string | undefined,
  ) => (to ? q.and(q.gte(q.field(name), from), q.lt(q.field(name), to)) : q.gte(q.field(name), from));
  if (field !== "lastActivityAt" || !range.fromDay) return [within(field, range.from, range.to)];
  return [
    q.or(
      within("lastActivityAt", range.from, range.to),
      // Day keys are YYYY-MM-DD; the range's closing day keeps legacy free-text values out.
      within("lastContactDate", range.fromDay, range.toDay),
    ),
  ];
}

function assertLeadNotArchived(lead: { archivedAt?: string }) {
  if (isRecordArchived(lead)) {
    throw new ConvexError("Restore this lead before editing it.");
  }
}

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireLeadViewer(ctx);
    const leads = (await ctx.db.query("crm_leads").collect())
      .filter((lead) => !isRecordArchived(lead))
      .map(mapLead)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    return {
      leads,
      summary: {
        totalLeads: leads.length,
        qualifiedLeads: leads.filter((lead) =>
          isQualifiedLeadCandidate({
            score: lead.score,
            status: lead.status,
            convertedDealId: lead.convertedDealId ?? undefined,
          }),
        ).length,
      },
    };
  },
});

// Lead columns that live (partly) on other records, so they are matched in memory after loading
// them. Tag matches the lead's own tag or a tag on one of its tasks (follow-up batches).
// Product Interested matches any of the lead's products (productsInterested, else the legacy value).
const DERIVED_LEAD_COLUMNS = new Set<string>([
  "probability", "nextFollowUp", "tag", "region", "emailFollowUp", "whatsAppFollowUp", "productInterested",
]);
type StoredLeadFilterColumn = Exclude<
  LeadFilterColumn,
  "probability" | "nextFollowUp" | "tag" | "region" | "emailFollowUp" | "whatsAppFollowUp" | "productInterested"
>;

/** Probability of each lead's primary opportunity (leads without one are absent). */
export async function loadLeadProbabilities(ctx: QueryCtx | MutationCtx, leads: Doc<"crm_leads">[]) {
  if (!leads.length) return new Map<string, number>();
  return leadProbabilityMap(leads, await ctx.db.query("crm_deals").collect());
}

/** Every task linked to a lead (one indexed read serves follow-up dates and task tags). */
async function loadLeadTasks(ctx: QueryCtx | MutationCtx) {
  return ctx.db
    .query("crm_tasks")
    .withIndex("by_linkedEntity", (index) => index.eq("linkedEntityType", "lead"))
    .collect();
}

/** Earliest open follow-up due date per lead id (leads without one are absent). */
export async function loadLeadNextFollowUps(ctx: QueryCtx | MutationCtx) {
  return leadNextFollowUpMap(await loadLeadTasks(ctx));
}

async function nextFollowUpForLead(ctx: QueryCtx | MutationCtx, leadId: Id<"crm_leads">) {
  const tasks = await ctx.db
    .query("crm_tasks")
    .withIndex("by_linkedEntity", (index) =>
      index.eq("linkedEntityType", "lead").eq("linkedEntityId", String(leadId)),
    )
    .collect();
  return leadNextFollowUpMap(tasks).get(String(leadId));
}

/**
 * "Email follow-up" for many leads: bulk-email sends, live demos and booked links are read whole
 * (small tables), plus each lead's probability (pass `probabilities` when already loaded).
 */
export async function loadLeadEmailFollowUps(
  ctx: QueryCtx | MutationCtx,
  leads: Doc<"crm_leads">[],
  probabilities?: ReadonlyMap<string, number>,
) {
  if (!leads.length) return new Map<string, string>();
  const [messages, demos, bookedLinks, deals] = await Promise.all([
    ctx.db.query("crm_bulk_email_messages").collect(),
    ctx.db.query("crm_demos").collect(),
    ctx.db.query("crm_booking_links").withIndex("by_status_slot", (index) => index.eq("status", "booked")).collect(),
    ctx.db.query("crm_deals").collect(),
  ]);
  return leadEmailFollowUpMap(leads, {
    messages,
    demos,
    bookedLinks,
    deals,
    probabilities: probabilities ?? leadProbabilityMap(leads, deals),
  });
}

/** "Email follow-up" for one lead from indexed reads (page rows and single lookups). */
async function emailFollowUpForLead(ctx: QueryCtx | MutationCtx, lead: Doc<"crm_leads">, probability: number | null) {
  if (probability !== 10) return "";
  const messages = await ctx.db
    .query("crm_bulk_email_messages")
    .withIndex("by_target", (index) => index.eq("targetType", "lead").eq("targetId", String(lead._id)))
    .collect();
  const bulkEmailsSent = messages.filter((message) => message.status === "sent").length;
  if (!bulkEmailsSent) return "";
  const [leadDemos, links, deals] = await Promise.all([
    ctx.db.query("crm_demos").withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id)).collect(),
    ctx.db.query("crm_booking_links").withIndex("by_lead", (index) => index.eq("leadId", lead._id)).collect(),
    ctx.db.query("crm_deals").withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id)).collect(),
  ]);
  const dealDemos = (
    await Promise.all(
      deals.map((deal) =>
        ctx.db.query("crm_demos").withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id)).collect(),
      ),
    )
  ).flat();
  const booked =
    links.some((link) => link.status === "booked") ||
    [...leadDemos, ...dealDemos].some((demo) => isBookingDemo(demo.status));
  return emailFollowUpStatus({ bulkEmailsSent, probability, booked });
}

/** A lead's WhatsApp numbers (mobile, then phone), normalised like WhatsApp sends. */
function leadWhatsAppPhones(lead: Pick<Doc<"crm_leads">, "mobile" | "phone">) {
  return [
    ...new Set([lead.mobile, lead.phone].map((value) => normalizeWhatsAppNumber(value)).filter(Boolean) as string[]),
  ];
}

/**
 * "WhatsApp follow-up" for many leads (leadWhatsAppFollowUp.lib.ts): bulk-email sends, demos, booked
 * links, deals, WhatsApp messages and response threads are read whole, plus each lead's probability.
 */
export async function loadLeadWhatsAppFollowUps(
  ctx: QueryCtx | MutationCtx,
  leads: Doc<"crm_leads">[],
  probabilities?: ReadonlyMap<string, number>,
) {
  if (!leads.length) return new Map<string, string>();
  const [bulkEmails, demos, bookedLinks, deals, whatsApps, threads] = await Promise.all([
    ctx.db.query("crm_bulk_email_messages").collect(),
    ctx.db.query("crm_demos").collect(),
    ctx.db.query("crm_booking_links").withIndex("by_status_slot", (index) => index.eq("status", "booked")).collect(),
    ctx.db.query("crm_deals").collect(),
    ctx.db.query("crm_whatsapp_messages").collect(),
    ctx.db.query("crm_whatsapp_threads").collect(),
  ]);
  return leadWhatsAppFollowUpMap(
    leads.map((lead) => ({ _id: String(lead._id), phones: leadWhatsAppPhones(lead) })),
    {
      bulkEmails,
      demos,
      bookedLinks,
      deals,
      whatsApps,
      threads,
      probabilities: probabilities ?? leadProbabilityMap(leads, deals),
    },
    Date.now(),
  );
}

/** "WhatsApp follow-up" for one lead from indexed reads (page rows and single lookups). */
async function whatsAppFollowUpForLead(ctx: QueryCtx | MutationCtx, lead: Doc<"crm_leads">, probability: number | null) {
  if (probability !== 10) return "";
  const leadId = String(lead._id);
  const bulkEmails = await ctx.db
    .query("crm_bulk_email_messages")
    .withIndex("by_target", (index) => index.eq("targetType", "lead").eq("targetId", leadId))
    .collect();
  if (!bulkEmails.some((message) => message.status === "sent")) return "";
  const phones = leadWhatsAppPhones(lead);
  const [leadDemos, links, deals, leadWhatsApps, phoneWhatsApps, threads] = await Promise.all([
    ctx.db.query("crm_demos").withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id)).collect(),
    ctx.db.query("crm_booking_links").withIndex("by_lead", (index) => index.eq("leadId", lead._id)).collect(),
    ctx.db.query("crm_deals").withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", lead._id)).collect(),
    ctx.db
      .query("crm_whatsapp_messages")
      .withIndex("by_target", (index) => index.eq("targetType", "lead").eq("targetId", leadId))
      .collect(),
    Promise.all(
      phones.map((phone) =>
        ctx.db.query("crm_whatsapp_messages").withIndex("by_phone", (index) => index.eq("phone", phone)).collect(),
      ),
    ),
    Promise.all(
      phones.map((phone) =>
        ctx.db.query("crm_whatsapp_threads").withIndex("by_phone", (index) => index.eq("phone", phone)).collect(),
      ),
    ),
  ]);
  const [dealDemos, dealWhatsApps] = await Promise.all([
    Promise.all(
      deals.map((deal) =>
        ctx.db.query("crm_demos").withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id)).collect(),
      ),
    ),
    Promise.all(
      deals.map((deal) =>
        ctx.db
          .query("crm_whatsapp_messages")
          .withIndex("by_target", (index) => index.eq("targetType", "deal").eq("targetId", String(deal._id)))
          .collect(),
      ),
    ),
  ]);
  const whatsApps = [
    ...new Map(
      [...leadWhatsApps, ...phoneWhatsApps.flat(), ...dealWhatsApps.flat()].map((message) => [String(message._id), message]),
    ).values(),
  ];
  return (
    leadWhatsAppFollowUpMap(
      [{ _id: leadId, phones }],
      {
        bulkEmails,
        demos: [...leadDemos, ...dealDemos.flat()],
        bookedLinks: links.filter((link) => link.status === "booked"),
        deals,
        whatsApps,
        threads: threads.flat(),
        probabilities: new Map([[leadId, probability]]),
      },
      Date.now(),
    ).get(leadId) ?? ""
  );
}

type DerivedLeadFields = {
  probability: number | null;
  nextFollowUp: string | null;
  region: string;
  emailFollowUp: string;
  whatsAppFollowUp: string;
};

function withDerived<T extends object>(lead: T, fields: DerivedLeadFields) {
  return { ...lead, ...fields };
}

/** Derived fields for one lead from per-lead reads (the indexed page path and single lookups). */
async function readDerivedFields(ctx: QueryCtx | MutationCtx, lead: Doc<"crm_leads">): Promise<DerivedLeadFields> {
  const [opportunity, nextFollowUp, organization] = await Promise.all([
    resolvePrimaryLeadOpportunity(ctx, lead),
    nextFollowUpForLead(ctx, lead._id),
    !lead.state?.trim() && lead.organizationId ? ctx.db.get(lead.organizationId) : Promise.resolve(null),
  ]);
  const probability = opportunity?.probability ?? null;
  return {
    probability,
    nextFollowUp: nextFollowUp ?? null,
    region: resolveRegion(lead.state, organization?.region),
    emailFollowUp: await emailFollowUpForLead(ctx, lead, probability),
    whatsAppFollowUp: await whatsAppFollowUpForLead(ctx, lead, probability),
  };
}

/**
 * Derived fields for many leads at once (loads deals/tasks only when `need` asks for them):
 * `fieldsFor` gives the row values, `matches` applies derived-column filters.
 */
async function loadDerivedFields(
  ctx: QueryCtx | MutationCtx,
  leads: Doc<"crm_leads">[],
  need: { probability: boolean; nextFollowUp: boolean; tag: boolean; emailFollowUp: boolean; whatsAppFollowUp: boolean },
) {
  const [probabilities, leadTasks, organizationRegions] = await Promise.all([
    need.probability || need.emailFollowUp || need.whatsAppFollowUp
      ? loadLeadProbabilities(ctx, leads)
      : Promise.resolve(new Map<string, number>()),
    need.nextFollowUp || need.tag ? loadLeadTasks(ctx) : Promise.resolve([]),
    // Only leads without their own Region need their organization's.
    loadOrganizationRegions(ctx, leads.filter((lead) => !lead.state?.trim()).map((lead) => lead.organizationId)),
  ]);
  const followUps = need.nextFollowUp ? leadNextFollowUpMap(leadTasks) : new Map<string, string>();
  const taskTags = need.tag ? leadTaskTagsMap(leadTasks) : new Map<string, string[]>();
  const emailFollowUps = need.emailFollowUp
    ? await loadLeadEmailFollowUps(ctx, leads, probabilities)
    : new Map<string, string>();
  const whatsAppFollowUps = need.whatsAppFollowUp
    ? await loadLeadWhatsAppFollowUps(ctx, leads, probabilities)
    : new Map<string, string>();
  const fieldsFor = (lead: Doc<"crm_leads">): DerivedLeadFields => ({
    probability: probabilities.get(String(lead._id)) ?? null,
    nextFollowUp: followUps.get(String(lead._id)) ?? null,
    region: resolveRegion(lead.state, lead.organizationId ? organizationRegions.get(String(lead.organizationId)) : undefined),
    emailFollowUp: emailFollowUps.get(String(lead._id)) ?? "",
    whatsAppFollowUp: whatsAppFollowUps.get(String(lead._id)) ?? "",
  });
  const matches = (lead: Doc<"crm_leads">, filters: ReadonlyArray<{ column: string; value: string; operator?: "isBlank" }>) => {
    const fields = fieldsFor(lead);
    // A repeated Region matches when any of its values does; every other column must match.
    return matchesFilterGroups(filters, (filter) => {
      const value = filter.value.trim();
      if (filter.operator === "isBlank") {
        return matchesLeadBlankFilter({
          ...lead, ...fields, organizationRegion: fields.region,
          followUpTags: taskTags.get(String(lead._id)),
        }, filter.column);
      }
      if (filter.column === "probability") return fields.probability === Number(value);
      if (filter.column === "nextFollowUp") return matchesNextFollowUp(fields.nextFollowUp, value);
      if (filter.column === "tag") return matchesLeadTag(lead.tag, taskTags.get(String(lead._id)), value);
      if (filter.column === "region") return sameRegion(fields.region, value);
      if (filter.column === "emailFollowUp") return fields.emailFollowUp === value;
      if (filter.column === "whatsAppFollowUp") return fields.whatsAppFollowUp === value;
      if (filter.column === "productInterested") return leadHasProductInterest(lead, value);
      return true;
    });
  };
  return { fieldsFor, matches };
}

export const listLeadsPage = query({
  args: {
    cursor: v.union(v.string(), v.null()),
    filters: v.array(leadFilterValidator),
    search: v.optional(v.string()),
    pageSize: v.optional(leadPageSizeValidator),
    archiveScope: archiveScopeValidator,
    sort: leadListSortValidator,
    addedPeriod: addedPeriodValidator,
  },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const { sort, isDefault: isDefaultSort } = resolveLeadListSort(args.sort);
    const pageSize = args.pageSize ?? 100;
    if (args.filters.length > 25) {
      throw new ConvexError("No more than 25 lead filters may be active.");
    }

    // Only Region may repeat (any of its values matches).
    if (hasInvalidRepeatedFilters(args.filters) || args.filters.some((filter) =>
      filter.operator === "isBlank" ? filter.value !== "" : !filter.value.trim() || filter.column === "notes"
    )) {
      throw new ConvexError("Lead filters must use unique columns and non-empty values.");
    }
    const addedRange = await resolveAddedRange(ctx, args.addedPeriod);

    const filteredQuery = ctx.db
      .query("crm_leads")
      .withIndex("by_updatedAt")
      .order("desc")
      .filter((q) =>
        q.and(
          normalizeArchiveScope(args.archiveScope) === "archived"
            ? q.neq(q.field("archivedAt"), undefined)
            : q.eq(q.field("archivedAt"), undefined),
          ...leadPeriodClauses(q, periodFieldForSort(sort.key), addedRange),
          ...args.filters.filter((filter) => !filter.operator && !DERIVED_LEAD_COLUMNS.has(filter.column)).map((filter) => {
            const value = filter.value.trim();
            switch (filter.column) {
              case "leadOwner":
                return q.or(q.eq(q.field("leadOwner"), value), q.eq(q.field("ownerName"), value));
              case "leadSource":
                return q.or(q.eq(q.field("leadSource"), value), q.eq(q.field("source"), value));
              case "leadStatus":
                return q.or(q.eq(q.field("leadStatus"), value), q.eq(q.field("status"), value));
              case "annualRevenue": {
                const numericValue = Number(value);
                return q.or(
                  q.eq(q.field("annualRevenue"), numericValue),
                  q.eq(q.field("value"), numericValue),
                );
              }
              case "numberOfTimesContacted":
              case "leadConversionTime":
              case "overallSalesDuration":
                return q.eq(q.field(filter.column), Number(value));
              case "rating": {
                const numericValue = Number(value);
                return Number.isFinite(numericValue)
                  ? q.or(q.eq(q.field("rating"), value), q.eq(q.field("score"), numericValue))
                  : q.eq(q.field("rating"), value);
              }
              default:
                // Derived columns never get here; they are matched after loading their records.
                return q.eq(q.field(filter.column as StoredLeadFilterColumn), value);
            }
          }),
        ),
      );

    const search = args.search?.trim() ?? "";
    const derivedFilters = args.filters.filter((filter) => filter.operator === "isBlank" || DERIVED_LEAD_COLUMNS.has(filter.column));
    if (search || !isDefaultSort || derivedFilters.length) {
      // Search, non-default sorts, and derived-column filters (probability, next follow-up live on
      // other records) read the filtered set and page with numeric offset cursors.
      const documents = await filteredQuery.collect();
      const derived = await loadDerivedFields(ctx, documents, {
        probability: true,
        nextFollowUp: true,
        tag: derivedFilters.some((filter) => filter.column === "tag"),
        emailFollowUp: true,
        whatsAppFollowUp: true,
      });
      const inDerived = documents.filter((lead) => derived.matches(lead, derivedFilters));
      const ordered = isDefaultSort
        ? inDerived
        : sortRecords(inDerived, sort, LEAD_SORT_OPTIONS, leadSortAccessors);
      const matches = searchLeads(
        ordered.map((lead) => withDerived(mapLead(lead), derived.fieldsFor(lead))),
        search,
      );
      const offset = args.cursor ? Number.parseInt(args.cursor, 10) : 0;
      const safeOffset = Number.isFinite(offset) && offset >= 0 ? offset : 0;
      const leads = matches.slice(safeOffset, safeOffset + pageSize);
      const nextOffset = safeOffset + leads.length;
      return {
        leads,
        continueCursor: String(nextOffset),
        isDone: nextOffset >= matches.length,
      };
    }

    const page = await filteredQuery.paginate({ cursor: args.cursor, numItems: pageSize });
    const leads = await Promise.all(
      page.page.map(async (lead) =>
        withDerived(mapLead(lead), await readDerivedFields(ctx, lead)),
      ),
    );

    return {
      leads,
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const getLeadById = query({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const lead = await ctx.db.get(args.leadId);
    return lead
      ? withDerived(mapLead(lead), await readDerivedFields(ctx, lead))
      : null;
  },
});

export const listLeadIds = query({
  args: {
    filters: v.array(leadFilterValidator),
    search: v.optional(v.string()),
    archiveScope: archiveScopeValidator,
    sort: leadListSortValidator,
    addedPeriod: addedPeriodValidator,
  },
  handler: async (ctx, args) => {
    await requireLeadAssigner(ctx);
    const { sort, isDefault: isDefaultSort } = resolveLeadListSort(args.sort);
    if (args.filters.length > 25) {
      throw new ConvexError("No more than 25 lead filters may be active.");
    }

    // Only Region may repeat (any of its values matches).
    if (hasInvalidRepeatedFilters(args.filters) || args.filters.some((filter) =>
      filter.operator === "isBlank" ? filter.value !== "" : !filter.value.trim() || filter.column === "notes"
    )) {
      throw new ConvexError("Lead filters must use unique columns and non-empty values.");
    }
    const addedRange = await resolveAddedRange(ctx, args.addedPeriod);

    const leads = await ctx.db
      .query("crm_leads")
      .withIndex("by_updatedAt")
      .order("desc")
      .filter((q) =>
        q.and(
          normalizeArchiveScope(args.archiveScope) === "archived"
            ? q.neq(q.field("archivedAt"), undefined)
            : q.eq(q.field("archivedAt"), undefined),
          ...leadPeriodClauses(q, periodFieldForSort(sort.key), addedRange),
          ...args.filters.filter((filter) => !filter.operator && !DERIVED_LEAD_COLUMNS.has(filter.column)).map((filter) => {
            const value = filter.value.trim();
            switch (filter.column) {
              case "leadOwner":
                return q.or(q.eq(q.field("leadOwner"), value), q.eq(q.field("ownerName"), value));
              case "leadSource":
                return q.or(q.eq(q.field("leadSource"), value), q.eq(q.field("source"), value));
              case "leadStatus":
                return q.or(q.eq(q.field("leadStatus"), value), q.eq(q.field("status"), value));
              case "annualRevenue": {
                const numericValue = Number(value);
                return q.or(
                  q.eq(q.field("annualRevenue"), numericValue),
                  q.eq(q.field("value"), numericValue),
                );
              }
              case "numberOfTimesContacted":
              case "leadConversionTime":
              case "overallSalesDuration":
                return q.eq(q.field(filter.column), Number(value));
              case "rating": {
                const numericValue = Number(value);
                return Number.isFinite(numericValue)
                  ? q.or(q.eq(q.field("rating"), value), q.eq(q.field("score"), numericValue))
                  : q.eq(q.field("rating"), value);
              }
              default:
                // Derived columns never get here; they are matched after loading their records.
                return q.eq(q.field(filter.column as StoredLeadFilterColumn), value);
            }
          }),
        ),
      )
      .collect();

    const derivedFilters = args.filters.filter((filter) => filter.operator === "isBlank" || DERIVED_LEAD_COLUMNS.has(filter.column));
    const derived = derivedFilters.length
      ? await loadDerivedFields(ctx, leads, {
          probability: derivedFilters.some((filter) => filter.column === "probability"),
          nextFollowUp: derivedFilters.some((filter) => filter.column === "nextFollowUp"),
          tag: derivedFilters.some((filter) => filter.column === "tag"),
          emailFollowUp: derivedFilters.some((filter) => filter.column === "emailFollowUp"),
          whatsAppFollowUp: hasWhatsAppFollowUpFilter(derivedFilters),
        })
      : null;
    const inDerived = derived ? leads.filter((lead) => derived.matches(lead, derivedFilters)) : leads;
    const ordered = isDefaultSort
      ? inDerived
      : sortRecords(inDerived, sort, LEAD_SORT_OPTIONS, leadSortAccessors);
    const matches = searchLeads(ordered.map(mapLead), args.search ?? "");

    return {
      leadIds: matches.map((lead) => lead.id),
      total: matches.length,
    };
  },
});

export const listAssignableLeadOwners = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireLeadAssigner(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("by_status", (builder) => builder.eq("status", "active"))
      .collect();

    return users
      .filter(isAssignableLeadOwner)
      .sort((left, right) => {
        if (left._id === viewer._id) return -1;
        if (right._id === viewer._id) return 1;
        return left.fullName.localeCompare(right.fullName);
      })
      .map((user) => ({
        id: user._id,
        fullName: user.fullName,
        username: user.username,
        initials: user.initials,
        isCurrentUser: user._id === viewer._id,
      }));
  },
});

export const listLeadFilterOptions = query({
  args: { column: leadFilterColumnValidator },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    if (args.column === "notes") return [];
    // The full ladder, so a stage can be chosen before any lead has reached it.
    if (args.column === "probability") return [...PROBABILITY_FILTER_VALUES];
    if (args.column === "emailFollowUp") return [...EMAIL_FOLLOW_UP_VALUES];
    if (args.column === "whatsAppFollowUp") return [...WHATSAPP_FOLLOW_UP_VALUES];
    // "No follow-up" plus every due date of an open lead follow-up.
    if (args.column === "nextFollowUp") return nextFollowUpOptions((await loadLeadNextFollowUps(ctx)).values());
    // Tag lists the leads' own tags plus tags on their tasks (follow-up batches).
    if (args.column === "tag") {
      const leadTags = (await ctx.db.query("crm_leads").collect())
        .filter((lead) => !isRecordArchived(lead))
        .map((lead) => lead.tag?.trim() ?? "");
      const taskTags = Array.from(leadTaskTagsMap(await loadLeadTasks(ctx)).values()).flat();
      return Array.from(new Set([...leadTags, ...taskTags].filter(Boolean))).sort((left, right) =>
        left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }),
      );
    }
    // Every product a lead can be interested in (the managed list + Active catalogue products), plus
    // any other product found on active leads, so Emails > Send can target a product before any lead has it.
    if (args.column === "productInterested") {
      const byKey = new Map<string, string>();
      for (const product of await loadProductInterestOptions(ctx)) {
        const key = product.replace(/\s+/g, " ").trim().toLowerCase();
        if (key && !byKey.has(key)) byKey.set(key, product);
      }
      for (const lead of await ctx.db.query("crm_leads").collect()) {
        if (isRecordArchived(lead)) continue;
        for (const product of leadProductInterests(lead)) {
          const key = product.toLowerCase();
          if (!byKey.has(key)) byKey.set(key, product);
        }
      }
      return Array.from(byKey.values()).sort((left, right) =>
        left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }),
      );
    }
    if (args.column === "region") {
      const active = (await ctx.db.query("crm_leads").collect()).filter((lead) => !isRecordArchived(lead));
      const organizationRegions = await loadOrganizationRegions(
        ctx,
        active.filter((lead) => !lead.state?.trim()).map((lead) => lead.organizationId),
      );
      return distinctRegions(
        active.map((lead) =>
          resolveRegion(lead.state, lead.organizationId ? organizationRegions.get(String(lead.organizationId)) : undefined),
        ),
      );
    }
    const leads = (await ctx.db.query("crm_leads").collect())
      .filter((lead) => !isRecordArchived(lead))
      .map(mapLead);
    const values = new Set<string>();

    // Lead Owner also lists every active user who can own leads, so an owner with no leads right
    // now (e.g. Bucket after its leads were reassigned) can still be filtered on and saved in a view.
    if (args.column === "leadOwner") {
      const users = await ctx.db
        .query("users")
        .withIndex("by_status", (builder) => builder.eq("status", "active"))
        .collect();
      for (const user of users) {
        if (isAssignableLeadOwner(user) && user.fullName.trim()) values.add(user.fullName.trim());
      }
    }

    for (const lead of leads) {
      const rawValue = lead[args.column as StoredLeadFilterColumn];
      const value = rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
      if (value) values.add(value);
    }

    return Array.from(values).sort((left, right) =>
      left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }),
    );
  },
});

export const getLeadActivityHistory = query({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new ConvexError("Lead not found.");
    }

    const [storedEntries, loggedEvents, updatedEvents, mergeEvents, leadDemos, timeZone] =
      await Promise.all([
        ctx.db
          .query("crm_lead_activity_entries")
          .withIndex("by_lead_createdAt", (index) => index.eq("leadId", args.leadId))
          .collect(),
        ctx.db
          .query("audit_events")
          .withIndex("by_eventType", (index) => index.eq("eventType", "activity.logged"))
          .collect(),
        ctx.db
          .query("audit_events")
          .withIndex("by_eventType", (index) => index.eq("eventType", "activity.updated"))
          .collect(),
        ctx.db
          .query("audit_events")
          .withIndex("by_eventType", (index) => index.eq("eventType", "lead.merged"))
          .collect(),
        ctx.db
          .query("crm_demos")
          .withIndex("by_sourceLeadId", (index) => index.eq("sourceLeadId", args.leadId))
          .collect(),
        getWorkspaceTimeZone(ctx),
      ]);

    const demoMap = new Map(leadDemos.map((demo) => [demo._id, demo]));
    const stored = storedEntries.map((entry) =>
      mapStoredLeadActivity(
        entry,
        entry.scheduledDemoId ? demoMap.get(entry.scheduledDemoId) : undefined,
      ),
    );
    const storedAuditIds = new Set(
      stored.flatMap((entry) =>
        entry.sourceAuditEventId ? [String(entry.sourceAuditEventId)] : [],
      ),
    );
    const historicalLeadIds = new Set([String(args.leadId)]);
    let foundMergedSource = true;
    while (foundMergedSource) {
      foundMergedSource = false;
      for (const event of mergeEvents) {
        if (!historicalLeadIds.has(event.aggregateId)) continue;
        const data = asRecord(event.data);
        const mergedIds = Array.isArray(data?.mergedIds) ? data.mergedIds : [];
        for (const mergedId of mergedIds)
          if (typeof mergedId === "string" && !historicalLeadIds.has(mergedId)) {
            historicalLeadIds.add(mergedId);
            foundMergedSource = true;
          }
      }
    }
    const legacy = [...loggedEvents, ...updatedEvents]
      .map((event) => {
        for (const leadId of historicalLeadIds) {
          const mapped = mapLegacyLeadActivity(event, leadId);
          if (mapped) return mapped;
        }
        return null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .filter((entry) => !storedAuditIds.has(String(entry.sourceAuditEventId)));
    const allEntries = [...stored, ...legacy].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
    const totals = allEntries.reduce(
      (current, entry) => ({
        callsMade: current.callsMade + entry.callsMade,
        demosBooked: current.demosBooked + entry.demosBooked,
        demosGiven: current.demosGiven + entry.demosGiven,
      }),
      { callsMade: 0, demosBooked: 0, demosGiven: 0 },
    );
    // Demos completed come from the lead's completed demos (logged counts remain for history).
    totals.demosGiven += leadDemos.filter((demo) => demo.status === "Completed").length;
    const nowIso = new Date().toISOString();
    const nextDemo = leadDemos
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
      timeZone,
      entries: allEntries.slice(0, 100),
      totalEntries: allEntries.length,
      hasMore: allEntries.length > 100,
    };
  },
});

// A second click on Create lead (or a client retry) arrives while the first save is still in
// flight. Mutations run serially, so the repeat sees the first insert; return that lead instead
// of storing a copy. Only the same user's identical lead from the last few minutes counts.
const REPEAT_LEAD_SUBMIT_WINDOW_MS = 10 * 60 * 1000;

async function findRepeatLeadSubmission(
  ctx: MutationCtx,
  lead: { company: string; firstName?: string; lastName?: string; email: string },
  actorUserId: Id<"users">,
  now: string,
) {
  const since = new Date(Date.parse(now) - REPEAT_LEAD_SUBMIT_WINDOW_MS).toISOString();
  const sameCompany = await ctx.db
    .query("crm_leads")
    .withIndex("by_company", (q) => q.eq("company", lead.company))
    .collect();
  const email = normalizeForecastRecipientEmail(lead.email);
  return sameCompany.find(
    (existing) =>
      existing.createdByUserId === actorUserId &&
      (existing.createdAt ?? "") >= since &&
      !isRecordArchived(existing) &&
      normalizeForecastRecipientEmail(existing.email) === email &&
      normalizeTextForMatch(existing.firstName ?? "") === normalizeTextForMatch(lead.firstName ?? "") &&
      normalizeTextForMatch(existing.lastName ?? "") === normalizeTextForMatch(lead.lastName ?? ""),
  );
}

export const createLeadArgs = { ...leadFieldValidators, ownerUserId: v.optional(v.id("users")) };
export type CreateLeadInput = ObjectType<typeof createLeadArgs>;

export const createLead = mutation({
  args: createLeadArgs,
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    return createLeadAsActor(ctx, viewer, args);
  },
});

/**
 * Create a lead as an already-authorized actor (the Create Lead form and the AI assistant share this,
 * so both get the same validation, owner rules, repeat-submission guard and audit).
 */
export async function createLeadAsActor(ctx: MutationCtx, viewer: Doc<"users">, args: CreateLeadInput) {
  const now = new Date().toISOString();
  const lead = await canonicalizeLeadInput(ctx, args, viewer.fullName, {
    requireContactDetails: true,
    lossReason: {},
    leadSource: {},
    tag: {},
  });
  const owner = args.ownerUserId
    ? await ctx.db.get(args.ownerUserId)
    : await findAssignableOwnerByName(ctx, lead.leadOwner);
  if (args.ownerUserId && (!owner || !isAssignableLeadOwner(owner))) {
    throw new ConvexError("Select an active user who can work with leads as the Lead Owner.");
  }
  const repeat = await findRepeatLeadSubmission(ctx, lead, viewer._id, now);
  if (repeat) return { id: repeat._id };
  const id = await ctx.db.insert("crm_leads", {
    ...lead,
    // Last Contact Date is filled automatically by later updates, never typed in.
    lastContactDate: undefined,
    leadOwner: owner?.fullName ?? lead.leadOwner,
    ownerName: owner?.fullName ?? lead.ownerName,
    ownerUserId: owner?._id,
    notes: [],
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });
  const createdLead = await ctx.db.get(id);
  if (createdLead && activeOpportunityLeadStatuses.has(createdLead.status)) {
    await ensurePrimaryLeadOpportunity(ctx, createdLead, viewer, now);
  }

  if (isQualifiedLead({ score: lead.score, status: lead.status })) {
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.qualified",
      leadId: id,
      detail: `Lead ${lead.company} entered the qualified lead pool.`,
      data: {
        company: lead.company,
        organizationId: lead.organizationId ?? null,
        score: lead.score,
      },
    });
  }

  return { id };
}

export const listOrganizationLeadMatches = query({
  args: {
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
  },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.organizationId !== args.organizationId) {
      throw new ConvexError("The selected contact does not belong to this organization.");
    }
    const email = normalizeForecastRecipientEmail(contact?.email ?? "");
    const name = normalizeTextForMatch(contact?.fullName ?? "");
    const leads = await ctx.db.query("crm_leads").collect();
    return leads
      .filter((lead) => lead.organizationId === args.organizationId && !isRecordArchived(lead))
      .filter((lead) => lead.leadStatus !== "Converted" && lead.leadStatus !== "Disqualified")
      .filter((lead) => {
        if (!contact) return true;
        return (
          (email && normalizeForecastRecipientEmail(lead.email) === email) ||
          (name && normalizeTextForMatch(lead.contactName || lead.name) === name)
        );
      })
      .map((lead) => ({
        id: lead._id,
        name: lead.name,
        status: lead.leadStatus,
        ownerName: lead.ownerName,
      }));
  },
});

export const createLeadFromOrganization = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    ...leadFieldValidators,
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    const organization = await ctx.db.get(args.organizationId);
    if (!organization) throw new ConvexError("Organization not found.");
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.organizationId !== organization._id) {
      throw new ConvexError("The selected contact does not belong to this organization.");
    }
    const { organizationId, contactId: _contactId, ...input } = args;
    const lead = await canonicalizeLeadInput(
      ctx,
      { ...input, company: organization.name, leadOwner: viewer.fullName },
      viewer.fullName,
      { requireContactDetails: true, ownershipMode: "actor", lossReason: {}, leadSource: {}, tag: {} },
    );
    const now = new Date().toISOString();
    const repeat = await findRepeatLeadSubmission(ctx, lead, viewer._id, now);
    if (repeat) return { id: repeat._id };
    const id = await ctx.db.insert("crm_leads", {
      ...lead,
      lastContactDate: undefined,
      organizationId,
      ownerUserId: viewer._id,
      ownerName: viewer.fullName,
      leadOwner: viewer.fullName,
      notes: [],
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });
    const createdLead = await ctx.db.get(id);
    if (createdLead && activeOpportunityLeadStatuses.has(createdLead.status)) {
      await ensurePrimaryLeadOpportunity(ctx, createdLead, viewer, now);
    }
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.created",
      leadId: id,
      detail: `Lead created from organization ${organization.name}.`,
      data: { organizationId, contactId: contact?._id ?? null },
    });
    return { id };
  },
});

type ContactLeadOutcome =
  | { status: "created"; leadId: Id<"crm_leads"> }
  | { status: "existing"; leadId: Id<"crm_leads"> }
  | { status: "skipped"; reason: ContactLeadSkipReason | "not-found" };

/** An open lead already made from (or matching) this contact: same organization, else same company. */
async function findExistingContactLead(
  ctx: MutationCtx,
  contact: Doc<"crm_contacts">,
  company: string,
) {
  const linked = await ctx.db
    .query("crm_leads")
    .withIndex("by_sourceContactId", (q) => q.eq("sourceContactId", contact._id))
    .collect();
  const linkedOpen = linked.find((lead) => matchesOpenLead({ email: lead.email, fullName: lead.contactName || lead.name }, lead));
  if (linkedOpen) return linkedOpen;
  const candidates = contact.organizationId
    ? await ctx.db
        .query("crm_leads")
        .withIndex("by_organizationId", (q) => q.eq("organizationId", contact.organizationId))
        .collect()
    : await ctx.db
        .query("crm_leads")
        .withIndex("by_company", (q) => q.eq("company", company))
        .collect();
  return candidates.find((lead) => matchesOpenLead(contact, lead)) ?? null;
}

async function convertContactToLeadRecord(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  contactId: Id<"crm_contacts">,
  now: string,
): Promise<ContactLeadOutcome> {
  const contact = await ctx.db.get(contactId);
  if (!contact) return { status: "skipped", reason: "not-found" };
  const organization = contact.organizationId ? await ctx.db.get(contact.organizationId) : null;
  const mapped = contactToLeadInput(contact, {
    organizationName: organization?.name,
    organizationRegion: organization?.region,
  });
  if (!mapped.ok) return { status: "skipped", reason: mapped.reason };

  const existing = await findExistingContactLead(ctx, contact, mapped.input.company);
  if (existing) return { status: "existing", leadId: existing._id };

  // Owner: the contact's owner when they can work with leads, else the person converting.
  const contactOwner = contact.ownerUserId
    ? await ctx.db.get(contact.ownerUserId)
    : await findAssignableOwnerByName(ctx, contact.ownerName);
  const owner = contactOwner && isAssignableLeadOwner(contactOwner) ? contactOwner : viewer;

  // "Existing Contact" is a locked option; make sure the managed list holds it before validating.
  await ensureOption(ctx, "leadSource", CONTACT_LEAD_SOURCE, viewer._id);
  const lead = await canonicalizeLeadInput(
    ctx,
    { ...mapped.input, leadOwner: owner.fullName },
    viewer.fullName,
    { requireContactDetails: true, lossReason: {}, leadSource: {}, tag: {} },
  );
  const id = await ctx.db.insert("crm_leads", {
    ...lead,
    lastContactDate: undefined,
    organizationId: contact.organizationId ?? lead.organizationId,
    sourceContactId: contact._id,
    ownerUserId: owner._id,
    ownerName: owner.fullName,
    leadOwner: owner.fullName,
    notes: [],
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });
  const createdLead = await ctx.db.get(id);
  if (createdLead && activeOpportunityLeadStatuses.has(createdLead.status)) {
    await ensurePrimaryLeadOpportunity(ctx, createdLead, viewer, now);
  }
  await appendLeadAudit(ctx, {
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "lead.created",
    leadId: id,
    detail: `Lead created from contact ${contact.fullName}.`,
    data: { contactId: contact._id, organizationId: contact.organizationId ?? null, source: "contact-convert" },
  });
  return { status: "created", leadId: id };
}

export const convertContactToLead = mutation({
  args: { contactId: v.id("crm_contacts") },
  handler: async (ctx, args) => {
    await requireContactViewer(ctx);
    const viewer = await requireLeadEditor(ctx);
    const outcome = await convertContactToLeadRecord(ctx, viewer, args.contactId, new Date().toISOString());
    if (outcome.status === "skipped" && outcome.reason === "not-found") {
      throw new ConvexError("Contact not found.");
    }
    return outcome;
  },
});

export const convertContactsToLeads = mutation({
  args: { contactIds: v.array(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    await requireContactViewer(ctx);
    const viewer = await requireLeadEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.contactIds);
    if (batch.error) throw new ConvexError(batch.error);
    const now = new Date().toISOString();
    const result = emptyContactLeadResult();
    for (const contactId of batch.ids) {
      const outcome = await convertContactToLeadRecord(ctx, viewer, contactId, now);
      if (outcome.status === "created") result.created += 1;
      else if (outcome.status === "existing") result.existing += 1;
      else if (outcome.reason === "no-email") result.skippedNoEmail += 1;
      else if (outcome.reason === "archived") result.skippedArchived += 1;
      else result.failed += 1;
    }
    return result;
  },
});

export const importLeads = mutation({
  args: {
    leads: v.array(v.object(leadFieldValidators)),
    mergeMode: v.optional(v.union(v.literal("create_only"), v.literal("fill_missing"))),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    if (args.leads.length > 200) {
      throw new ConvexError("Import batches are limited to 200 leads.");
    }

    const existingLeads = await ctx.db.query("crm_leads").collect();
    const knownIdentityKeys = new Set<string>();
    const leadsByPersonCompany = new Map<string, Doc<"crm_leads">>();
    for (const existingLead of existingLeads) {
      addIdentityKeys(knownIdentityKeys, leadDuplicateIdentities(existingLead));
      const personCompanyKey = leadPersonCompanyKey(existingLead);
      if (personCompanyKey && !leadsByPersonCompany.has(personCompanyKey)) {
        leadsByPersonCompany.set(personCompanyKey, existingLead);
      }
    }
    let created = 0;
    let updated = 0;
    let duplicates = 0;
    const duplicateReasons = emptyDuplicateReasonCounts();
    const mergeMode = args.mergeMode ?? "create_only";

    for (const [index, input] of args.leads.entries()) {
      try {
        const lead = await canonicalizeLeadInput(ctx, input, viewer.fullName, {
          requireCompany: false,
          ownershipMode: "actor",
        });
        const now = new Date().toISOString();
        const identities = leadDuplicateIdentities(lead);
        const personCompanyKey = leadPersonCompanyKey(lead);
        const existingLead =
          mergeMode === "fill_missing" && personCompanyKey
            ? leadsByPersonCompany.get(personCompanyKey)
            : undefined;
        if (existingLead) {
          const patch = safeLeadImportPatch(existingLead, lead);
          if (Object.keys(patch).length > 0) {
            await ctx.db.patch(existingLead._id, {
              ...patch,
              updatedAt: now,
              updatedByUserId: viewer._id,
            });
            leadsByPersonCompany.set(personCompanyKey, {
              ...existingLead,
              ...patch,
              updatedAt: now,
              updatedByUserId: viewer._id,
            });
            updated += 1;
          } else {
            duplicates += 1;
            duplicateReasons.name += 1;
          }
          const refreshedLead = await ctx.db.get(existingLead._id);
          if (refreshedLead && activeOpportunityLeadStatuses.has(refreshedLead.status)) {
            await ensurePrimaryLeadOpportunity(ctx, refreshedLead, viewer, now);
          }
          continue;
        }

        const duplicateReason =
          mergeMode === "fill_missing" && personCompanyKey
            ? null
            : findDuplicateReason(knownIdentityKeys, identities);
        if (duplicateReason) {
          duplicates += 1;
          duplicateReasons[duplicateReason] += 1;
          continue;
        }

        const id = await ctx.db.insert("crm_leads", {
          ...lead,
          ownerUserId: viewer._id,
          notes: [],
          createdAt: now,
          updatedAt: now,
          createdByUserId: viewer._id,
          updatedByUserId: viewer._id,
        });
        const createdLead = await ctx.db.get(id);
        if (createdLead && activeOpportunityLeadStatuses.has(createdLead.status)) {
          await ensurePrimaryLeadOpportunity(ctx, createdLead, viewer, now);
        }
        addIdentityKeys(knownIdentityKeys, identities);
        if (personCompanyKey) {
          const insertedLead = await ctx.db.get(id);
          if (insertedLead) leadsByPersonCompany.set(personCompanyKey, insertedLead);
        }
        created += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid lead data.";
        throw new ConvexError(`Row ${index + 2}: ${message}`);
      }
    }

    return {
      created,
      updated,
      duplicates,
      total: created + updated + duplicates,
      duplicateReasons,
    };
  },
});

export const getMergePreview = query({
  args: { recordIds: v.array(v.id("crm_leads")) },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three leads to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected leads no longer exists.");
    const records = documents.map((document) => ({
      id: String(document!._id),
      ...document!,
      label: document!.name || document!.company,
      personCompanyIdentity:
        normalizeMergeIdentity(document!.contactName || document!.name) &&
        normalizeMergeIdentity(document!.company)
          ? `${normalizeMergeIdentity(document!.contactName || document!.name)}|${normalizeMergeIdentity(document!.company)}`
          : "",
    }));
    const signals = sharedMergeSignals(records, [
      { field: "email", label: "Email" },
      { field: "phone", label: "Phone", normalize: normalizeMergePhone },
      { field: "mobile", label: "Mobile", normalize: normalizeMergePhone },
      { field: "personCompanyIdentity", label: "Person and company" },
    ]);
    const idSet = new Set(ids.map(String));
    const [activities, demos, deals, tasks] = await Promise.all([
      ctx.db.query("crm_lead_activity_entries").collect(),
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_tasks").collect(),
    ]);
    return {
      records,
      signals,
      likelyDuplicate: signals.length > 0,
      relatedCounts: {
        activities: activities.filter((row) => idSet.has(String(row.leadId))).length,
        demos: demos.filter((row) => row.sourceLeadId && idSet.has(String(row.sourceLeadId)))
          .length,
        opportunities: deals.filter(
          (row) => row.sourceLeadId && idSet.has(String(row.sourceLeadId)),
        ).length,
        tasks: tasks.filter(
          (row) => row.linkedEntityType === "lead" && idSet.has(row.linkedEntityId),
        ).length,
      },
    };
  },
});

export const mergeLeads = mutation({
  args: {
    recordIds: v.array(v.id("crm_leads")),
    masterId: v.id("crm_leads"),
    fieldChoices: v.array(leadMergeChoiceValidator),
    confirmWeakMatch: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireLeadEditor(ctx);
    await requireLeadDeleter(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three leads to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected leads no longer exists.");
    for (const document of documents) assertLeadNotArchived(document!);
    const master = documents.find((document) => document?._id === args.masterId)!;
    const duplicates = documents.filter(
      (document) => document && document._id !== args.masterId,
    ) as Doc<"crm_leads">[];
    if (duplicates.some((lead) => !canActorDeleteLead(leadAccessActor(actor), lead))) {
      throw new ConvexError("You can merge only duplicate leads that you are allowed to delete.");
    }
    const records = documents.map((document) => ({
      id: String(document!._id),
      ...document!,
      personCompanyIdentity:
        normalizeMergeIdentity(document!.contactName || document!.name) &&
        normalizeMergeIdentity(document!.company)
          ? `${normalizeMergeIdentity(document!.contactName || document!.name)}|${normalizeMergeIdentity(document!.company)}`
          : "",
    }));
    const signals = sharedMergeSignals(records, [
      { field: "email", label: "Email" },
      { field: "phone", label: "Phone", normalize: normalizeMergePhone },
      { field: "mobile", label: "Mobile", normalize: normalizeMergePhone },
      { field: "personCompanyIdentity", label: "Person and company" },
    ]);
    if (!signals.length && !args.confirmWeakMatch)
      throw new ConvexError(
        "Confirm that these leads should be merged despite having no strong duplicate match.",
      );
    let patch: Record<string, unknown>;
    try {
      patch = buildMergePatch(
        records,
        String(args.masterId),
        args.fieldChoices.map((choice) => ({
          field: choice.field,
          sourceId: String(choice.sourceId),
        })),
        leadMergeFields,
      );
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Invalid merge selection.");
    }
    const ownerChoice = args.fieldChoices.find((choice) => choice.field === "ownerName");
    const ownerSource = documents.find(
      (document) => document?._id === (ownerChoice?.sourceId ?? args.masterId),
    );
    patch.ownerUserId = ownerSource?.ownerUserId;
    patch.leadOwner = ownerSource?.leadOwner ?? ownerSource?.ownerName ?? patch.ownerName;
    patch.leadStatus = patch.status;
    patch.notes = mergeUniqueNotes(documents.map((document) => document!.notes));
    patch.numberOfTimesContacted = documents.reduce(
      (sum, document) => sum + (document!.numberOfTimesContacted ?? 0),
      0,
    );
    const firstDates = documents
      .map((document) => document!.firstContactDate)
      .filter(Boolean) as string[];
    const lastDates = documents
      .map((document) => document!.lastContactDate)
      .filter(Boolean) as string[];
    patch.firstContactDate = firstDates.sort()[0] ?? undefined;
    patch.lastContactDate = lastDates.sort().at(-1) ?? undefined;
    const duplicateIds = duplicates.map((duplicate) => duplicate._id);
    const duplicateIdSet = new Set(duplicateIds.map(String));
    const selectedIdSet = new Set(ids.map(String));
    const now = new Date().toISOString();
    const moved = { activities: 0, demos: 0, deals: 0, tasks: 0 };
    const activities = await ctx.db.query("crm_lead_activity_entries").collect();
    for (const activity of activities)
      if (duplicateIdSet.has(String(activity.leadId))) {
        await ctx.db.patch(activity._id, { leadId: args.masterId });
        moved.activities += 1;
      }
    const demos = await ctx.db.query("crm_demos").collect();
    for (const demo of demos)
      if (demo.sourceLeadId && duplicateIdSet.has(String(demo.sourceLeadId))) {
        await ctx.db.patch(demo._id, {
          sourceLeadId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.demos += 1;
      }
    const deals = await ctx.db.query("crm_deals").collect();
    const selectedDeals = deals.filter(
      (deal) => deal.sourceLeadId && selectedIdSet.has(String(deal.sourceLeadId)),
    );
    for (const deal of selectedDeals)
      if (deal.sourceLeadId !== args.masterId) {
        await ctx.db.patch(deal._id, {
          sourceLeadId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.deals += 1;
      }
    const tasks = await ctx.db.query("crm_tasks").collect();
    for (const task of tasks)
      if (task.linkedEntityType === "lead" && duplicateIdSet.has(task.linkedEntityId)) {
        await ctx.db.patch(task._id, {
          linkedEntityId: String(args.masterId),
          linkedEntityLabel: String(patch.name || patch.company),
          contactName: String(patch.contactName || patch.name),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.tasks += 1;
      }
    const validDealIds = new Set(selectedDeals.map((deal) => String(deal._id)));
    const preferredPrimaryId =
      master.primaryOpportunityId && validDealIds.has(String(master.primaryOpportunityId))
        ? master.primaryOpportunityId
        : selectedDeals
            .slice()
            .sort(
              (left, right) =>
                right.probability - left.probability ||
                right.updatedAt.localeCompare(left.updatedAt),
            )[0]?._id;
    const preferredConvertedId =
      master.convertedDealId && validDealIds.has(String(master.convertedDealId))
        ? master.convertedDealId
        : documents
            .map((document) => document!.convertedDealId)
            .find((id) => id && validDealIds.has(String(id)));
    patch.primaryOpportunityId = preferredPrimaryId;
    patch.convertedDealId = preferredConvertedId;
    await ctx.db.patch(args.masterId, {
      ...patch,
      updatedAt: now,
      updatedByUserId: actor._id,
    } as Partial<Omit<Doc<"crm_leads">, "_id" | "_creationTime">>);
    for (const id of duplicateIds) await ctx.db.delete(id);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead.merged",
      aggregateType: "lead",
      aggregateId: String(args.masterId),
      detail: `Merged ${ids.length} lead records into ${String(patch.name || patch.company)}.`,
      data: {
        mergedIds: duplicateIds.map(String),
        selectedFields: args.fieldChoices.map((choice) => choice.field),
        moved,
      },
      metadata: { source: "leads" },
    });
    await recordLeadActivity(ctx, args.masterId, now);
    return { masterId: args.masterId, mergedIds: duplicateIds, movedCounts: moved };
  },
});

export const deleteLeads = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadDeleter(ctx);
    const leadIds = Array.from(new Set(args.leadIds));
    if (leadIds.length === 0) {
      throw new ConvexError("Select at least one lead to delete.");
    }
    if (leadIds.length > 200) {
      throw new ConvexError("Delete batches are limited to 200 leads.");
    }

    const leads = await Promise.all(leadIds.map((leadId) => ctx.db.get(leadId)));
    const actorAccess = leadAccessActor(viewer);
    if (leads.some((lead) => lead && !canActorDeleteLead(actorAccess, lead))) {
      throw new ConvexError(
        "You can delete only leads assigned to you. Remove leads owned by other users and try again.",
      );
    }

    let deleted = 0;
    for (const [index, leadId] of leadIds.entries()) {
      const lead = leads[index];
      if (!lead) continue;
      const activityEntries = await ctx.db
        .query("crm_lead_activity_entries")
        .withIndex("by_lead_createdAt", (index) => index.eq("leadId", leadId))
        .collect();
      for (const activityEntry of activityEntries) {
        await ctx.db.delete(activityEntry._id);
      }
      await appendLeadAudit(ctx, {
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "lead.deleted",
        leadId,
        detail: `Deleted lead ${lead.name} from ${lead.company}.`,
        data: {
          company: lead.company,
          email: lead.email,
          convertedDealId: lead.convertedDealId ?? null,
        },
      });
      await ctx.db.delete(leadId);
      deleted += 1;
    }

    return { deleted };
  },
});

export const setLeadsArchived = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    archived: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const actor = await ctx.db.get(userId);
    if (!actor) throw new ConvexError("Authenticated user not found.");
    const batch = uniqueArchiveBatch(args.leadIds);
    if (batch.error) throw new ConvexError(batch.error);
    return setLeadRecordsArchived(ctx, actor, batch.ids, args.archived, {
      strict: true,
      source: "leads",
    });
  },
});

/**
 * The lead pop-up's Archive button: records why the lead was lost (Reason for Loss, required, from the
 * managed list), marks it Disqualified and archives it, all in one transaction. Archive permission and
 * ownership rules are the bulk Archive's (`setLeadRecordsArchived`); Restore brings it back as is.
 */
export const archiveLeadAsLost = mutation({
  args: {
    leadId: v.id("crm_leads"),
    lossReason: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const actor = await ctx.db.get(userId);
    if (!actor) throw new ConvexError("Authenticated user not found.");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError("Lead not found.");
    if (isRecordArchived(lead)) throw new ConvexError("This lead is already archived.");

    const lossReason = args.lossReason.trim();
    if (!lossReason) throw new ConvexError("Choose a reason for archiving this lead.");
    const reason = normalizeLossReason(lossReason, lead.lossReason, await loadOptions(ctx, "lossReason"));
    if (!reason.ok) throw new ConvexError(reason.error);

    await setLeadRecordsArchived(ctx, actor, [lead._id], true, { strict: true, source: "lead-lost" });
    await ctx.db.patch(lead._id, {
      status: "Disqualified",
      leadStatus: "Disqualified",
      lossReason: reason.value,
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });
    return { lossReason: reason.value };
  },
});

export const reassignLeads = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    ownerUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadAssigner(ctx);
    const leadIds = Array.from(new Set(args.leadIds));
    if (leadIds.length === 0) {
      throw new ConvexError("Select at least one lead to reassign.");
    }
    if (leadIds.length > 100) {
      throw new ConvexError("Reassignment batches are limited to 100 leads.");
    }

    const owner = await ctx.db.get(args.ownerUserId);
    if (!owner || !isAssignableLeadOwner(owner)) {
      throw new ConvexError("The selected lead owner is not active or cannot work with leads.");
    }

    const now = new Date().toISOString();
    let reassigned = 0;
    let unchanged = 0;
    const changed: Doc<"crm_leads">[] = [];
    for (const leadId of leadIds) {
      const lead = await ctx.db.get(leadId);
      if (!lead) continue;
      if (await reassignLeadOwner(ctx, viewer, lead, owner, now)) {
        reassigned += 1;
        changed.push(lead);
      } else unchanged += 1;
    }
    await notifyAssignment(ctx, { owner, actor: viewer, kind: "lead", records: changed.map(leadNotificationRecord) });

    return { reassigned, unchanged };
  },
});

// Moves one lead to a new owner, keeping owner fields, linked Deals, and the primary opportunity in sync.
export async function reassignLeadOwner(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  lead: Doc<"crm_leads">,
  owner: Doc<"users">,
  now: string,
) {
  if (
    lead.ownerUserId === owner._id &&
    lead.ownerName === owner.fullName &&
    lead.leadOwner === owner.fullName
  ) {
    return false;
  }

  const previousOwnerName = lead.leadOwner ?? lead.ownerName;
  await ctx.db.patch(lead._id, {
    ownerUserId: owner._id,
    ownerName: owner.fullName,
    leadOwner: owner.fullName,
    updatedAt: now,
    updatedByUserId: viewer._id,
  });
  const reassignedLead = await ctx.db.get(lead._id);
  if (reassignedLead) await syncLeadDealDetails(ctx, reassignedLead);
  const opportunity = await resolvePrimaryLeadOpportunity(ctx, lead);
  if (opportunity) {
    await ctx.db.patch(opportunity._id, {
      ownerName: owner.fullName,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
  }
  await appendLeadAudit(ctx, {
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "lead.reassigned",
    leadId: lead._id,
    detail: `Reassigned lead ${lead.name} from ${previousOwnerName} to ${owner.fullName}.`,
    data: {
      company: lead.company,
      previousOwnerName,
      previousOwnerUserId: lead.ownerUserId ?? null,
      nextOwnerName: owner.fullName,
      nextOwnerUserId: owner._id,
    },
  });
  await recordLeadActivity(ctx, lead._id, now);
  return true;
}

export const updateLeadArgs = {
  leadId: v.id("crm_leads"),
  ownerUserId: v.optional(v.id("users")),
  ...leadFieldValidators,
};
export type UpdateLeadInput = ObjectType<typeof updateLeadArgs>;

export const updateLead = mutation({
  args: updateLeadArgs,
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    return updateLeadAsActor(ctx, viewer, args);
  },
});

/** Save a full Lead edit as an already-authorized actor (the Lead pop-up and the AI assistant). */
export async function updateLeadAsActor(ctx: MutationCtx, viewer: Doc<"users">, args: UpdateLeadInput) {
  const existing = await ctx.db.get(args.leadId);
  if (!existing) {
    throw new ConvexError("Lead not found.");
  }
  assertLeadNotArchived(existing);

  // Description is read-only "Lead source details" (lead forms and imports fill it); notes go to
  // Lead notes, so an edit never changes it.
  const { leadId, ownerUserId, description: _description, ...rest } = args;
  // The pop-up no longer edits No. of Times Contacted (calls and emails count it), so an omitted
  // value keeps the stored one.
  const input = {
    ...rest,
    description: existing.description,
    numberOfTimesContacted: rest.numberOfTimesContacted ?? existing.numberOfTimesContacted,
    productInterested: rest.productInterested ?? existing.productInterested,
    // Omitted keeps the stored list (e.g. Deal edits saving the linked Lead).
    productsInterested: rest.productsInterested ?? existing.productsInterested,
  };
  const normalizedLead = await canonicalizeLeadInput(ctx, input, viewer.fullName, {
    requireCompany: false,
    lossReason: { previous: existing.lossReason },
    leadSource: { previous: existing.leadSource ?? existing.source },
    tag: { previous: existing.tag },
    products: { previous: leadProductInterests(existing) },
  });
  const resolvedOwner = ownerUserId
    ? await ctx.db.get(ownerUserId)
    : await findAssignableOwnerByName(ctx, normalizedLead.leadOwner);
  const ownerChanged =
    (ownerUserId !== undefined && ownerUserId !== existing.ownerUserId) ||
    normalizedLead.leadOwner !== (existing.leadOwner ?? existing.ownerName);
  if (ownerChanged && !resolvedOwner) {
    throw new ConvexError("Select an active user who can work with leads as the Lead Owner.");
  }
  if (resolvedOwner && !isAssignableLeadOwner(resolvedOwner)) {
    throw new ConvexError("The selected Lead Owner is not active or cannot work with leads.");
  }
  const nextOwnerName = resolvedOwner?.fullName ?? normalizedLead.leadOwner;
  const nextLead = {
    ...normalizedLead,
    // Read-only: recordLeadActivity below refreshes it.
    lastContactDate: existing.lastContactDate,
    leadOwner: nextOwnerName,
    ownerName: nextOwnerName,
  };

  const previousQualified = isQualifiedLeadCandidate(existing);
  const now = new Date().toISOString();
  const changedFields = (Object.keys(nextLead) as Array<keyof typeof nextLead>).filter((field) => {
    const next = nextLead[field];
    const previous = existing[field as keyof typeof existing];
    // Lists (productsInterested) compare by content.
    return Array.isArray(next) ? JSON.stringify(next) !== JSON.stringify(previous ?? []) : next !== previous;
  });
  const nextOwnerUserId = resolvedOwner?._id ?? existing.ownerUserId;

  await ctx.db.patch(leadId, {
    ...nextLead,
    organizationId: nextLead.organizationId ?? existing.organizationId,
    ownerUserId: nextOwnerUserId,
    updatedAt: now,
    updatedByUserId: viewer._id,
  });

  const updatedLead = await ctx.db.get(leadId);
  if (!updatedLead) {
    throw new ConvexError("Lead not found after update.");
  }

  if (activeOpportunityLeadStatuses.has(updatedLead.status)) {
    await ensurePrimaryLeadOpportunity(ctx, updatedLead, viewer, now);
  }
  const linkedDeals = await ctx.db.query("crm_deals").withIndex("by_sourceLeadId", q => q.eq("sourceLeadId", updatedLead._id)).collect();
  for (const deal of linkedDeals) if (deal.sourceQuoteId) await syncQuoteOpportunity(ctx, deal._id, viewer._id);
  await syncLeadDealDetails(ctx, updatedLead);
  const opportunity = await resolvePrimaryLeadOpportunity(ctx, updatedLead);
  if (opportunity && ownerChanged) {
    await ctx.db.patch(opportunity._id, {
      ownerName: nextLead.leadOwner,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
  }

  await recordLeadActivity(ctx, leadId, now);
  await appendLeadAudit(ctx, {
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "lead.updated",
    leadId,
    detail: `Updated lead ${updatedLead.name} from ${updatedLead.company}.`,
    data: { changedFields },
  });

  if (ownerChanged) {
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.reassigned",
      leadId,
      detail: `Reassigned lead ${updatedLead.name} from ${existing.leadOwner ?? existing.ownerName} to ${nextLead.leadOwner}.`,
      data: {
        company: updatedLead.company,
        previousOwnerName: existing.leadOwner ?? existing.ownerName,
        previousOwnerUserId: existing.ownerUserId ?? null,
        nextOwnerName: nextLead.leadOwner,
        nextOwnerUserId: nextOwnerUserId ?? null,
      },
    });
  }

  const nextQualified = isQualifiedLeadCandidate(updatedLead);
  if (!previousQualified && nextQualified) {
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.qualified",
      leadId,
      detail: `Lead ${updatedLead.company} entered the qualified lead pool.`,
      data: {
        company: updatedLead.company,
        organizationId: updatedLead.organizationId ?? null,
        score: updatedLead.score,
      },
    });
  }

  return { id: leadId };
}

export const updateLeadStatus = mutation({
  args: {
    leadId: v.id("crm_leads"),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    const existing = await ctx.db.get(args.leadId);
    if (!existing) {
      throw new ConvexError("Lead not found.");
    }
    assertLeadNotArchived(existing);

    const previousQualified = isQualifiedLeadCandidate(existing);
    const nextStatus = normalizeLeadStatus(args.status);
    await ctx.db.patch(args.leadId, {
      status: nextStatus,
      leadStatus: nextStatus,
      updatedAt: new Date().toISOString(),
      updatedByUserId: viewer._id,
    });
    if (activeOpportunityLeadStatuses.has(nextStatus)) {
      await ensurePrimaryLeadOpportunity(
        ctx,
        { ...existing, status: nextStatus, leadStatus: nextStatus },
        viewer,
      );
    }

    const nextQualified = isQualifiedLeadCandidate({
      ...existing,
      status: nextStatus,
    });
    if (!previousQualified && nextQualified) {
      await appendLeadAudit(ctx, {
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "lead.qualified",
        leadId: args.leadId,
        detail: `Lead ${existing.company} was marked as qualified.`,
        data: {
          company: existing.company,
          organizationId: existing.organizationId ?? null,
          score: existing.score,
        },
      });
    }

    await recordLeadActivity(ctx, args.leadId, new Date().toISOString());
    return { id: args.leadId };
  },
});

export const prepareLeadEmail = internalMutation({
  args: {
    actorUserId: v.id("users"),
    leadId: v.id("crm_leads"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditorByUserId(ctx, args.actorUserId, "email leads");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new ConvexError("Lead not found.");
    }
    assertLeadNotArchived(lead);

    const recipientEmail = normalizeForecastRecipientEmail(lead.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 254) {
      throw new ConvexError("This lead does not have a valid email address.");
    }
    const suppression = await ctx.db
      .query("crm_forecast_email_suppressions")
      .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
      .unique();
    if (suppression) {
      throw new ConvexError(suppressionReasonLabel(suppression.reason));
    }

    const sender = await requireUserEmailSender(ctx, viewer);

    return {
      recipientEmail,
      actorName: externalDisplayName(viewer),
      recipientName: lead.name || "",
      targetLabel: lead.company || lead.name || "",
      ...sender,
    };
  },
});

export const recordLeadEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    leadId: v.id("crm_leads"),
    recipientEmail: v.string(),
    subject: v.string(),
    providerEmailId: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditorByUserId(ctx, args.actorUserId, "email leads");
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new ConvexError("Lead not found.");
    }
    if (normalizeForecastRecipientEmail(lead.email) !== args.recipientEmail) {
      throw new ConvexError("The lead email address changed before the message was recorded.");
    }

    if (await successfulSendRecorded(ctx, "lead", lead._id, args.providerEmailId)) return { id: lead._id, contactDate: lead.lastContactDate };
    const now = new Date();
    const nowIso = now.toISOString();
    const contactDate = formatLeadNoteDate(now, await getWorkspaceTimeZone(ctx));
    await ctx.db.patch(lead._id, {
      firstContactDate: lead.firstContactDate || contactDate,
      numberOfTimesContacted: (lead.numberOfTimesContacted ?? 0) + 1,
      updatedAt: nowIso,
      updatedByUserId: viewer._id,
    });
    await reclassifyLeadOpportunity(
      ctx,
      lead,
      viewer,
      "lead-email-accepted",
      { contacted: true },
      nowIso,
      { contactOnly: true },
    );
    await recordLeadActivity(ctx, lead._id, nowIso, true);
    await appendAdminAuditEvent(ctx, {
      occurredAt: nowIso,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.email_sent",
      aggregateType: "lead",
      aggregateId: lead._id,
      detail: `${viewer.fullName} emailed ${lead.name || lead.company}.`,
      data: {
        recipientEmail: args.recipientEmail,
        subject: args.subject,
        providerEmailId: args.providerEmailId,
        senderEmail: args.senderEmail,
      },
      metadata: { source: "lead-detail" },
    });
    return { id: lead._id, contactDate };
  },
});

async function requireEditableLeadNote(
  ctx: MutationCtx,
  leadId: Id<"crm_leads">,
  index: number,
  createdAt: string,
) {
  const viewer = await requireLeadEditor(ctx);
  const lead = await ctx.db.get(leadId);
  if (!lead) throw new ConvexError("Lead not found.");
  assertLeadNotArchived(lead);
  const note = Number.isInteger(index) ? lead.notes[index] : undefined;
  if (!note || !isSameLeadNote(note, createdAt)) {
    throw new ConvexError("This note has changed. Close and reopen the lead, then try again.");
  }
  if (!canEditLeadNote({ id: String(viewer._id), profileKey: viewer.profileKey }, note)) {
    throw new ConvexError(
      isSystemLeadNote(note)
        ? "System notes cannot be changed."
        : "Only the note's author, a sales manager, or an admin can change this note.",
    );
  }
  return { viewer, lead, note };
}

/** Edit a user's Lead note (author, sales manager, or admin). Note text stays out of the audit. */
export const updateLeadNote = mutation({
  args: { leadId: v.id("crm_leads"), index: v.number(), createdAt: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const { viewer, lead, note } = await requireEditableLeadNote(ctx, args.leadId, args.index, args.createdAt);
    const text = normalizeRequiredText(args.text, "Note");
    if (text.length > MAX_LEAD_NOTE_LENGTH) {
      throw new ConvexError(`Notes must be ${MAX_LEAD_NOTE_LENGTH.toLocaleString("en-US")} characters or fewer.`);
    }
    if (text === note.text) return { changed: false };
    const now = new Date().toISOString();
    const notes = [...lead.notes];
    notes[args.index] = { ...note, text };
    await ctx.db.patch(lead._id, { notes, updatedAt: now, updatedByUserId: viewer._id });
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.updated",
      leadId: lead._id,
      detail: `Edited a note on lead ${lead.name || lead.company}.`,
      data: { changedFields: ["notes"], noteAction: "edited" },
    });
    if (noteMentionsWhatsApp(text) && !noteMentionsWhatsApp(note.text)) {
      await recordWhatsAppNoteContact(ctx, lead._id, viewer, new Date());
    }
    return { changed: true };
  },
});

/** Delete a user's Lead note (author, sales manager, or admin). */
export const deleteLeadNote = mutation({
  args: { leadId: v.id("crm_leads"), index: v.number(), createdAt: v.string() },
  handler: async (ctx, args) => {
    const { viewer, lead } = await requireEditableLeadNote(ctx, args.leadId, args.index, args.createdAt);
    const now = new Date().toISOString();
    await ctx.db.patch(lead._id, {
      notes: lead.notes.filter((_, position) => position !== args.index),
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.updated",
      leadId: lead._id,
      detail: `Deleted a note on lead ${lead.name || lead.company}.`,
      data: { changedFields: ["notes"], noteAction: "deleted" },
    });
    return { deleted: true };
  },
});

export const addLeadNote = mutation({
  args: {
    leadId: v.id("crm_leads"),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    return addLeadNoteAsActor(ctx, viewer, args.leadId, args.note);
  },
});

/** Add one attributed note to a lead as an already-authorized actor (Add note and the AI assistant). */
export async function addLeadNoteAsActor(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  leadId: Id<"crm_leads">,
  noteText: string,
) {
  const existing = await ctx.db.get(leadId);
  if (!existing) {
    throw new ConvexError("Lead not found.");
  }
  assertLeadNotArchived(existing);

  const note = normalizeRequiredText(noteText, "Note");
  if (noteText.length > MAX_ACTIVITY_NOTE_LENGTH) {
    throw new ConvexError(
      `Notes must be ${MAX_ACTIVITY_NOTE_LENGTH.toLocaleString("en-US")} characters or fewer.`,
    );
  }
  const now = new Date();
  await appendLeadNote(ctx, existing, viewer, note, now, await getWorkspaceTimeZone(ctx));
  return { id: leadId };
}

// Appends one attributed note to a lead's Lead notes (single "Add note" and bulk update "Note").
// A note mentioning WhatsApp counts as contact; any other note refreshes lead activity.
async function appendLeadNote(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  viewer: Doc<"users">,
  text: string,
  now: Date,
  timeZone: string,
) {
  const nowIso = now.toISOString();
  await ctx.db.patch(lead._id, {
    notes: [
      ...lead.notes,
      {
        date: formatLeadNoteDate(now, timeZone),
        text,
        authorUserId: viewer._id,
        authorName: viewer.fullName,
        createdAt: nowIso,
      },
    ],
    updatedAt: nowIso,
    updatedByUserId: viewer._id,
  });

  if (noteMentionsWhatsApp(text)) {
    await recordWhatsAppNoteContact(ctx, lead._id, viewer, now);
  } else {
    await recordLeadActivity(ctx, lead._id, nowIso);
  }
}

/**
 * A note saying the lead was WhatsApped is contact, like the WhatsApp button: it counts the contact,
 * moves an uncontacted lead to 10% and sets Last Contact Date. Inactive (Lost/Disqualified) leads only
 * get Last Contact Date.
 */
async function recordWhatsAppNoteContact(
  ctx: MutationCtx,
  leadId: Id<"crm_leads">,
  viewer: Doc<"users">,
  now: Date,
) {
  const lead = await ctx.db.get(leadId);
  if (!lead) return;
  const nowIso = now.toISOString();
  const contactDate = formatLeadNoteDate(now, await getWorkspaceTimeZone(ctx));
  await ctx.db.patch(lead._id, {
    firstContactDate: lead.firstContactDate || contactDate,
    numberOfTimesContacted: (lead.numberOfTimesContacted ?? 0) + 1,
  });
  if (activeOpportunityLeadStatuses.has(lead.status)) {
    await reclassifyLeadOpportunity(ctx, lead, viewer, "lead-whatsapp-note", { contacted: true }, nowIso, {
      contactOnly: true,
    });
  }
  await recordLeadActivity(ctx, lead._id, nowIso, true);
}

type NormalizedLeadBulkUpdate = Extract<LeadBulkUpdate, { ok: true }>;

// Applies one allowlisted field update to the selected leads; archived leads are skipped and every
// changed lead is audited by field name only. Returns per-lead outcomes for combineBulkOutcomes.
async function applyLeadFieldUpdate(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  leadIds: readonly Id<"crm_leads">[],
  update: NormalizedLeadBulkUpdate,
  now: string,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let noteTimeZone: string | undefined;
  let owner: Doc<"users"> | null = null;
  const assignedLeads: Doc<"crm_leads">[] = [];
  if (update.field === "owner") {
    const ownerId = ctx.db.normalizeId("users", update.value ?? "");
    owner = ownerId ? await ctx.db.get(ownerId) : null;
    if (!owner || !isAssignableLeadOwner(owner)) {
      throw new ConvexError("The selected lead owner is not active or cannot work with leads.");
    }
  }
  let organizationId: Id<"crm_organizations"> | undefined;
  if (update.field === "organization" && update.value) {
    const normalized = ctx.db.normalizeId("crm_organizations", update.value);
    const organization = normalized ? await ctx.db.get(normalized) : null;
    if (!organization || isRecordArchived(organization)) throw new ConvexError("Choose an active organization.");
    organizationId = organization._id;
  }

  for (const leadId of leadIds) {
    const lead = await ctx.db.get(leadId);
    if (!lead || isRecordArchived(lead)) {
      outcomes.mark(leadId, "skipped");
      continue;
    }
    if (update.field === "owner") {
      const moved = await reassignLeadOwner(ctx, viewer, lead, owner!, now);
      if (moved) assignedLeads.push(lead);
      outcomes.mark(lead._id, moved ? "changed" : "unchanged");
      continue;
    }
    if (update.field === "note") {
      // Appends the same attributed note to every selected lead; never replaces existing notes.
      noteTimeZone ??= await getWorkspaceTimeZone(ctx);
      await appendLeadNote(ctx, lead, viewer, update.value ?? "", new Date(now), noteTimeZone);
      await appendLeadAudit(ctx, {
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "lead.updated",
        leadId: lead._id,
        detail: `Bulk added a note on lead ${lead.name}.`,
        data: { changedFields: ["notes"], bulk: true },
      });
      outcomes.mark(lead._id, "changed");
      continue;
    }
    if (update.field === "probability") {
      // Manual change in either direction, like the lead classifier; disqualified leads keep theirs.
      if (lead.status === "Disqualified") {
        outcomes.mark(lead._id, "skipped");
        continue;
      }
      const result = await setLeadOpportunityProbability(ctx, lead, viewer, Number(update.value), {
        automatic: false,
        reason: "lead-bulk-update",
        now,
      });
      outcomes.mark(lead._id, result.changed ? "changed" : "unchanged");
      continue;
    }

    const patch: Partial<Doc<"crm_leads">> = {};
    const value = update.value ?? undefined;
    switch (update.field) {
      case "status": {
        const status = normalizeLeadStatus(value);
        if (lead.status !== status || lead.leadStatus !== status) {
          patch.status = status;
          patch.leadStatus = status;
        }
        break;
      }
      case "source": {
        // Already canonicalized against the managed list by bulkUpdateLeadFields.
        const source = value;
        if (lead.leadSource !== source || lead.source !== source) {
          patch.leadSource = source;
          patch.source = source;
        }
        break;
      }
      case "organization":
        if (lead.organizationId !== organizationId) patch.organizationId = organizationId;
        break;
      case "rating": {
        // Same default and score derivation as lead saves (canonicalizeLeadInput): blank means Unrated.
        const rating = value ?? "Unrated";
        if (lead.rating !== rating) {
          patch.rating = rating;
          patch.score = leadScoreForRatingAndStatus(rating, normalizeLeadStatus(lead.leadStatus ?? lead.status));
        }
        break;
      }
      case "lossReason":
      case "industry":
      case "organizationType":
      case "state":
      case "tag":
        if ((lead[update.field] || undefined) !== value) patch[update.field] = value;
        break;
      // Bulk sets the lead's products to the one chosen (or clears them).
      case "productInterested": {
        const nextList = value ? [value] : [];
        if (
          (lead.productInterested || undefined) !== value ||
          JSON.stringify(leadProductInterests(lead)) !== JSON.stringify(nextList)
        ) {
          patch.productInterested = value;
          patch.productsInterested = nextList;
        }
        break;
      }
    }
    if (!Object.keys(patch).length) {
      outcomes.mark(lead._id, "unchanged");
      continue;
    }

    const previousQualified = isQualifiedLeadCandidate(lead);
    await ctx.db.patch(lead._id, { ...patch, updatedAt: now, updatedByUserId: viewer._id });
    const updatedLead = await ctx.db.get(lead._id);
    if (!updatedLead) continue;
    if (update.field === "status" && activeOpportunityLeadStatuses.has(updatedLead.status)) {
      await ensurePrimaryLeadOpportunity(ctx, updatedLead, viewer, now);
    }
    // Rating, organization type, and state reach Deals at query time (leadDetailsForDeal); loss reason and
    // industry are Lead-only, so the new fields skip re-patching linked Deals.
    if (leadDealProjectedBulkFields.has(update.field)) {
      await syncLeadDealDetails(ctx, updatedLead);
    }
    await recordLeadActivity(ctx, lead._id, now);
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.updated",
      leadId: lead._id,
      detail: `Bulk updated ${update.field} on lead ${updatedLead.name}.`,
      data: { changedFields: Object.keys(patch), bulk: true },
    });
    if (!previousQualified && isQualifiedLeadCandidate(updatedLead)) {
      await appendLeadAudit(ctx, {
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "lead.qualified",
        leadId: lead._id,
        detail: `Lead ${updatedLead.company} was marked as qualified.`,
        data: {
          company: updatedLead.company,
          organizationId: updatedLead.organizationId ?? null,
          score: updatedLead.score,
        },
      });
    }
    outcomes.mark(lead._id, "changed");
  }
  if (owner && assignedLeads.length) {
    await notifyAssignment(ctx, { owner, actor: viewer, kind: "lead", records: assignedLeads.map(leadNotificationRecord) });
  }
  return outcomes;
}

/** How a lead is listed in the "assigned to you" email. */
function leadNotificationRecord(lead: Doc<"crm_leads">) {
  return { id: lead._id, label: lead.name || lead.company || "Lead", detail: [lead.company, lead.status].filter(Boolean).join(" · ") || null };
}

// Lead bulk fields that re-run syncLeadDealDetails (sharedDealProjection) on linked Deals, as before.
const leadDealProjectedBulkFields = new Set<string>(["status", "source", "organization", "terms"]);

// Bulk update: one or more allowlisted column/value pairs (leadBulkUpdate.lib.ts) applied to up to
// 100 leads in one transaction, so any invalid value rolls the whole batch back.
export const bulkUpdateLeadFields = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const viewer = await requireLeadEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.leadIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const [tagOptions, sourceOptions, lossReasonOptions, productOptions] = await Promise.all([
      loadOptions(ctx, "tag"),
      loadOptions(ctx, "leadSource"),
      loadOptions(ctx, "lossReason"),
      loadProductInterestOptions(ctx),
    ]);
    const updates = requested.updates.map((item) => {
      const normalized = normalizeLeadBulkUpdate(item.field, item.value);
      if (!normalized.ok) throw new ConvexError(normalized.error);
      if (normalized.field === "lossReason") {
        const reason = normalizeLossReason(normalized.value ?? "", undefined, lossReasonOptions);
        if (!reason.ok) throw new ConvexError(reason.error);
      }
      if (normalized.field === "source") {
        const source = normalizeLeadSource(normalized.value ?? "", undefined, sourceOptions);
        if (!source.ok) throw new ConvexError(source.error);
        return { ...normalized, value: source.value };
      }
      if (normalized.field === "tag") {
        const tag = normalizeListedOption(normalized.value, tagOptions, undefined, "Choose a tag from the list.");
        if (!tag.ok) throw new ConvexError(tag.error);
        return { ...normalized, value: tag.value ?? null };
      }
      if (normalized.field === "productInterested") {
        const product = normalizeListedOption(normalized.value, productOptions, undefined, "Choose a product from the list.");
        if (!product.ok) throw new ConvexError(product.error);
        return { ...normalized, value: product.value ?? null };
      }
      return normalized;
    });
    const now = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyLeadFieldUpdate(ctx, viewer, batch.ids, update, now));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

// "Contact left the organization": replaces the lead's contact person (email, mobile and title belong to the
// person; a blank phone keeps the organization number) and keeps the previous contact as an attributed lead
// note. Contact values never go into audit data.
export const replaceLeadContact = mutation({
  args: {
    leadId: v.id("crm_leads"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    mobile: v.optional(v.string()),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError("Lead not found.");
    assertLeadNotArchived(lead);

    const clean = (value: string | undefined, max: number, label: string) => {
      const text = (value ?? "").trim();
      if (text.length > max) throw new ConvexError(`${label} must be ${max} characters or fewer.`);
      return text;
    };
    const firstName = clean(args.firstName, 100, "First name");
    const lastName = clean(args.lastName, 100, "Last name");
    const email = clean(args.email, 254, "Email").toLowerCase();
    const phone = clean(args.phone, 50, "Phone");
    const mobile = clean(args.mobile, 50, "Mobile");
    const title = clean(args.title, 100, "Title");
    if (!firstName && !lastName && !email) {
      throw new ConvexError("Enter the new contact's name or email address.");
    }
    if (!isValidLeadContactEmail(email)) throw new ConvexError("Enter a valid email address.");

    const previousName =
      [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim() || lead.contactName || lead.name;
    const previousDetails = [lead.title, lead.email, lead.phone || lead.mobile].filter(Boolean).join(", ");
    const newName = [firstName, lastName].filter(Boolean).join(" ") || email;
    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);

    await ctx.db.patch(lead._id, {
      firstName,
      lastName,
      contactName: newName,
      name: newName,
      email,
      // A blank phone keeps the existing number, which is often the organization switchboard.
      phone: phone || lead.phone,
      mobile,
      title,
      notes: [
        ...lead.notes,
        {
          date: formatLeadNoteDate(now, timeZone),
          text: `Previous contact ${previousName || "(unnamed)"}${previousDetails ? ` (${previousDetails})` : ""} left the organization. New contact: ${newName}.`,
          authorUserId: viewer._id,
          authorName: viewer.fullName,
          createdAt: nowIso,
        },
      ],
      updatedAt: nowIso,
      updatedByUserId: viewer._id,
    });
    const updatedLead = await ctx.db.get(lead._id);
    if (updatedLead) await syncLeadDealDetails(ctx, updatedLead);
    await recordLeadActivity(ctx, lead._id, nowIso);
    await appendLeadAudit(ctx, {
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.updated",
      leadId: lead._id,
      detail: `Replaced the contact person on lead ${lead.company || newName}.`,
      data: { contactReplaced: true, changedFields: ["firstName", "lastName", "contactName", "email", "phone", "mobile", "title"] },
    });
    return { id: lead._id };
  },
});

const leadActivityArgs = {
  leadId: v.id("crm_leads"),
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
};

export const logLeadActivity = mutation({
  args: leadActivityArgs,
  handler: (ctx, args) => logLeadActivityEntry(ctx, args, "lead-detail"),
});

/**
 * Lead pop-up "Add Call": one call per press, recorded exactly like a logged call (user's daily
 * calls, the lead's Calls made, 0% -> 10% Contacted, contact counters, last contact).
 */
export const addLeadCall = mutation({
  // note: the Log call dialog's outcome and notes (callLog.lib callLogNote); empty for a bare Add Call.
  args: { leadId: v.id("crm_leads"), note: v.optional(v.string()) },
  handler: async (ctx, { leadId, note }) => {
    const before = await ctx.db.get(leadId);
    const probabilityBefore = before ? ((await resolvePrimaryLeadOpportunity(ctx, before))?.probability ?? null) : null;
    const result = await logLeadActivityEntry(
      ctx,
      { leadId, callsMade: 1, demosGiven: 0, note: note ?? "" },
      "lead-call-button",
    );
    const after = await ctx.db.get(leadId);
    const probability = after ? ((await resolvePrimaryLeadOpportunity(ctx, after))?.probability ?? null) : null;
    return {
      activityDate: result.activityDate,
      callsToday: result.totals.callsMade,
      probabilityBefore,
      probability,
    };
  },
});

async function logLeadActivityEntry(
  ctx: MutationCtx,
  args: {
    leadId: Id<"crm_leads">;
    callsMade: number;
    demosGiven: number;
    note: string;
    demoBooking?: { scheduledDate: string; scheduledTime: string; type: string; productLabel: string };
  },
  source: string,
) {
  {
    const viewer = await requireLeadEditor(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) {
      throw new ConvexError("Lead not found.");
    }
    assertLeadNotArchived(lead);

    const callsMade = validateActivityCounter(args.callsMade, "Calls made");
    const demosGiven = validateActivityCounter(args.demosGiven, "Demos given");
    const demosBooked = args.demoBooking ? 1 : 0;
    if (args.note.length > MAX_ACTIVITY_NOTE_LENGTH) {
      throw new ConvexError(
        `Notes must be ${MAX_ACTIVITY_NOTE_LENGTH.toLocaleString("en-US")} characters or fewer.`,
      );
    }
    const note = args.note.trim();
    if (callsMade === 0 && !args.demoBooking && demosGiven === 0 && !note) {
      throw new ConvexError("Enter activity, book a demo, or add a note before saving.");
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = dateKeyInTimeZone(now, timeZone);
    let scheduledDemoId: Id<"crm_demos"> | undefined;
    let demoSchedule:
      | {
          scheduledDate: string;
          scheduledTime: string;
          scheduledAt: string;
          reminderAt: string;
        }
      | undefined;

    if (args.demoBooking) {
      await requireDemoEditor(ctx);
      const type = normalizeDemoType(args.demoBooking.type, true);
      const productLabel = normalizeRequiredText(args.demoBooking.productLabel, "Product");
      if (productLabel.length > 200) {
        throw new ConvexError("Product must be 200 characters or fewer.");
      }
      demoSchedule = getDemoTiming(
        args.demoBooking.scheduledDate,
        args.demoBooking.scheduledTime,
        timeZone,
        { requireFuture: true, now },
      );
      const organization = await resolveOrganizationForLeadDemo(ctx, lead, viewer, nowIso);
      const attendeeName = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
      scheduledDemoId = await ctx.db.insert("crm_demos", {
        organizationId: organization._id,
        sourceLeadId: lead._id,
        salespersonUserId: viewer._id,
        salespersonName: viewer.fullName,
        ...demoSchedule,
        type,
        productLabel,
        attendees: attendeeName ? [attendeeName] : [],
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
      await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "demo.scheduled",
        aggregateType: "demo",
        aggregateId: scheduledDemoId,
        detail: `Scheduled demo for ${organization.name} from lead ${lead.company}.`,
        data: {
          leadId: lead._id,
          organizationId: organization._id,
          scheduledDate: demoSchedule.scheduledDate,
          scheduledTime: demoSchedule.scheduledTime,
          type,
          productLabel,
        },
        metadata: { source: "lead-detail" },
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

    let activityLogId;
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

    if (note) {
      await ctx.db.patch(args.leadId, {
        notes: [
          ...lead.notes,
          {
            date: formatLeadNoteDate(now, timeZone),
            text: note,
            authorUserId: viewer._id,
            authorName: viewer.fullName,
            createdAt: nowIso,
          },
        ],
        updatedAt: nowIso,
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
      detail: `${viewer.fullName} logged activity from lead ${lead.company} for ${activityDate}.`,
      data: {
        activityDate,
        leadId: args.leadId,
        callsMade,
        demosBooked,
        demosGiven,
        scheduledDemoId: scheduledDemoId ?? null,
        demoScheduledDate: demoSchedule?.scheduledDate ?? null,
        demoScheduledTime: demoSchedule?.scheduledTime ?? null,
      },
      metadata: { source },
    });

    const leadActivityId = await ctx.db.insert("crm_lead_activity_entries", {
      leadId: args.leadId,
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

    if (callsMade > 0) {
      // Calls are contact, like an accepted email: counters move so the lead is no longer Uncontacted.
      const current = (await ctx.db.get(args.leadId)) ?? lead;
      await ctx.db.patch(args.leadId, {
        ...contactCountAfterCall(current, callsMade, formatLeadNoteDate(now, timeZone)),
        updatedAt: nowIso,
        updatedByUserId: viewer._id,
      });
    }

    if (callsMade > 0 || demosGiven > 0) {
      await reclassifyLeadOpportunity(
        ctx,
        lead,
        viewer,
        demosGiven > 0 ? "lead-demo-given-logged" : "lead-call-logged",
        { contacted: true, demoCompleted: demosGiven > 0 },
        nowIso,
        // Calls alone are contact (0% -> 10%); a logged demo still re-checks the evidence (20%).
        { contactOnly: demosGiven === 0 },
      );
    }

    await recordLeadActivity(ctx, args.leadId, nowIso, callsMade > 0 || demosGiven > 0);
    return {
      leadActivityId,
      activityDate,
      userId: viewer._id,
      userName: viewer.fullName,
      totals,
      noteAdded: !!note,
      scheduledDemoId: scheduledDemoId ?? null,
      demoScheduledAt: demoSchedule?.scheduledAt ?? null,
    };
  }
}

// Leads bulk "Log activity": one call and/or one completed (impromptu, optionally backdated) demo
// per selected lead. Calls count for the actor and demos for their salesperson on activityDate.
export const bulkLogLeadActivity = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    activityDate: v.string(),
    callMade: v.boolean(),
    demoCompleted: v.optional(
      v.object({ type: v.string(), productLabel: v.string(), outcome: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    if (!args.callMade && !args.demoCompleted) {
      throw new ConvexError("Choose Call made, Demo completed, or both.");
    }
    if (args.demoCompleted) await requireDemoEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.leadIds);
    if (batch.error) throw new ConvexError(batch.error);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = requirePastOrTodayDate(args.activityDate, timeZone, "Activity date");
    const productLabel = args.demoCompleted
      ? normalizeRequiredText(args.demoCompleted.productLabel, "Product")
      : "";
    const nowIso = new Date().toISOString();
    let calls = 0;
    let demos = 0;
    let skippedArchived = 0;
    let skippedDisqualified = 0;
    for (const leadId of batch.ids) {
      const lead = await ctx.db.get(leadId);
      if (!lead || isRecordArchived(lead)) {
        skippedArchived++;
        continue;
      }
      // Converted leads still get their impromptu demo (it moves them to 20% when lower);
      // only disqualified leads are left out of a completed demo.
      if (args.demoCompleted && lead.status === "Disqualified") {
        skippedDisqualified++;
        continue;
      }
      let demoId: Id<"crm_demos"> | undefined;
      if (args.demoCompleted) {
        const organization = await resolveOrganizationForLeadDemo(ctx, lead, viewer, nowIso);
        const attendeeName = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
        demoId = await insertCompletedDemo(ctx, viewer, {
          organizationId: organization._id,
          sourceLeadId: lead._id,
          salespersonUserId: viewer._id,
          salespersonName: viewer.fullName,
          completedDate: activityDate,
          type: args.demoCompleted.type,
          productLabel,
          attendees: attendeeName ? [attendeeName] : [],
          outcome: args.demoCompleted.outcome,
        });
        demos++;
      }
      const auditEventId = await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "activity.logged",
        aggregateType: "lead",
        aggregateId: lead._id,
        detail: `${viewer.fullName} bulk-logged activity on lead ${lead.company} for ${activityDate}.`,
        data: { activityDate, callMade: args.callMade, demoId: demoId ?? null },
        metadata: { source: "leads-bulk-activity" },
      });
      // Demos count through their completed crm_demos row, so the entry only links it.
      await ctx.db.insert("crm_lead_activity_entries", {
        leadId: lead._id,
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
        // A call is contact: an uncontacted lead becomes 10%, nothing more.
        await reclassifyLeadOpportunity(ctx, lead, viewer, "lead-call-logged", { contacted: true }, nowIso, {
          contactOnly: true,
        });
      }
      await recordLeadActivity(ctx, lead._id, nowIso, true);
    }
    await incrementDailyActivity(ctx, viewer._id, activityDate, { callsMade: calls });
    return {
      calls,
      demos,
      skipped: skippedArchived + skippedDisqualified,
      skippedArchived,
      skippedDisqualified,
    };
  },
});

export const getLeadOpportunity = query({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args) => {
    await requireLeadViewer(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError("Lead not found.");
    if (lead.status === "Disqualified") return null;
    const opportunity = await resolvePrimaryLeadOpportunity(ctx, lead);
    return opportunity
      ? {
          id: opportunity._id,
          probability: opportunity.probability,
          stage: opportunity.stage,
          status: opportunity.status,
          productId: opportunity.productId || null,
        }
      : null;
  },
});

export const classifyLeadOpportunities = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    probability: forecastProbabilityValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    const leadIds = Array.from(new Set(args.leadIds));
    if (!leadIds.length) throw new ConvexError("Select at least one lead to classify.");
    if (leadIds.length > 100)
      throw new ConvexError("Classification batches are limited to 100 leads.");
    let changed = 0;
    let unchanged = 0;
    for (const leadId of leadIds) {
      const lead = await ctx.db.get(leadId);
      if (!lead || lead.status === "Disqualified" || isRecordArchived(lead)) {
        unchanged += 1;
        continue;
      }
      const result = await setLeadOpportunityProbability(ctx, lead, viewer, args.probability, {
        automatic: false,
        reason: "manual-lead-classification",
      });
      if (result.changed) changed += 1;
      else unchanged += 1;
    }
    return { changed, unchanged };
  },
});

export const recordLeadWhatsAppContact = mutation({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args) => {
    const viewer = await requireLeadEditor(ctx);
    const lead = await ctx.db.get(args.leadId);
    if (!lead) throw new ConvexError("Lead not found.");
    assertLeadNotArchived(lead);
    const now = new Date();
    const nowIso = now.toISOString();
    const contactDate = formatLeadNoteDate(now, await getWorkspaceTimeZone(ctx));
    await ctx.db.patch(lead._id, {
      firstContactDate: lead.firstContactDate || contactDate,
      numberOfTimesContacted: (lead.numberOfTimesContacted ?? 0) + 1,
      updatedAt: nowIso,
      updatedByUserId: viewer._id,
    });
    await reclassifyLeadOpportunity(
      ctx,
      lead,
      viewer,
      "lead-whatsapp-click",
      { contacted: true },
      nowIso,
      { contactOnly: true },
    );
    await recordLeadActivity(ctx, lead._id, nowIso, true);
    await appendAdminAuditEvent(ctx, {
      occurredAt: nowIso,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "lead.whatsapp_opened",
      aggregateType: "lead",
      aggregateId: lead._id,
      detail: `${viewer.fullName} opened WhatsApp for ${lead.name || lead.company}.`,
      data: { channel: "whatsapp" },
      metadata: { source: "lead-detail" },
    });
    return { id: lead._id };
  },
});

export const backfillPrimaryOpportunities = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const viewer = (
      await ctx.db
        .query("users")
        .withIndex("by_profileKey", (index) => index.eq("profileKey", "admin"))
        .collect()
    ).find((user) => user.status === "active");
    if (!viewer) throw new ConvexError("An active administrator is required for this backfill.");
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 50), 1), 100);
    const page = await ctx.db.query("crm_leads").order("asc").paginate({
      cursor: args.cursor,
      numItems: limit,
    });
    let ensured = 0;
    let skipped = 0;
    for (const lead of page.page) {
      if (!activeOpportunityLeadStatuses.has(lead.status)) {
        skipped += 1;
        continue;
      }
      await reclassifyLeadOpportunity(ctx, lead, viewer, "backfilled-contact-evidence");
      ensured += 1;
    }
    return { ensured, skipped, continueCursor: page.continueCursor, isDone: page.isDone };
  },
});

export const backfillQualifiedLeadOrganizationLinks = mutation({
  args: {},
  handler: async (ctx) => {
    await requireQualifiedLeadEditor(ctx);
    const leads = await ctx.db.query("crm_leads").collect();
    let linked = 0;

    for (const lead of leads) {
      if (lead.organizationId) {
        continue;
      }

      const organizationId = await inferOrganizationIdForLead(ctx, {
        company: lead.company,
        email: lead.email,
      });
      if (!organizationId) {
        continue;
      }

      await ctx.db.patch(lead._id, {
        organizationId,
        updatedAt: new Date().toISOString(),
      });
      linked += 1;
    }

    return { linked };
  },
});

export const listQualifiedLeads = query({
  args: {
    ownerName: v.optional(v.string()),
    source: v.optional(v.string()),
    scoreBand: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    converted: v.optional(v.boolean()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireQualifiedLeadViewer(ctx);

    const [leads, organizations] = await Promise.all([
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_organizations").collect(),
    ]);

    const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
    const search = args.search?.trim().toLowerCase() ?? "";
    const ownerName = args.ownerName?.trim() ?? "";
    const source = args.source?.trim() ?? "";
    const scoreBand = args.scoreBand?.trim() ?? "";

    const qualified = leads
      .filter((lead) => !isRecordArchived(lead) && isQualifiedLead(lead))
      .filter((lead) => (ownerName ? lead.ownerName === ownerName : true))
      .filter((lead) => (source ? lead.source === source : true))
      .filter((lead) => (args.organizationId ? lead.organizationId === args.organizationId : true))
      .filter((lead) =>
        args.converted === undefined
          ? true
          : args.converted
            ? Boolean(lead.convertedDealId)
            : !lead.convertedDealId,
      )
      .filter((lead) => {
        if (!scoreBand) {
          return true;
        }

        return scoreBandForLead(lead.score) === scoreBand;
      })
      .filter((lead) => {
        if (!search) {
          return true;
        }

        const haystack = [
          lead.name,
          lead.company,
          lead.email,
          lead.source,
          lead.ownerName,
          lead.organizationId ? (organizationMap.get(lead.organizationId)?.name ?? "") : "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(search);
      })
      .map((lead) => ({
        id: lead._id,
        name: lead.name,
        company: lead.company,
        organizationId: lead.organizationId ?? null,
        organizationName: lead.organizationId ? (organizationMap.get(lead.organizationId)?.name ?? null) : null,
        score: lead.score,
        scoreBand: scoreBandForLead(lead.score),
        source: lead.source,
        value: lead.value,
        ownerName: lead.ownerName,
        convertedDealId: lead.convertedDealId ?? null,
        status: lead.status,
      }))
      .sort((left, right) => right.score - left.score || right.value - left.value);

    const averageScore =
      qualified.length > 0
        ? Math.round(qualified.reduce((sum, lead) => sum + lead.score, 0) / qualified.length)
        : 0;

    return {
      qualifiedLeads: qualified,
      summary: {
        totalQualifiedLeads: qualified.length,
        averageScore,
        pipelinePotentialZar: qualified.reduce((sum, lead) => sum + lead.value, 0),
      },
      filters: {
        owners: Array.from(new Set(leads.map((lead) => lead.ownerName))).sort((a, b) =>
          a.localeCompare(b),
        ),
        sources: Array.from(new Set(leads.map((lead) => lead.source))).sort((a, b) =>
          a.localeCompare(b),
        ),
        organizations: organizations
          .map((organization) => ({
            id: organization._id,
            name: organization.name,
          }))
          .sort((left, right) => left.name.localeCompare(right.name)),
        scoreBands: ["75-79", "80-89", "90+"],
      },
      strategy: {
        qualifiedScoreThreshold: QUALIFIED_LEAD_SCORE_THRESHOLD,
        qualificationRule:
          "Leads are qualified when score is 75 or higher and they are not disqualified. Conversion status is filterable separately.",
      },
    };
  },
});
