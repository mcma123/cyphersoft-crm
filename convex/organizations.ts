import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { releaseDeletedDemoCalendarEvents } from "./demoMeetings";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import {
  canAccessOrganizationManagementModule,
  requireDemoEditor,
  requireOrganizationAssigner,
  requireOrganizationDeleter,
  requireOrganizationEditor,
  requireOrganizationViewer,
} from "./organizationManagementAccess";
import { isAssignableOrganizationOwner, isOrganizationOwnedByActor } from "./organizationOwnership.lib";
import {
  archivePatch,
  canActorArchiveRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch,
  type ArchiveScope, ownershipRefusalMessage } from "./recordArchive.lib";
import { getDemoTiming, getWorkspaceTimeZone, normalizeDemoType } from "./demoScheduling";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import {
  normalizeForecastRecipientEmail,
  suppressionReasonLabel,
} from "./forecastEmailSuppression";
import {
  contactPositions,
  decisionRoles,
  demoOutcomes,
  demoStatuses,
  demoTypes,
  influenceLevels,
  preferredCommunicationMethods,
  organizationTerms,
  organizationTermValidator,
  taskPriorities,
  taskStatuses,
  taskTypes,
} from "./organizationManagementValidators";
import {
  decisionProcessSeedRecords,
  demoSeedRecords,
  findContactIdByName,
  findOrganizationIdByName,
  findSeedOrganizationByLegacyId,
  meetingSeedRecords,
  normalizeMatchText,
  parseReminderAt,
  resolveActiveUserIdByName,
  organizationContactSeedRecords,
  organizationSeedRecords,
  taskSeedRecords,
  toIsoDateTime,
  durationToMinutes,
  addMinutesToIso,
} from "./organizationManagementSeed";
import { normalizeIdentityText, normalizeWebsiteHost } from "./importDeduplication.lib";
import { normalizeListSort, sortRecords } from "./listSort.lib";
import { DEFAULT_ORGANIZATION_SORT, ORGANIZATION_SORT_ACCESSORS, ORGANIZATION_SORT_OPTIONS } from "./organizationSort.lib";
import { externalDisplayName } from "./ownerMatching.lib";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import {
  normalizeOrganizationBulkUpdate,
  ORGANIZATION_BULK_UPDATE_LABELS,
  type NormalizedOrganizationBulkUpdate,
} from "./organizationBulkUpdate.lib";
import { listUserModuleViews } from "./savedViews";
import { filterValue, filterValues } from "./savedViews.lib";
import { distinctRegions, matchesAnyRegion, pickedRegions } from "./region.lib";
import {
  listAssignableOwnerUsers,
  resolveImportedOwner,
  resolveOwnerSelection,
} from "./ownerSelection.lib";

const organizationTypes = [
  "Primary",
  "High Organization",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;

const organizationStatuses = ["Prospect", "Engaged", "Active customer", "At risk", "Lost"] as const;

const organizationPageSizeValidator = v.union(v.literal(30), v.literal(50), v.literal(100));
const MAX_ORGANIZATION_ACTIVITY_NOTE_LENGTH = 10_000;

type OrganizationType = (typeof organizationTypes)[number];
type OrganizationStatus = (typeof organizationStatuses)[number];
type OrganizationTerm = (typeof organizationTerms)[number];

function isOrganizationType(value: string): value is OrganizationType {
  return organizationTypes.includes(value as OrganizationType);
}

function isOrganizationStatus(value: string): value is OrganizationStatus {
  return organizationStatuses.includes(value as OrganizationStatus);
}

function normalizeOrganizationTerm(value?: string): OrganizationTerm | undefined {
  const normalized = value?.trim().toLowerCase();
  return organizationTerms.find((term) => term.toLowerCase() === normalized);
}

function toOrganizationId(value: string) {
  return value as Id<"crm_organizations">;
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function dateKeyInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function validateActivityCounter(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ConvexError(`${label} must be a non-negative whole number.`);
  }
  return value;
}

function normalizeOptionalText(value: string | undefined) {
  const normalized = value?.trim() ?? "";
  return normalized ? normalized : "";
}

function normalizeOptionalStringArray(value: string[] | undefined) {
  return (value ?? []).map((item) => item.trim()).filter(Boolean);
}

function normalizeLearnerCount(value: number | undefined) {
  const normalized = value ?? 0;
  if (!Number.isFinite(normalized) || normalized < 0) {
    throw new ConvexError("Learner count must be 0 or greater.");
  }
  return Math.round(normalized);
}

function normalizeNonNegativeNumber(value: number | undefined) {
  const normalized = value ?? 0;
  if (!Number.isFinite(normalized) || normalized < 0) {
    throw new ConvexError("Account metrics must be 0 or greater.");
  }
  return normalized;
}

function requireEnumValue<T extends readonly string[]>(
  value: string,
  allowed: T,
  field: string,
): T[number] {
  if (!allowed.includes(value as T[number])) {
    throw new ConvexError(`${field} is invalid.`);
  }
  return value as T[number];
}

function normalizeOrganizationType(value: string | undefined): OrganizationType {
  if (!value) {
    return "Primary";
  }
  if (!isOrganizationType(value)) {
    throw new ConvexError("Organization type is invalid.");
  }
  return value;
}

function normalizeOrganizationStatus(value: string | undefined): OrganizationStatus {
  if (!value) {
    return "Prospect";
  }
  if (!isOrganizationStatus(value)) {
    throw new ConvexError("Organization status is invalid.");
  }
  return value;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

async function resolveOwnerUserIdByName(ctx: MutationCtx, ownerName: string) {
  return resolveActiveUserIdByName(ctx, ownerName);
}

async function ensureUniqueOrganizationName(
  ctx: MutationCtx,
  name: string,
  excludeOrganizationId?: Id<"crm_organizations">,
) {
  const existing = await ctx.db
    .query("crm_organizations")
    .withIndex("by_name", (builder: any) => builder.eq("name", name))
    .unique();

  if (existing && existing._id !== excludeOrganizationId) {
    throw new ConvexError("An organization with that name already exists.");
  }
}

function assertOrganizationEditable(organization: Doc<"crm_organizations">) {
  if (isRecordArchived(organization)) {
    throw new ConvexError("Restore this organization before editing it.");
  }
}

async function setOrganizationRecordsArchived(
  ctx: MutationCtx,
  actor: Doc<"users">,
  organizationIds: Id<"crm_organizations">[],
  archived: boolean,
) {
  const batch = uniqueArchiveBatch(organizationIds);
  if (batch.error) throw new ConvexError(batch.error);
  const organizations = (await Promise.all(batch.ids.map((organizationId) => ctx.db.get(organizationId)))).filter(
    (organization): organization is Doc<"crm_organizations"> => organization !== null,
  );
  const ownershipActor = { id: actor._id, fullName: actor.fullName, username: actor.username };
  // Authorize every row before changing any of them.
  const blocked = organizations.filter(
    (organization) => !canActorArchiveRecord(actor.profileKey, isOrganizationOwnedByActor(ownershipActor, organization)),
  );
  if (blocked.length) {
    throw new ConvexError(
      ownershipRefusalMessage({
        noun: { singular: "organization", plural: "organizations" },
        archived,
        selectedCount: organizations.length,
        blocked: blocked.map((organization) => ({ label: organization.name, owner: organization.ownerName })),
      }),
    );
  }

  const now = new Date().toISOString();
  let affected = 0;
  let unchanged = 0;
  for (const organization of organizations) {
    if (isRecordArchived(organization) === archived) {
      unchanged += 1;
      continue;
    }
    await ctx.db.patch(organization._id, archivePatch(archived, actor._id, now));
    await appendOrganizationAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: archived ? "organization.archived" : "organization.restored",
      organizationId: organization._id,
      detail: `${archived ? "Archived" : "Restored"} organization ${organization.name}.`,
      data: { status: organization.status },
    });
    affected += 1;
  }
  return { affected, unchanged, forbidden: 0 };
}

function mapOrganization(document: Doc<"crm_organizations">) {
  return {
    id: document._id,
    name: document.name,
    type: document.type,
    status: document.status,
    location: document.location,
    region: document.region,
    website: document.website || null,
    phone: document.phone || null,
    email: document.email || null,
    sizeLabel: document.sizeLabel || null,
    learnerCount: document.learnerCount,
    gradeBands: document.gradeBands,
    currentSolutions: document.currentSolutions,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    notes: document.notes || null,
    lastContactAt: document.lastContactAt || null,
    nextFollowUpAt: document.nextFollowUpAt || null,
    contactName: document.contactName || null,
    dealsCount: document.dealsCount ?? 0,
    openDeals: document.openDeals ?? 0,
    touchpoints: document.touchpoints ?? 0,
    totalValueZar: document.totalValueZar ?? 0,
    industry: document.industry || null,
    city: document.city || null,
    employeeBand: document.employeeBand || null,
    terms: document.terms ?? null,
    archivedAt: document.archivedAt ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function matchingOrganizations(
  organizations: Doc<"crm_organizations">[],
  contacts: Doc<"crm_contacts">[],
  filters: {
    search: string;
    // Any of these regions (case-insensitive); empty = every region.
    regions: readonly string[];
    type: string;
    status: string;
    ownerName: string;
    archiveScope?: ArchiveScope;
  },
  sort?: unknown,
) {
  const contactOrganizationIds = filters.search
    ? new Set(
        contacts
          .filter((contact) => {
            const haystacks = [contact.fullName, contact.email, contact.phone, contact.whatsapp]
              .join(" ")
              .toLowerCase();
            return haystacks.includes(filters.search) && contact.organizationId;
          })
          .map((contact) => contact.organizationId),
      )
    : null;

  const matches = organizations
    .filter((organization) => matchesArchiveScope(organization, filters.archiveScope))
    .filter((organization) => matchesAnyRegion(organization.region, filters.regions))
    .filter((organization) => (filters.type ? organization.type === filters.type : true))
    .filter((organization) => (filters.status ? organization.status === filters.status : true))
    .filter((organization) => (filters.ownerName ? organization.ownerName === filters.ownerName : true))
    .filter((organization) => {
      if (!filters.search) return true;
      const organizationText = [
        organization.name,
        organization.location,
        organization.region,
        organization.website,
        organization.phone,
        organization.email,
        organization.contactName,
        organization.industry,
        organization.city,
        organization.employeeBand,
      ]
        .join(" ")
        .toLowerCase();
      return organizationText.includes(filters.search) || contactOrganizationIds?.has(organization._id);
    });
  // Untrusted sort input falls back to Recently updated; ties stay deterministic for pagination.
  return sortRecords(
    matches,
    normalizeListSort(sort, ORGANIZATION_SORT_OPTIONS, DEFAULT_ORGANIZATION_SORT),
    ORGANIZATION_SORT_OPTIONS,
    ORGANIZATION_SORT_ACCESSORS,
  );
}

const listSortValidator = v.optional(
  v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
);

async function appendOrganizationAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    organizationId: Id<"crm_organizations">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "organization",
    aggregateId: input.organizationId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "organizations" },
  });
}

export const listOrganizations = query({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    pageSize: v.optional(organizationPageSizeValidator),
    search: v.optional(v.string()),
    region: v.optional(v.string()),
    regions: v.optional(v.array(v.string())),
    type: v.optional(v.string()),
    status: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    archiveScope: v.optional(v.string()),
    sort: listSortValidator,
  },
  handler: async (ctx, args) => {
    await requireOrganizationViewer(ctx);

    const search = args.search?.trim().toLowerCase() ?? "";
    const regions = pickedRegions(args.region, args.regions);
    const type = args.type?.trim() ?? "";
    const status = args.status?.trim() ?? "";
    const ownerName = args.ownerName?.trim() ?? "";
    const pageSize = args.pageSize ?? 100;

    const [organizations, contacts] = await Promise.all([
      ctx.db.query("crm_organizations").collect(),
      search ? ctx.db.query("crm_contacts").collect() : Promise.resolve([]),
    ]);

    const filtered = matchingOrganizations(organizations, contacts, {
      search,
      regions,
      type,
      status,
      ownerName,
      archiveScope: normalizeArchiveScope(args.archiveScope),
    }, args.sort);
    const activeOrganizations = organizations.filter((organization) => !isRecordArchived(organization));

    const parsedOffset = args.cursor ? Number.parseInt(args.cursor, 10) : 0;
    const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
    const page = filtered.slice(offset, offset + pageSize);
    const nextOffset = offset + page.length;

    return {
      organizations: page.map(mapOrganization),
      totalCount: filtered.length,
      continueCursor: String(nextOffset),
      isDone: nextOffset >= filtered.length,
      summary: {
        totalOrganizations: filtered.length,
        activeCustomers: filtered.filter((organization) => organization.status === "Active customer").length,
        engaged: filtered.filter((organization) => organization.status === "Engaged").length,
        atRisk: filtered.filter((organization) => organization.status === "At risk").length,
        totalLearners: filtered.reduce((sum, organization) => sum + organization.learnerCount, 0),
      },
      filters: {
        regions: distinctRegions(activeOrganizations.map((organization) => organization.region)),
        owners: Array.from(new Set(activeOrganizations.map((organization) => organization.ownerName))).sort((a, b) =>
          a.localeCompare(b),
        ),
        types: [...organizationTypes],
        statuses: [...organizationStatuses],
      },
    };
  },
});

function savedViewOrganizationFilters(view: Doc<"crm_saved_views">) {
  const value = (column: string) => filterValue(view, column) ?? "";
  return {
    search: view.searchText.trim().toLowerCase(),
    regions: pickedRegions(null, filterValues(view, "region")),
    type: value("type"),
    status: value("status"),
    ownerName: value("ownerName"),
    archiveScope: normalizeArchiveScope(view.options.archiveScope),
  };
}

// Reactive counts for All Organizations (active scope) and each saved Organization view of the viewer,
// computed with the same filter logic as listOrganizations.
export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireOrganizationViewer(ctx);
    const [views, organizations] = await Promise.all([
      listUserModuleViews(ctx, viewer._id, "organizations"),
      ctx.db.query("crm_organizations").collect(),
    ]);
    const contacts = views.some((view) => view.searchText.trim())
      ? await ctx.db.query("crm_contacts").collect()
      : [];
    return {
      total: organizations.filter((organization) => !isRecordArchived(organization)).length,
      views: views.map((view) => ({
        viewId: view._id,
        total: matchingOrganizations(organizations, contacts, savedViewOrganizationFilters(view)).length,
      })),
    };
  },
});

export const listOrganizationIds = query({
  args: {
    search: v.optional(v.string()),
    region: v.optional(v.string()),
    regions: v.optional(v.array(v.string())),
    type: v.optional(v.string()),
    status: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    archiveScope: v.optional(v.string()),
    sort: listSortValidator,
  },
  handler: async (ctx, args) => {
    await requireOrganizationViewer(ctx);
    const search = args.search?.trim().toLowerCase() ?? "";
    const [organizations, contacts] = await Promise.all([
      ctx.db.query("crm_organizations").collect(),
      search ? ctx.db.query("crm_contacts").collect() : Promise.resolve([]),
    ]);
    const matches = matchingOrganizations(organizations, contacts, {
      search,
      regions: pickedRegions(args.region, args.regions),
      type: args.type?.trim() ?? "",
      status: args.status?.trim() ?? "",
      ownerName: args.ownerName?.trim() ?? "",
      archiveScope: normalizeArchiveScope(args.archiveScope),
    }, args.sort);
    return { organizationIds: matches.map((organization) => organization._id), total: matches.length };
  },
});

export const listAssignableOrganizationOwners = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireOrganizationAssigner(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("by_status", (builder) => builder.eq("status", "active"))
      .collect();

    return users
      .filter(isAssignableOrganizationOwner)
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

export const getOrganizationDetail = query({
  args: {
    organizationId: v.id("crm_organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrganizationViewer(ctx);

    const organization = await ctx.db.get(args.organizationId);
    if (!organization) {
      return null;
    }

    const [contacts, demos, deals, decisionProcess] = await Promise.all([
      ctx.db
        .query("crm_contacts")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .collect(),
      ctx.db
        .query("crm_demos")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .collect(),
      ctx.db
        .query("crm_deals")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .collect(),
      ctx.db
        .query("crm_organization_decision_processes")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .unique(),
    ]);

    return {
      organization: mapOrganization(organization),
      contacts: contacts
        .sort((left, right) => Number(right.isPrimaryForOrganization) - Number(left.isPrimaryForOrganization))
        .map((contact) => ({
          id: contact._id,
          firstName: contact.firstName || null,
          lastName: contact.lastName || null,
          fullName: contact.fullName,
          title: contact.title || null,
          position: contact.position,
          decisionRole: contact.decisionRole || null,
          influenceLevel: contact.influenceLevel || null,
          isPrimaryForOrganization: contact.isPrimaryForOrganization,
          email: contact.email || null,
          phone: contact.phone || null,
          mobile: contact.mobile || null,
        })),
      demos: demos
        .sort((left, right) =>
          `${right.scheduledDate} ${right.scheduledTime}`.localeCompare(
            `${left.scheduledDate} ${left.scheduledTime}`,
          ),
        )
        .map((demo) => ({
          id: demo._id,
          scheduledDate: demo.scheduledDate,
          scheduledTime: demo.scheduledTime,
          type: demo.type,
          status: demo.status,
          productLabel: demo.productLabel,
          nextAction: demo.nextAction || null,
        })),
      deals: deals
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .map((deal) => ({
          id: deal._id,
          name: deal.name,
          stage: deal.stage,
          status: deal.status,
          value: deal.value,
          probability: deal.probability,
          closeDate: deal.closeDate,
        })),
      decisionProcess: decisionProcess
        ? {
            id: decisionProcess._id,
            initiator: decisionProcess.initiator,
            evaluator: decisionProcess.evaluator,
            budgetOwner: decisionProcess.budgetOwner,
            signOff: decisionProcess.signOff,
            influencer: decisionProcess.influencer,
            process: decisionProcess.process,
            expectedDecisionAt: decisionProcess.expectedDecisionAt || null,
            risks: decisionProcess.risks || null,
          }
        : null,
    };
  },
});

export const getOrganizationActivityHistory = query({
  args: { organizationId: v.id("crm_organizations") },
  handler: async (ctx, args) => {
    await requireOrganizationViewer(ctx);
    const entries = await ctx.db
      .query("crm_organization_activity_entries")
      .withIndex("by_organization_createdAt", (index) => index.eq("organizationId", args.organizationId))
      .order("desc")
      .collect();
    const visible = entries.slice(0, 100);
    const totals = visible.reduce(
      (sum, entry) => ({
        callsMade: sum.callsMade + entry.callsMade,
        demosBooked: sum.demosBooked + entry.demosBooked,
        demosGiven: sum.demosGiven + entry.demosGiven,
      }),
      { callsMade: 0, demosBooked: 0, demosGiven: 0 },
    );
    return {
      totals,
      entries: visible.map((entry) => ({ ...entry, id: entry._id })),
      totalEntries: entries.length,
      hasMore: entries.length > 100,
    };
  },
});

type OrganizationActivityInput = {
  organizationId: Id<"crm_organizations">;
  contactId?: Id<"crm_contacts">;
  callsMade: number;
  demosGiven: number;
  note: string;
  demoBooking?: { scheduledDate: string; scheduledTime: string; type: string; productLabel: string };
};

export const logOrganizationActivity = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    // Calls are logged with the Add Call button (`addOrganizationCall`); older open tabs may still send a count.
    callsMade: v.optional(v.number()),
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
  handler: (ctx, args) => logOrganizationActivityEntry(ctx, { ...args, callsMade: args.callsMade ?? 0 }, "organization-detail"),
});

/** Organization pop-up "Add Call": one call per press, recorded like any logged organization call. */
export const addOrganizationCall = mutation({
  args: { organizationId: v.id("crm_organizations"), contactId: v.optional(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    const result = await logOrganizationActivityEntry(
      ctx,
      { ...args, callsMade: 1, demosGiven: 0, note: "" },
      "organization-call-button",
    );
    return { activityDate: result.activityDate, callsToday: result.callsToday };
  },
});

async function logOrganizationActivityEntry(ctx: MutationCtx, args: OrganizationActivityInput, source: string) {
  {
    const viewer = await requireOrganizationEditor(ctx);
    const organization = await ctx.db.get(args.organizationId);
    if (!organization) throw new ConvexError("Organization not found.");
    assertOrganizationEditable(organization);
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.organizationId !== args.organizationId) {
      throw new ConvexError("The selected contact does not belong to this organization.");
    }
    const callsMade = validateActivityCounter(args.callsMade, "Calls made");
    const demosGiven = validateActivityCounter(args.demosGiven, "Demos given");
    const note = args.note.trim();
    if (args.note.length > MAX_ORGANIZATION_ACTIVITY_NOTE_LENGTH) {
      throw new ConvexError("Notes must be 10,000 characters or fewer.");
    }
    if (!callsMade && !demosGiven && !args.demoBooking && !note) {
      throw new ConvexError("Enter activity, book a demo, or add a note before saving.");
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = dateKeyInTimeZone(now, timeZone);
    let scheduledDemoId: Id<"crm_demos"> | undefined;
    let demoSchedule: ReturnType<typeof getDemoTiming> | undefined;
    if (args.demoBooking) {
      await requireDemoEditor(ctx);
      const type = normalizeDemoType(args.demoBooking.type, true);
      const productLabel = normalizeRequiredText(args.demoBooking.productLabel, "Product");
      demoSchedule = getDemoTiming(
        args.demoBooking.scheduledDate,
        args.demoBooking.scheduledTime,
        timeZone,
        { requireFuture: true, now },
      );
      scheduledDemoId = await ctx.db.insert("crm_demos", {
        organizationId: args.organizationId,
        contactId: contact?._id,
        salespersonUserId: viewer._id,
        salespersonName: viewer.fullName,
        ...demoSchedule,
        type,
        productLabel,
        attendees: contact ? [contact.fullName] : [],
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
    }

    const demosBooked = scheduledDemoId ? 1 : 0;
    const existingLog = await ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) =>
        index.eq("userId", viewer._id).eq("activityDate", activityDate),
      )
      .first();
    const totals = {
      callsMade: (existingLog?.callsMade ?? 0) + callsMade,
      demosBooked: (existingLog?.demosBooked ?? 0) + demosBooked,
      demosGiven: (existingLog?.demosGiven ?? 0) + demosGiven,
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
    const touchpointDelta = callsMade + demosGiven + demosBooked || (note ? 1 : 0);
    await ctx.db.patch(args.organizationId, {
      touchpoints: (organization.touchpoints ?? 0) + touchpointDelta,
      lastContactAt: nowIso,
      updatedAt: nowIso,
      updatedByUserId: viewer._id,
    });
    if (contact) {
      await ctx.db.patch(contact._id, {
        lastActivityAt: nowIso,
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
      detail: `${viewer.fullName} logged activity for organization ${organization.name}.`,
      data: {
        organizationId: args.organizationId,
        contactId: contact?._id ?? null,
        callsMade,
        demosBooked,
        demosGiven,
      },
      metadata: { source },
    });
    const id = await ctx.db.insert("crm_organization_activity_entries", {
      organizationId: args.organizationId,
      contactId: contact?._id,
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
    return {
      id,
      activityDate,
      userName: viewer.fullName,
      scheduledDemoId: scheduledDemoId ?? null,
      callsToday: totals.callsMade,
    };
  }
}

/**
 * Data fix: takes the calls off organization activity entries that were logged by mistake (the user's
 * daily calls and the organization's touchpoints go down with them). An entry left with nothing is deleted.
 */
export const correctOrganizationActivityCalls = internalMutation({
  args: { entryIds: v.array(v.id("crm_organization_activity_entries")) },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    const results = [];
    for (const entryId of args.entryIds) {
      const entry = await ctx.db.get(entryId);
      if (!entry || !entry.callsMade) {
        results.push({ entryId, changed: false });
        continue;
      }
      const calls = entry.callsMade;
      const demos = (entry.demosGiven ?? 0) + (entry.demosBooked ?? 0);
      const log = await ctx.db
        .query("crm_activity_logs")
        .withIndex("by_user_date", (index) => index.eq("userId", entry.userId).eq("activityDate", entry.activityDate))
        .first();
      if (log) {
        await ctx.db.patch(log._id, { callsMade: Math.max(0, (log.callsMade ?? 0) - calls), updatedAt: now });
      }
      const organization = await ctx.db.get(entry.organizationId);
      const touchpointsBefore = calls + demos || (entry.note ? 1 : 0);
      const touchpointsAfter = demos || (entry.note ? 1 : 0);
      if (organization) {
        await ctx.db.patch(organization._id, {
          touchpoints: Math.max(0, (organization.touchpoints ?? 0) - (touchpointsBefore - touchpointsAfter)),
        });
      }
      const empty = !entry.note && !demos && !entry.scheduledDemoId;
      if (empty) await ctx.db.delete(entryId);
      else await ctx.db.patch(entryId, { callsMade: 0 });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: null,
        actorDisplayName: "System correction",
        eventType: "activity.updated",
        aggregateType: "activity",
        aggregateId: log?._id ?? String(entryId),
        detail: `Removed ${calls} call(s) logged by mistake on organization ${organization?.name ?? entry.organizationId} (${entry.activityDate}).`,
        data: {
          organizationActivityEntryId: entryId,
          organizationId: entry.organizationId,
          userId: entry.userId,
          activityDate: entry.activityDate,
          callsRemoved: calls,
          entryDeleted: empty,
        },
        metadata: { source: "call-correction" },
      });
      results.push({ entryId, changed: true, callsRemoved: calls, entryDeleted: empty });
    }
    return results;
  },
});

export const prepareOrganizationEmail = internalMutation({
  args: {
    actorUserId: v.id("users"),
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
  },
  handler: async (ctx, args) => {
    const viewer = await ctx.db.get(args.actorUserId);
    if (
      !viewer ||
      viewer.status !== "active" ||
      !canAccessOrganizationManagementModule(viewer.profileKey, "organizations", "edit")
    ) {
      throw new ConvexError("You do not have permission to email organizations.");
    }
    const organization = await ctx.db.get(args.organizationId);
    if (!organization) throw new ConvexError("Organization not found.");
    assertOrganizationEditable(organization);
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.organizationId !== organization._id)
      throw new ConvexError("The selected contact does not belong to this organization.");
    if (contact?.emailOptOut) throw new ConvexError("This contact has opted out of email.");
    const recipientEmail = normalizeForecastRecipientEmail(contact?.email || organization.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail))
      throw new ConvexError("Add a valid email address before sending.");
    const suppression = await ctx.db
      .query("crm_forecast_email_suppressions")
      .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
      .unique();
    if (suppression) throw new ConvexError(suppressionReasonLabel(suppression.reason));
    const sender = await requireUserEmailSender(ctx, viewer);
    return {
      recipientEmail,
      actorName: externalDisplayName(viewer),
      recipientName: contact?.fullName || organization.name || "",
      targetLabel: organization.name || "",
      senderEmail: sender.senderEmail,
      from: sender.from,
    };
  },
});

export const recordOrganizationEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    recipientEmail: v.string(),
    subject: v.string(),
    providerEmailId: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await ctx.db.get(args.actorUserId);
    if (
      !viewer ||
      viewer.status !== "active" ||
      !canAccessOrganizationManagementModule(viewer.profileKey, "organizations", "edit")
    )
      throw new ConvexError("You do not have permission to email organizations.");
    const organization = await ctx.db.get(args.organizationId);
    if (!organization) throw new ConvexError("Organization not found.");
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.organizationId !== organization._id) {
      throw new ConvexError("The selected contact does not belong to this organization.");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(args.organizationId, {
      lastContactAt: now,
      touchpoints: (organization.touchpoints ?? 0) + 1,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    if (contact) {
      await ctx.db.patch(contact._id, {
        lastActivityAt: now,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "organization.email_sent",
      aggregateType: "organization",
      aggregateId: args.organizationId,
      detail: `Email sent to ${args.recipientEmail} for ${organization.name}.`,
      data: {
        contactId: args.contactId ?? null,
        recipientEmail: args.recipientEmail,
        subject: args.subject,
        providerEmailId: args.providerEmailId,
        senderEmail: args.senderEmail,
      },
      metadata: { source: "organization-email" },
    });
  },
});

export const listOrganizationOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireOrganizationViewer(ctx);
    const organizations = await ctx.db.query("crm_organizations").collect();
    return organizations
      .filter((organization) => !isRecordArchived(organization))
      .map((organization) => ({
        id: organization._id,
        name: organization.name,
        ownerName: organization.ownerName,
        status: organization.status,
        region: organization.region,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  },
});

export const createOrganization = mutation({
  args: {
    name: v.string(),
    type: v.optional(v.string()),
    status: v.optional(v.string()),
    location: v.string(),
    region: v.string(),
    website: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    sizeLabel: v.optional(v.string()),
    learnerCount: v.optional(v.number()),
    gradeBands: v.optional(v.array(v.string())),
    currentSolutions: v.optional(v.array(v.string())),
    ownerName: v.optional(v.string()),
    ownerUserId: v.optional(v.id("users")),
    notes: v.optional(v.string()),
    lastContactAt: v.optional(v.string()),
    nextFollowUpAt: v.optional(v.string()),
    contactName: v.optional(v.string()),
    dealsCount: v.optional(v.number()),
    openDeals: v.optional(v.number()),
    touchpoints: v.optional(v.number()),
    totalValueZar: v.optional(v.number()),
    industry: v.optional(v.string()),
    city: v.optional(v.string()),
    employeeBand: v.optional(v.string()),
    terms: v.optional(organizationTermValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationEditor(ctx);
    const now = new Date().toISOString();
    const name = normalizeRequiredText(args.name, "Organization name");

    await ensureUniqueOrganizationName(ctx, name);

    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
    });

    const id = await ctx.db.insert("crm_organizations", {
      name,
      type: normalizeOrganizationType(args.type),
      status: normalizeOrganizationStatus(args.status),
      location: normalizeRequiredText(args.location, "Location"),
      region: normalizeRequiredText(args.region, "Region"),
      website: normalizeOptionalText(args.website),
      phone: normalizeOptionalText(args.phone),
      email: normalizeOptionalText(args.email),
      sizeLabel: normalizeOptionalText(args.sizeLabel),
      learnerCount: normalizeLearnerCount(args.learnerCount),
      gradeBands: normalizeOptionalStringArray(args.gradeBands),
      currentSolutions: normalizeOptionalStringArray(args.currentSolutions),
      ownerUserId: owner.ownerUserId,
      ownerName: owner.ownerName,
      notes: normalizeOptionalText(args.notes),
      lastContactAt: normalizeOptionalText(args.lastContactAt),
      nextFollowUpAt: normalizeOptionalText(args.nextFollowUpAt),
      contactName: normalizeOptionalText(args.contactName),
      dealsCount: normalizeNonNegativeNumber(args.dealsCount),
      openDeals: normalizeNonNegativeNumber(args.openDeals),
      touchpoints: normalizeNonNegativeNumber(args.touchpoints),
      totalValueZar: normalizeNonNegativeNumber(args.totalValueZar),
      industry: normalizeOptionalText(args.industry),
      city: normalizeOptionalText(args.city),
      employeeBand: normalizeOptionalText(args.employeeBand),
      terms: normalizeOrganizationTerm(args.terms),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    const created = await ctx.db.get(id);
    if (!created) {
      throw new Error("Failed to load newly created organization.");
    }

    await appendOrganizationAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "organization.created",
      organizationId: id,
      detail: `Created organization ${created.name}.`,
      data: {
        status: created.status,
        ownerName: created.ownerName,
      },
    });

    return { organization: mapOrganization(created) };
  },
});

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireOrganizationEditor(ctx);
    const now = new Date().toISOString();

    const [
      existingOrganizations,
      existingContactsForBootstrap,
      existingDecisionProcessesForBootstrap,
      existingTasksForBootstrap,
      existingDemosForBootstrap,
      existingCalendarEventsForBootstrap,
    ] = await Promise.all([
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_organization_decision_processes").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_calendar_events").collect(),
    ]);

    if (
      existingOrganizations.length > 0 ||
      existingContactsForBootstrap.length > 0 ||
      existingDecisionProcessesForBootstrap.length > 0 ||
      existingTasksForBootstrap.length > 0 ||
      existingDemosForBootstrap.length > 0 ||
      existingCalendarEventsForBootstrap.length > 0
    ) {
      return {
        seeded: false,
        skipped: true,
        reason: "Organization-management seed data already exists.",
        createdOrganizations: 0,
        createdContacts: 0,
        createdDecisionProcesses: 0,
        createdTasks: 0,
        createdDemos: 0,
        createdCalendarEvents: 0,
      };
    }

    const organizationIdsByLegacyId = new Map<string, Id<"crm_organizations">>();
    const organizationIdsByName = new Map<string, Id<"crm_organizations">>();
    let createdOrganizations = 0;

    for (const existing of existingOrganizations) {
      organizationIdsByName.set(normalizeMatchText(existing.name), existing._id);
    }

    for (const organization of organizationSeedRecords) {
      const normalizedName = normalizeMatchText(organization.name);
      let organizationId = organizationIdsByName.get(normalizedName) ?? null;

      if (!organizationId) {
        const ownerUserId = await resolveOwnerUserIdByName(ctx, organization.owner);
        organizationId = await ctx.db.insert("crm_organizations", {
          name: organization.name,
          type: normalizeOrganizationType(organization.type),
          status: normalizeOrganizationStatus(organization.status),
          location: organization.location,
          region: organization.region,
          website: organization.website,
          phone: organization.phone,
          email: organization.email,
          sizeLabel: organization.size,
          learnerCount: organization.learners,
          gradeBands: organization.grades,
          currentSolutions: organization.currentSolutions,
          ownerUserId: ownerUserId ?? undefined,
          ownerName: organization.owner,
          notes: organization.notes,
          lastContactAt: organization.lastContacted,
          nextFollowUpAt: organization.nextFollowUp,
          createdAt: now,
          updatedAt: now,
          createdByUserId: actor._id,
          updatedByUserId: actor._id,
        });
        organizationIdsByName.set(normalizedName, organizationId);
        createdOrganizations += 1;
      }

      organizationIdsByLegacyId.set(organization.id, organizationId);
    }

    const contacts = existingContactsForBootstrap;
    const contactIdsByEmail = new Map<string, Id<"crm_contacts">>();
    for (const contact of contacts) {
      if (contact.email) {
        contactIdsByEmail.set(contact.email.trim().toLowerCase(), contact._id);
      }
    }

    let createdContacts = 0;
    for (const contact of organizationContactSeedRecords) {
      const legacyOrganization = findSeedOrganizationByLegacyId(contact.organizationId);
      const organizationId =
        organizationIdsByLegacyId.get(contact.organizationId) ??
        (legacyOrganization
          ? (organizationIdsByName.get(normalizeMatchText(legacyOrganization.name)) ?? null)
          : null);
      if (!organizationId) {
        continue;
      }

      const normalizedEmail = contact.email.trim().toLowerCase();
      if (normalizedEmail && contactIdsByEmail.has(normalizedEmail)) {
        continue;
      }

      const ownerName = legacyOrganization?.owner ?? actor.fullName;
      const ownerUserId = await resolveOwnerUserIdByName(ctx, ownerName);
      const contactId = await ctx.db.insert("crm_contacts", {
        fullName: contact.name,
        contactRole: "Organization stakeholder",
        title: "",
        position: requireEnumValue(contact.position, contactPositions, "Contact position"),
        department: contact.department,
        email: contact.email,
        phone: contact.phone,
        whatsapp: contact.whatsapp,
        preferredCommunicationMethod: requireEnumValue(
          contact.prefComm,
          preferredCommunicationMethods,
          "Preferred communication method",
        ),
        relationshipStrength: contact.primary ? "Champion" : "Warm",
        organizationId,
        ownerUserId: ownerUserId ?? undefined,
        ownerName,
        decisionRole: requireEnumValue(contact.decisionRole, decisionRoles, "Decision role"),
        influenceLevel: requireEnumValue(contact.influence, influenceLevels, "Influence level"),
        isPrimaryForOrganization: contact.primary,
        notes: contact.notes,
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      if (normalizedEmail) {
        contactIdsByEmail.set(normalizedEmail, contactId);
      }
      createdContacts += 1;
    }

    const existingDecisionProcesses = existingDecisionProcessesForBootstrap;
    const seededDecisionProcessOrganizationIds = new Set(
      existingDecisionProcesses.map((record) => record.organizationId),
    );
    let createdDecisionProcesses = 0;

    for (const [legacyOrganizationId, process] of Object.entries(decisionProcessSeedRecords)) {
      const organizationId = organizationIdsByLegacyId.get(legacyOrganizationId);
      if (!organizationId || seededDecisionProcessOrganizationIds.has(organizationId)) {
        continue;
      }

      await ctx.db.insert("crm_organization_decision_processes", {
        organizationId,
        initiator: process.initiator,
        evaluator: process.evaluator,
        budgetOwner: process.budgetOwner,
        signOff: process.signOff,
        influencer: process.influencer,
        process: process.process,
        expectedDecisionAt: process.expectedDate,
        risks: process.risks,
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      seededDecisionProcessOrganizationIds.add(organizationId);
      createdDecisionProcesses += 1;
    }

    const existingTaskKeys = new Set(
      existingTasksForBootstrap.map((task) => `${task.title}::${task.ownerName}`),
    );
    let createdTasks = 0;

    for (const task of taskSeedRecords) {
      const key = `${task.title}::${task.owner}`;
      if (existingTaskKeys.has(key)) {
        continue;
      }

      const linkedOrganizationId = findOrganizationIdByName(
        organizationSeedRecords
          .map((organization) => ({
            id: organizationIdsByLegacyId.get(organization.id) ?? "",
            name: organization.name,
          }))
          .filter((organization) => organization.id),
        task.related,
      );
      const ownerUserId = await resolveOwnerUserIdByName(ctx, task.owner);
      const linkedEntityType = linkedOrganizationId ? "organization" : "internal";

      await ctx.db.insert("crm_tasks", {
        title: task.title,
        description: task.description,
        type: requireEnumValue(task.type, taskTypes, "Task type"),
        status: requireEnumValue(task.status, taskStatuses, "Task status"),
        priority: requireEnumValue(task.priority, taskPriorities, "Task priority"),
        dueDate: task.due,
        reminderAt: parseReminderAt(task.reminder),
        ownerUserId: ownerUserId ?? undefined,
        ownerName: task.owner,
        linkedEntityType,
        linkedEntityId: linkedOrganizationId ?? "",
        linkedEntityLabel: task.related,
        isRecurring: task.recurring,
        recurrenceRule: task.recurring ? "weekly" : "",
        completedAt: task.status === "Done" ? now : "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      existingTaskKeys.add(key);
      createdTasks += 1;
    }

    const existingContactsAfterSeed = await ctx.db.query("crm_contacts").collect();
    const contactLookup = existingContactsAfterSeed.map((contact) => ({
      id: contact._id,
      fullName: contact.fullName,
      organizationId: contact.organizationId ?? null,
    }));
    const existingDemoKeys = new Set(
      existingDemosForBootstrap.map(
        (demo) =>
          `${demo.organizationId}::${demo.scheduledDate}::${demo.scheduledTime}::${demo.productLabel}`,
      ),
    );
    let createdDemos = 0;

    for (const demo of demoSeedRecords) {
      const organizationId = findOrganizationIdByName(
        organizationSeedRecords
          .map((organization) => ({
            id: organizationIdsByLegacyId.get(organization.id) ?? "",
            name: organization.name,
          }))
          .filter((organization) => organization.id),
        demo.organization,
      );
      if (!organizationId) {
        continue;
      }

      const key = `${organizationId}::${demo.date}::${demo.time}::${demo.product}`;
      if (existingDemoKeys.has(key)) {
        continue;
      }

      const salespersonUserId = await resolveOwnerUserIdByName(ctx, demo.salesperson);
      const contactId = findContactIdByName(contactLookup, demo.contact, organizationId);
      await ctx.db.insert("crm_demos", {
        organizationId: organizationId as Id<"crm_organizations">,
        contactId: (contactId as Id<"crm_contacts"> | null) ?? undefined,
        salespersonUserId: salespersonUserId ?? undefined,
        salespersonName: demo.salesperson,
        scheduledDate: demo.date,
        scheduledTime: demo.time,
        type: requireEnumValue(demo.type, demoTypes, "Demo type"),
        productLabel: demo.product,
        attendees: demo.attendees,
        status: requireEnumValue(demo.status, demoStatuses, "Demo status"),
        outcome:
          demo.outcome === "—" ? "" : requireEnumValue(demo.outcome, demoOutcomes, "Demo outcome"),
        notes: demo.notes,
        nextAction: demo.nextAction,
        followUpDate: demo.followUp,
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      existingDemoKeys.add(key);
      createdDemos += 1;
    }

    const existingCalendarKeys = new Set(
      existingCalendarEventsForBootstrap.map(
        (event) => `${event.title}::${event.startAt}::${event.ownerName}`,
      ),
    );
    let createdCalendarEvents = 0;

    for (const meeting of meetingSeedRecords) {
      const startAt = toIsoDateTime(meeting.date, meeting.time);
      const key = `${meeting.title}::${startAt}::${meeting.owner}`;
      if (existingCalendarKeys.has(key)) {
        continue;
      }

      const ownerUserId = await resolveOwnerUserIdByName(ctx, meeting.owner);
      const endAt = addMinutesToIso(startAt, durationToMinutes(meeting.duration));
      await ctx.db.insert("crm_calendar_events", {
        title: meeting.title,
        startAt,
        endAt,
        ownerUserId: ownerUserId ?? undefined,
        ownerName: meeting.owner,
        attendeeLabel: meeting.with,
        sourceType: "meeting",
        sourceId: "",
        locationMode: "Unspecified",
        notes: "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      existingCalendarKeys.add(key);
      createdCalendarEvents += 1;
    }

    return {
      seeded:
        createdOrganizations +
          createdContacts +
          createdDecisionProcesses +
          createdTasks +
          createdDemos +
          createdCalendarEvents >
        0,
      createdOrganizations,
      createdContacts,
      createdDecisionProcesses,
      createdTasks,
      createdDemos,
      createdCalendarEvents,
    };
  },
});

export const importOrganizations = mutation({
  args: {
    rows: v.array(
      v.object({
        name: v.string(),
        type: v.string(),
        status: v.string(),
        location: v.string(),
        region: v.string(),
        website: v.string(),
        phone: v.string(),
        email: v.string(),
        sizeLabel: v.string(),
        learnerCount: v.number(),
        gradeBands: v.array(v.string()),
        currentSolutions: v.array(v.string()),
        ownerName: v.string(),
        notes: v.string(),
        lastContactAt: v.string(),
        nextFollowUpAt: v.string(),
        contactName: v.string(),
        dealsCount: v.number(),
        openDeals: v.number(),
        touchpoints: v.number(),
        totalValueZar: v.number(),
        industry: v.string(),
        city: v.string(),
        employeeBand: v.string(),
        terms: v.optional(organizationTermValidator),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationEditor(ctx);
    const ownerUsers = await listAssignableOwnerUsers(ctx);
    if (args.rows.length > 100) {
      throw new ConvexError("Organization imports are limited to 100 rows per batch.");
    }

    const now = new Date().toISOString();
    let created = 0;
    let skipped = 0;
    let updated = 0;
    let duplicates = 0;
    let conflicts = 0;
    const organizations = await ctx.db.query("crm_organizations").collect();
    const organizationByName = new Map<string, Id<"crm_organizations"> | null>();
    const organizationByWebsite = new Map<string, Id<"crm_organizations"> | null>();
    const seenImportIdentities = new Set<string>();

    const addMatch = (
      map: Map<string, Id<"crm_organizations"> | null>,
      key: string,
      organizationId: Id<"crm_organizations">,
    ) => {
      if (!key) return;
      const current = map.get(key);
      if (current === null) return;
      map.set(key, current && current !== organizationId ? null : organizationId);
    };

    for (const organization of organizations) {
      addMatch(organizationByName, normalizeIdentityText(organization.name), organization._id);
      addMatch(organizationByWebsite, normalizeWebsiteHost(organization.website), organization._id);
    }

    for (const row of args.rows) {
      const name = normalizeOptionalText(row.name);
      if (!name) {
        skipped += 1;
        continue;
      }

      const nameKey = normalizeIdentityText(name);
      const website = normalizeOptionalText(row.website);
      const websiteKey = normalizeWebsiteHost(website);
      const importKeys = [`name:${nameKey}`, websiteKey ? `website:${websiteKey}` : ""].filter(
        Boolean,
      );
      if (importKeys.some((key) => seenImportIdentities.has(key))) {
        duplicates += 1;
        continue;
      }
      importKeys.forEach((key) => seenImportIdentities.add(key));

      const nameMatch = organizationByName.get(nameKey);
      const websiteMatch = websiteKey ? organizationByWebsite.get(websiteKey) : undefined;
      const hasAmbiguousMatch = nameMatch === null || websiteMatch === null;
      const hasConflictingMatch = Boolean(nameMatch && websiteMatch && nameMatch !== websiteMatch);
      if (hasAmbiguousMatch || hasConflictingMatch) {
        conflicts += 1;
        continue;
      }

      const existingId = websiteMatch || nameMatch || undefined;
      const existing = existingId ? await ctx.db.get(existingId) : null;
      if (existing) {
        // Existing organizations keep their owner; only an empty owner is filled from the file.
        const importedOwner = existing.ownerName
          ? null
          : resolveImportedOwner(ownerUsers, row.ownerName, actor);
        const nextOwnerName = importedOwner?.ownerName ?? existing.ownerName;
        const nextOwnerUserId = importedOwner?.ownerUserId ?? existing.ownerUserId;
        await ctx.db.patch(existing._id, {
          website: existing.website || website,
          sizeLabel:
            existing.sizeLabel ||
            normalizeOptionalText(row.sizeLabel) ||
            normalizeOptionalText(row.employeeBand),
          ownerUserId: nextOwnerUserId ?? undefined,
          ownerName: nextOwnerName,
          notes: existing.notes || normalizeOptionalText(row.notes),
          lastContactAt: existing.lastContactAt || normalizeOptionalText(row.lastContactAt),
          contactName: normalizeOptionalText(row.contactName),
          dealsCount: normalizeNonNegativeNumber(row.dealsCount),
          openDeals: normalizeNonNegativeNumber(row.openDeals),
          touchpoints: normalizeNonNegativeNumber(row.touchpoints),
          totalValueZar: normalizeNonNegativeNumber(row.totalValueZar),
          industry: normalizeOptionalText(row.industry),
          city: normalizeOptionalText(row.city),
          employeeBand: normalizeOptionalText(row.employeeBand),
          terms: existing.terms ?? normalizeOrganizationTerm(row.terms),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        await appendOrganizationAudit(ctx, {
          actorUserId: actor._id,
          actorDisplayName: actor.fullName,
          eventType: "organization.updated",
          organizationId: existing._id,
          detail: `Merged account data into organization ${existing.name}.`,
          data: { source: "accounts-import" },
        });
        updated += 1;
        continue;
      }

      const { ownerName, ownerUserId } = resolveImportedOwner(ownerUsers, row.ownerName, actor);

      const organizationId = await ctx.db.insert("crm_organizations", {
        name,
        type: normalizeOrganizationType(normalizeOptionalText(row.type) || undefined),
        status: normalizeOrganizationStatus(normalizeOptionalText(row.status) || undefined),
        location:
          normalizeOptionalText(row.location) || normalizeOptionalText(row.city) || "Unspecified",
        region: normalizeOptionalText(row.region) || "Unspecified",
        website,
        phone: normalizeOptionalText(row.phone),
        email: normalizeOptionalText(row.email),
        sizeLabel: normalizeOptionalText(row.sizeLabel) || normalizeOptionalText(row.employeeBand),
        learnerCount: normalizeLearnerCount(row.learnerCount),
        gradeBands: normalizeOptionalStringArray(row.gradeBands),
        currentSolutions: normalizeOptionalStringArray(row.currentSolutions),
        ownerUserId: ownerUserId ?? undefined,
        ownerName,
        notes: normalizeOptionalText(row.notes),
        lastContactAt: normalizeOptionalText(row.lastContactAt),
        nextFollowUpAt: normalizeOptionalText(row.nextFollowUpAt),
        contactName: normalizeOptionalText(row.contactName),
        dealsCount: normalizeNonNegativeNumber(row.dealsCount),
        openDeals: normalizeNonNegativeNumber(row.openDeals),
        touchpoints: normalizeNonNegativeNumber(row.touchpoints),
        totalValueZar: normalizeNonNegativeNumber(row.totalValueZar),
        industry: normalizeOptionalText(row.industry),
        city: normalizeOptionalText(row.city),
        employeeBand: normalizeOptionalText(row.employeeBand),
        terms: normalizeOrganizationTerm(row.terms),
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      addMatch(organizationByName, nameKey, organizationId);
      addMatch(organizationByWebsite, websiteKey, organizationId);
      await appendOrganizationAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "organization.created",
        organizationId,
        detail: `Imported account ${name} as an organization.`,
        data: { source: "accounts-import" },
      });

      created += 1;
    }

    return {
      created,
      updated,
      duplicates,
      skipped,
      conflicts,
      total: created + updated + duplicates + skipped + conflicts,
    };
  },
});

export const reconcileExistingOrganizationLinks = mutation({
  args: {},
  handler: async (ctx) => {
    await requireOrganizationEditor(ctx);
    const organizations = await ctx.db.query("crm_organizations").collect();
    const organizationOptions = organizations.map((organization) => ({ id: organization._id, name: organization.name }));
    let linkedLeads = 0;
    let linkedDeals = 0;
    let linkedQuotes = 0;
    let linkedInvoices = 0;

    for (const lead of await ctx.db.query("crm_leads").collect()) {
      if (lead.organizationId) {
        continue;
      }

      const organizationId = findOrganizationIdByName(organizationOptions, lead.company);
      if (!organizationId) {
        continue;
      }

      await ctx.db.patch(lead._id, {
        organizationId: organizationId as Id<"crm_organizations">,
        updatedAt: new Date().toISOString(),
      });
      linkedLeads += 1;
    }

    for (const deal of await ctx.db.query("crm_deals").collect()) {
      if (deal.organizationId) {
        continue;
      }

      const organizationId = findOrganizationIdByName(organizationOptions, deal.account);
      if (!organizationId) {
        continue;
      }

      await ctx.db.patch(deal._id, {
        organizationId: organizationId as Id<"crm_organizations">,
        updatedAt: new Date().toISOString(),
      });
      linkedDeals += 1;
    }

    for (const quote of await ctx.db.query("crm_quotes").collect()) {
      if (quote.organizationId) {
        continue;
      }

      const organizationId = findOrganizationIdByName(organizationOptions, quote.organizationName);
      if (!organizationId) {
        continue;
      }

      await ctx.db.patch(quote._id, {
        organizationId: organizationId as Id<"crm_organizations">,
        updatedAt: new Date().toISOString(),
      });
      linkedQuotes += 1;
    }

    for (const invoice of await ctx.db.query("crm_invoices").collect()) {
      if (invoice.organizationId) {
        continue;
      }

      const organizationId = findOrganizationIdByName(organizationOptions, invoice.organizationName);
      if (!organizationId) {
        continue;
      }

      await ctx.db.patch(invoice._id, {
        organizationId: organizationId as Id<"crm_organizations">,
        updatedAt: new Date().toISOString(),
      });
      linkedInvoices += 1;
    }

    return {
      linkedLeads,
      linkedDeals,
      linkedQuotes,
      linkedInvoices,
    };
  },
});

export const updateOrganization = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    name: v.string(),
    type: v.optional(v.string()),
    status: v.optional(v.string()),
    location: v.string(),
    region: v.string(),
    website: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    sizeLabel: v.optional(v.string()),
    learnerCount: v.optional(v.number()),
    gradeBands: v.optional(v.array(v.string())),
    currentSolutions: v.optional(v.array(v.string())),
    ownerName: v.optional(v.string()),
    ownerUserId: v.optional(v.id("users")),
    notes: v.optional(v.string()),
    lastContactAt: v.optional(v.string()),
    nextFollowUpAt: v.optional(v.string()),
    contactName: v.optional(v.string()),
    dealsCount: v.optional(v.number()),
    openDeals: v.optional(v.number()),
    touchpoints: v.optional(v.number()),
    totalValueZar: v.optional(v.number()),
    industry: v.optional(v.string()),
    city: v.optional(v.string()),
    employeeBand: v.optional(v.string()),
    terms: v.optional(organizationTermValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationEditor(ctx);
    const existing = await ctx.db.get(args.organizationId);
    if (!existing) {
      throw new ConvexError("Organization not found.");
    }
    assertOrganizationEditable(existing);

    const name = normalizeRequiredText(args.name, "Organization name");
    await ensureUniqueOrganizationName(ctx, name, args.organizationId);

    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
      existing: { ownerUserId: existing.ownerUserId, ownerName: existing.ownerName },
    });
    const nextStatus = normalizeOrganizationStatus(args.status);

    await ctx.db.patch(args.organizationId, {
      name,
      type: normalizeOrganizationType(args.type),
      status: nextStatus,
      location: normalizeRequiredText(args.location, "Location"),
      region: normalizeRequiredText(args.region, "Region"),
      website: normalizeOptionalText(args.website),
      phone: normalizeOptionalText(args.phone),
      email: normalizeOptionalText(args.email),
      sizeLabel: normalizeOptionalText(args.sizeLabel),
      learnerCount: normalizeLearnerCount(args.learnerCount),
      gradeBands: normalizeOptionalStringArray(args.gradeBands),
      currentSolutions: normalizeOptionalStringArray(args.currentSolutions),
      ownerUserId: owner.ownerUserId,
      ownerName: owner.ownerName,
      notes: normalizeOptionalText(args.notes),
      lastContactAt: normalizeOptionalText(args.lastContactAt),
      nextFollowUpAt: normalizeOptionalText(args.nextFollowUpAt),
      contactName: normalizeOptionalText(args.contactName),
      dealsCount: normalizeNonNegativeNumber(args.dealsCount),
      openDeals: normalizeNonNegativeNumber(args.openDeals),
      touchpoints: normalizeNonNegativeNumber(args.touchpoints),
      totalValueZar: normalizeNonNegativeNumber(args.totalValueZar),
      industry: normalizeOptionalText(args.industry),
      city: normalizeOptionalText(args.city),
      employeeBand: normalizeOptionalText(args.employeeBand),
      terms: normalizeOrganizationTerm(args.terms),
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    const updated = await ctx.db.get(args.organizationId);
    if (!updated) {
      throw new Error("Failed to load updated organization.");
    }

    await appendOrganizationAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "organization.updated",
      organizationId: args.organizationId,
      detail: `Updated organization ${updated.name}.`,
      data: {
        previousStatus: existing.status,
        nextStatus: updated.status,
        previousOwnerName: existing.ownerName,
        nextOwnerName: updated.ownerName,
      },
    });

    return { organization: mapOrganization(updated) };
  },
});

// Archive is independent of status: archived organizations keep their status and can be restored.
export const archiveOrganization = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationEditor(ctx);
    const existing = await ctx.db.get(args.organizationId);
    if (!existing) {
      throw new ConvexError("Organization not found.");
    }
    await setOrganizationRecordsArchived(ctx, actor, [args.organizationId], true);
    const updated = await ctx.db.get(args.organizationId);
    if (!updated) {
      throw new Error("Failed to load archived organization.");
    }
    return { organization: mapOrganization(updated) };
  },
});

export const setOrganizationsArchived = mutation({
  args: {
    organizationIds: v.array(v.id("crm_organizations")),
    archived: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationEditor(ctx);
    return setOrganizationRecordsArchived(ctx, actor, args.organizationIds, args.archived);
  },
});

export const reassignOrganizations = mutation({
  args: {
    organizationIds: v.array(v.id("crm_organizations")),
    ownerUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationAssigner(ctx);
    const organizationIds = Array.from(new Set(args.organizationIds));
    if (organizationIds.length === 0) {
      throw new ConvexError("Select at least one organization to reassign.");
    }
    if (organizationIds.length > 100) {
      throw new ConvexError("Reassignment batches are limited to 100 organizations.");
    }

    const owner = await ctx.db.get(args.ownerUserId);
    if (!owner || !isAssignableOrganizationOwner(owner)) {
      throw new ConvexError("The selected organization owner is not active or cannot work with organizations.");
    }

    const now = new Date().toISOString();
    let reassigned = 0;
    let unchanged = 0;
    for (const organizationId of organizationIds) {
      const organization = await ctx.db.get(organizationId);
      if (!organization) continue;
      assertOrganizationEditable(organization);
      if (organization.ownerUserId === owner._id && organization.ownerName === owner.fullName) {
        unchanged += 1;
        continue;
      }

      const previousOwnerName = organization.ownerName;
      await ctx.db.patch(organizationId, {
        ownerUserId: owner._id,
        ownerName: owner.fullName,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
      await appendOrganizationAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "organization.reassigned",
        organizationId,
        detail: `Reassigned organization ${organization.name} from ${previousOwnerName} to ${owner.fullName}.`,
        data: {
          previousOwnerName,
          previousOwnerUserId: organization.ownerUserId ?? null,
          nextOwnerName: owner.fullName,
          nextOwnerUserId: owner._id,
        },
      });
      reassigned += 1;
    }

    return { reassigned, unchanged };
  },
});

// Bulk "Update field" for Organizations: owner (same rules as reassignment), status, or region.
// Applies one normalized bulk field update to the organizations; any throw rolls back the whole bulk update.
async function applyOrganizationFieldUpdate(
  ctx: MutationCtx,
  actor: Doc<"users">,
  organizationIds: readonly Id<"crm_organizations">[],
  update: NormalizedOrganizationBulkUpdate,
  now: string,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let owner: Doc<"users"> | null = null;
  if (update.field === "owner") {
    await requireOrganizationAssigner(ctx);
    const ownerId = ctx.db.normalizeId("users", update.value);
    owner = ownerId ? await ctx.db.get(ownerId) : null;
    if (!owner || !isAssignableOrganizationOwner(owner)) {
      throw new ConvexError("The selected organization owner is not active or cannot work with organizations.");
    }
  }

  for (const organizationId of organizationIds) {
    const organization = await ctx.db.get(organizationId);
    if (!organization || isRecordArchived(organization)) {
      outcomes.mark(organizationId, "skipped");
      continue;
    }
    if (owner) {
      if (organization.ownerUserId === owner._id && organization.ownerName === owner.fullName) {
        outcomes.mark(organizationId, "unchanged");
        continue;
      }
      await ctx.db.patch(organizationId, {
        ownerUserId: owner._id,
        ownerName: owner.fullName,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
      await appendOrganizationAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "organization.reassigned",
        organizationId,
        detail: `Reassigned organization ${organization.name} from ${organization.ownerName} to ${owner.fullName}.`,
        data: {
          bulk: true,
          previousOwnerName: organization.ownerName,
          previousOwnerUserId: organization.ownerUserId ?? null,
          nextOwnerName: owner.fullName,
          nextOwnerUserId: owner._id,
        },
      });
      outcomes.mark(organizationId, "changed");
      continue;
    }
    const field = update.field as Exclude<NormalizedOrganizationBulkUpdate["field"], "owner">;
    const previous = String(organization[field] ?? "");
    if (previous === update.value) {
      outcomes.mark(organizationId, "unchanged");
      continue;
    }
    const patch: Partial<Doc<"crm_organizations">> =
      field === "status"
        ? { status: update.value as OrganizationStatus }
        : field === "type"
          ? { type: update.value as OrganizationType }
          : field === "terms"
            ? { terms: normalizeOrganizationTerm(update.value) }
            : { [field]: update.value };
    await ctx.db.patch(organizationId, { ...patch, updatedAt: now, updatedByUserId: actor._id });
    await appendOrganizationAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "organization.updated",
      organizationId,
      detail: `Updated ${ORGANIZATION_BULK_UPDATE_LABELS[field].toLowerCase()} on organization ${organization.name}.`,
      data: { bulk: true, changedFields: [field], previousValue: previous, nextValue: update.value },
    });
    outcomes.mark(organizationId, "changed");
  }
  return outcomes;
}

// Bulk update: one or more column/value pairs applied to up to 100 Organizations in one transaction.
export const bulkUpdateOrganizationFields = mutation({
  args: {
    organizationIds: v.array(v.id("crm_organizations")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const actor = await requireOrganizationEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.organizationIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const updates = requested.updates.map((item): NormalizedOrganizationBulkUpdate => {
      const normalized = normalizeOrganizationBulkUpdate(item.field, item.value, {
        statuses: organizationStatuses,
        types: organizationTypes,
        terms: organizationTerms,
      });
      if (!normalized.ok) throw new ConvexError(normalized.error);
      return { field: normalized.field, value: normalized.value };
    });
    const now = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyOrganizationFieldUpdate(ctx, actor, batch.ids, update, now));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

export const deleteOrganizations = mutation({
  args: { organizationIds: v.array(v.id("crm_organizations")) },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationDeleter(ctx);
    const organizationIds = Array.from(new Set(args.organizationIds));
    if (organizationIds.length === 0) throw new ConvexError("Select at least one organization to delete.");
    if (organizationIds.length > 25) {
      throw new ConvexError("Organization delete batches are limited to 25 records.");
    }

    let deleted = 0;
    let deletedContacts = 0;
    let preservedContacts = 0;
    let deletedDemos = 0;

    for (const organizationId of organizationIds) {
      const organization = await ctx.db.get(organizationId);
      if (!organization) continue;

      const [
        contacts,
        decisionProcesses,
        demos,
        activityEntries,
        leads,
        deals,
        quotes,
        invoices,
        tasks,
      ] = await Promise.all([
        ctx.db
          .query("crm_contacts")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_organization_decision_processes")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_demos")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_organization_activity_entries")
          .withIndex("by_organization_createdAt", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_leads")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_deals")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_quotes")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_invoices")
          .withIndex("by_organizationId", (q) => q.eq("organizationId", organizationId))
          .collect(),
        ctx.db
          .query("crm_tasks")
          .withIndex("by_linkedEntity", (q) =>
            q.eq("linkedEntityType", "organization").eq("linkedEntityId", organizationId),
          )
          .collect(),
      ]);

      const demoIds = new Set(demos.map((demo) => demo._id as string));
      const demoEvents = demoIds.size
        ? (
            await ctx.db
              .query("crm_calendar_events")
              .withIndex("by_sourceType", (q) => q.eq("sourceType", "demo"))
              .collect()
          ).filter((event) => demoIds.has(event.sourceId))
        : [];

      // Provider-backed demo meetings are cancelled at Google/Zoom rather than deleted.
      await releaseDeletedDemoCalendarEvents(ctx, demoEvents, actor._id);
      for (const demo of demos) await ctx.db.delete(demo._id);
      for (const entry of activityEntries) await ctx.db.delete(entry._id);
      for (const process of decisionProcesses) await ctx.db.delete(process._id);

      for (const contact of contacts) {
        if (contact.accountId) {
          await ctx.db.patch(contact._id, {
            organizationId: undefined,
            contactRole: "Account stakeholder",
            decisionRole: undefined,
            influenceLevel: undefined,
            isPrimaryForOrganization: false,
            updatedAt: new Date().toISOString(),
            updatedByUserId: actor._id,
          });
          preservedContacts += 1;
        } else {
          await ctx.db.delete(contact._id);
          deletedContacts += 1;
        }
      }

      for (const record of [...leads, ...deals, ...quotes, ...invoices]) {
        await ctx.db.patch(record._id, { organizationId: undefined });
      }
      for (const task of tasks) {
        await ctx.db.patch(task._id, {
          linkedEntityType: "internal",
          linkedEntityId: "",
          linkedEntityLabel: `Former organization: ${organization.name}`,
          updatedAt: new Date().toISOString(),
          updatedByUserId: actor._id,
        });
      }

      await appendOrganizationAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "organization.deleted",
        organizationId,
        detail: `Deleted organization ${organization.name}.`,
        data: {
          deletedContacts: contacts.filter((contact) => !contact.accountId).length,
          preservedSharedContacts: contacts.filter((contact) => contact.accountId).length,
          deletedDemos: demos.length,
          unlinkedSalesRecords: leads.length + deals.length + quotes.length + invoices.length,
          retainedTasks: tasks.length,
        },
      });
      await ctx.db.delete(organizationId);
      deletedDemos += demos.length;
      deleted += 1;
    }

    return { deleted, deletedContacts, preservedContacts, deletedDemos };
  },
});
