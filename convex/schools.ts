import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { releaseDeletedDemoCalendarEvents } from "./demoMeetings";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import {
  canAccessSchoolManagementModule,
  requireDemoEditor,
  requireSchoolAssigner,
  requireSchoolDeleter,
  requireSchoolEditor,
  requireSchoolViewer,
} from "./schoolManagementAccess";
import { isAssignableSchoolOwner, isSchoolOwnedByActor } from "./schoolOwnership.lib";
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
  schoolTerms,
  schoolTermValidator,
  taskPriorities,
  taskStatuses,
  taskTypes,
} from "./schoolManagementValidators";
import {
  decisionProcessSeedRecords,
  demoSeedRecords,
  findContactIdByName,
  findSchoolIdByName,
  findSeedSchoolByLegacyId,
  meetingSeedRecords,
  normalizeMatchText,
  parseReminderAt,
  resolveActiveUserIdByName,
  schoolContactSeedRecords,
  schoolSeedRecords,
  taskSeedRecords,
  toIsoDateTime,
  durationToMinutes,
  addMinutesToIso,
} from "./schoolManagementSeed";
import { normalizeIdentityText, normalizeWebsiteHost } from "./importDeduplication.lib";
import { normalizeListSort, sortRecords } from "./listSort.lib";
import { DEFAULT_SCHOOL_SORT, SCHOOL_SORT_ACCESSORS, SCHOOL_SORT_OPTIONS } from "./schoolSort.lib";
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
  normalizeSchoolBulkUpdate,
  SCHOOL_BULK_UPDATE_LABELS,
  type NormalizedSchoolBulkUpdate,
} from "./schoolBulkUpdate.lib";
import { listUserModuleViews } from "./savedViews";
import { filterValue, filterValues } from "./savedViews.lib";
import { distinctRegions, matchesAnyRegion, pickedRegions } from "./region.lib";
import {
  listAssignableOwnerUsers,
  resolveImportedOwner,
  resolveOwnerSelection,
} from "./ownerSelection.lib";

const schoolTypes = [
  "Primary",
  "High School",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;

const schoolStatuses = ["Prospect", "Engaged", "Active customer", "At risk", "Lost"] as const;

const schoolPageSizeValidator = v.union(v.literal(30), v.literal(50), v.literal(100));
const MAX_SCHOOL_ACTIVITY_NOTE_LENGTH = 10_000;

type SchoolType = (typeof schoolTypes)[number];
type SchoolStatus = (typeof schoolStatuses)[number];
type SchoolTerm = (typeof schoolTerms)[number];

function isSchoolType(value: string): value is SchoolType {
  return schoolTypes.includes(value as SchoolType);
}

function isSchoolStatus(value: string): value is SchoolStatus {
  return schoolStatuses.includes(value as SchoolStatus);
}

function normalizeSchoolTerm(value?: string): SchoolTerm | undefined {
  const normalized = value?.trim().toLowerCase();
  return schoolTerms.find((term) => term.toLowerCase() === normalized);
}

function toSchoolId(value: string) {
  return value as Id<"crm_schools">;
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

function normalizeSchoolType(value: string | undefined): SchoolType {
  if (!value) {
    return "Primary";
  }
  if (!isSchoolType(value)) {
    throw new ConvexError("School type is invalid.");
  }
  return value;
}

function normalizeSchoolStatus(value: string | undefined): SchoolStatus {
  if (!value) {
    return "Prospect";
  }
  if (!isSchoolStatus(value)) {
    throw new ConvexError("School status is invalid.");
  }
  return value;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

async function resolveOwnerUserIdByName(ctx: MutationCtx, ownerName: string) {
  return resolveActiveUserIdByName(ctx, ownerName);
}

async function ensureUniqueSchoolName(
  ctx: MutationCtx,
  name: string,
  excludeSchoolId?: Id<"crm_schools">,
) {
  const existing = await ctx.db
    .query("crm_schools")
    .withIndex("by_name", (builder: any) => builder.eq("name", name))
    .unique();

  if (existing && existing._id !== excludeSchoolId) {
    throw new ConvexError("A school with that name already exists.");
  }
}

function assertSchoolEditable(school: Doc<"crm_schools">) {
  if (isRecordArchived(school)) {
    throw new ConvexError("Restore this school before editing it.");
  }
}

async function setSchoolRecordsArchived(
  ctx: MutationCtx,
  actor: Doc<"users">,
  schoolIds: Id<"crm_schools">[],
  archived: boolean,
) {
  const batch = uniqueArchiveBatch(schoolIds);
  if (batch.error) throw new ConvexError(batch.error);
  const schools = (await Promise.all(batch.ids.map((schoolId) => ctx.db.get(schoolId)))).filter(
    (school): school is Doc<"crm_schools"> => school !== null,
  );
  const ownershipActor = { id: actor._id, fullName: actor.fullName, username: actor.username };
  // Authorize every row before changing any of them.
  const blocked = schools.filter(
    (school) => !canActorArchiveRecord(actor.profileKey, isSchoolOwnedByActor(ownershipActor, school)),
  );
  if (blocked.length) {
    throw new ConvexError(
      ownershipRefusalMessage({
        noun: { singular: "school", plural: "schools" },
        archived,
        selectedCount: schools.length,
        blocked: blocked.map((school) => ({ label: school.name, owner: school.ownerName })),
      }),
    );
  }

  const now = new Date().toISOString();
  let affected = 0;
  let unchanged = 0;
  for (const school of schools) {
    if (isRecordArchived(school) === archived) {
      unchanged += 1;
      continue;
    }
    await ctx.db.patch(school._id, archivePatch(archived, actor._id, now));
    await appendSchoolAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: archived ? "school.archived" : "school.restored",
      schoolId: school._id,
      detail: `${archived ? "Archived" : "Restored"} school ${school.name}.`,
      data: { status: school.status },
    });
    affected += 1;
  }
  return { affected, unchanged, forbidden: 0 };
}

function mapSchool(document: Doc<"crm_schools">) {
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

function matchingSchools(
  schools: Doc<"crm_schools">[],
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
  const contactSchoolIds = filters.search
    ? new Set(
        contacts
          .filter((contact) => {
            const haystacks = [contact.fullName, contact.email, contact.phone, contact.whatsapp]
              .join(" ")
              .toLowerCase();
            return haystacks.includes(filters.search) && contact.schoolId;
          })
          .map((contact) => contact.schoolId),
      )
    : null;

  const matches = schools
    .filter((school) => matchesArchiveScope(school, filters.archiveScope))
    .filter((school) => matchesAnyRegion(school.region, filters.regions))
    .filter((school) => (filters.type ? school.type === filters.type : true))
    .filter((school) => (filters.status ? school.status === filters.status : true))
    .filter((school) => (filters.ownerName ? school.ownerName === filters.ownerName : true))
    .filter((school) => {
      if (!filters.search) return true;
      const schoolText = [
        school.name,
        school.location,
        school.region,
        school.website,
        school.phone,
        school.email,
        school.contactName,
        school.industry,
        school.city,
        school.employeeBand,
      ]
        .join(" ")
        .toLowerCase();
      return schoolText.includes(filters.search) || contactSchoolIds?.has(school._id);
    });
  // Untrusted sort input falls back to Recently updated; ties stay deterministic for pagination.
  return sortRecords(
    matches,
    normalizeListSort(sort, SCHOOL_SORT_OPTIONS, DEFAULT_SCHOOL_SORT),
    SCHOOL_SORT_OPTIONS,
    SCHOOL_SORT_ACCESSORS,
  );
}

const listSortValidator = v.optional(
  v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
);

async function appendSchoolAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    schoolId: Id<"crm_schools">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "school",
    aggregateId: input.schoolId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "schools" },
  });
}

export const listSchools = query({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    pageSize: v.optional(schoolPageSizeValidator),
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
    await requireSchoolViewer(ctx);

    const search = args.search?.trim().toLowerCase() ?? "";
    const regions = pickedRegions(args.region, args.regions);
    const type = args.type?.trim() ?? "";
    const status = args.status?.trim() ?? "";
    const ownerName = args.ownerName?.trim() ?? "";
    const pageSize = args.pageSize ?? 100;

    const [schools, contacts] = await Promise.all([
      ctx.db.query("crm_schools").collect(),
      search ? ctx.db.query("crm_contacts").collect() : Promise.resolve([]),
    ]);

    const filtered = matchingSchools(schools, contacts, {
      search,
      regions,
      type,
      status,
      ownerName,
      archiveScope: normalizeArchiveScope(args.archiveScope),
    }, args.sort);
    const activeSchools = schools.filter((school) => !isRecordArchived(school));

    const parsedOffset = args.cursor ? Number.parseInt(args.cursor, 10) : 0;
    const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
    const page = filtered.slice(offset, offset + pageSize);
    const nextOffset = offset + page.length;

    return {
      schools: page.map(mapSchool),
      totalCount: filtered.length,
      continueCursor: String(nextOffset),
      isDone: nextOffset >= filtered.length,
      summary: {
        totalSchools: filtered.length,
        activeCustomers: filtered.filter((school) => school.status === "Active customer").length,
        engaged: filtered.filter((school) => school.status === "Engaged").length,
        atRisk: filtered.filter((school) => school.status === "At risk").length,
        totalLearners: filtered.reduce((sum, school) => sum + school.learnerCount, 0),
      },
      filters: {
        regions: distinctRegions(activeSchools.map((school) => school.region)),
        owners: Array.from(new Set(activeSchools.map((school) => school.ownerName))).sort((a, b) =>
          a.localeCompare(b),
        ),
        types: [...schoolTypes],
        statuses: [...schoolStatuses],
      },
    };
  },
});

function savedViewSchoolFilters(view: Doc<"crm_saved_views">) {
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

// Reactive counts for All Schools (active scope) and each saved School view of the viewer,
// computed with the same filter logic as listSchools.
export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireSchoolViewer(ctx);
    const [views, schools] = await Promise.all([
      listUserModuleViews(ctx, viewer._id, "schools"),
      ctx.db.query("crm_schools").collect(),
    ]);
    const contacts = views.some((view) => view.searchText.trim())
      ? await ctx.db.query("crm_contacts").collect()
      : [];
    return {
      total: schools.filter((school) => !isRecordArchived(school)).length,
      views: views.map((view) => ({
        viewId: view._id,
        total: matchingSchools(schools, contacts, savedViewSchoolFilters(view)).length,
      })),
    };
  },
});

export const listSchoolIds = query({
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
    await requireSchoolViewer(ctx);
    const search = args.search?.trim().toLowerCase() ?? "";
    const [schools, contacts] = await Promise.all([
      ctx.db.query("crm_schools").collect(),
      search ? ctx.db.query("crm_contacts").collect() : Promise.resolve([]),
    ]);
    const matches = matchingSchools(schools, contacts, {
      search,
      regions: pickedRegions(args.region, args.regions),
      type: args.type?.trim() ?? "",
      status: args.status?.trim() ?? "",
      ownerName: args.ownerName?.trim() ?? "",
      archiveScope: normalizeArchiveScope(args.archiveScope),
    }, args.sort);
    return { schoolIds: matches.map((school) => school._id), total: matches.length };
  },
});

export const listAssignableSchoolOwners = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireSchoolAssigner(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("by_status", (builder) => builder.eq("status", "active"))
      .collect();

    return users
      .filter(isAssignableSchoolOwner)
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

export const getSchoolDetail = query({
  args: {
    schoolId: v.id("crm_schools"),
  },
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);

    const school = await ctx.db.get(args.schoolId);
    if (!school) {
      return null;
    }

    const [contacts, demos, deals, decisionProcess] = await Promise.all([
      ctx.db
        .query("crm_contacts")
        .withIndex("by_schoolId", (builder) => builder.eq("schoolId", args.schoolId))
        .collect(),
      ctx.db
        .query("crm_demos")
        .withIndex("by_schoolId", (builder) => builder.eq("schoolId", args.schoolId))
        .collect(),
      ctx.db
        .query("crm_deals")
        .withIndex("by_schoolId", (builder) => builder.eq("schoolId", args.schoolId))
        .collect(),
      ctx.db
        .query("crm_school_decision_processes")
        .withIndex("by_schoolId", (builder) => builder.eq("schoolId", args.schoolId))
        .unique(),
    ]);

    return {
      school: mapSchool(school),
      contacts: contacts
        .sort((left, right) => Number(right.isPrimaryForSchool) - Number(left.isPrimaryForSchool))
        .map((contact) => ({
          id: contact._id,
          firstName: contact.firstName || null,
          lastName: contact.lastName || null,
          fullName: contact.fullName,
          title: contact.title || null,
          position: contact.position,
          decisionRole: contact.decisionRole || null,
          influenceLevel: contact.influenceLevel || null,
          isPrimaryForSchool: contact.isPrimaryForSchool,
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

export const getSchoolActivityHistory = query({
  args: { schoolId: v.id("crm_schools") },
  handler: async (ctx, args) => {
    await requireSchoolViewer(ctx);
    const entries = await ctx.db
      .query("crm_school_activity_entries")
      .withIndex("by_school_createdAt", (index) => index.eq("schoolId", args.schoolId))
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

type SchoolActivityInput = {
  schoolId: Id<"crm_schools">;
  contactId?: Id<"crm_contacts">;
  callsMade: number;
  demosGiven: number;
  note: string;
  demoBooking?: { scheduledDate: string; scheduledTime: string; type: string; productLabel: string };
};

export const logSchoolActivity = mutation({
  args: {
    schoolId: v.id("crm_schools"),
    contactId: v.optional(v.id("crm_contacts")),
    // Calls are logged with the Add Call button (`addSchoolCall`); older open tabs may still send a count.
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
  handler: (ctx, args) => logSchoolActivityEntry(ctx, { ...args, callsMade: args.callsMade ?? 0 }, "school-detail"),
});

/** School pop-up "Add Call": one call per press, recorded like any logged school call. */
export const addSchoolCall = mutation({
  args: { schoolId: v.id("crm_schools"), contactId: v.optional(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    const result = await logSchoolActivityEntry(
      ctx,
      { ...args, callsMade: 1, demosGiven: 0, note: "" },
      "school-call-button",
    );
    return { activityDate: result.activityDate, callsToday: result.callsToday };
  },
});

async function logSchoolActivityEntry(ctx: MutationCtx, args: SchoolActivityInput, source: string) {
  {
    const viewer = await requireSchoolEditor(ctx);
    const school = await ctx.db.get(args.schoolId);
    if (!school) throw new ConvexError("School not found.");
    assertSchoolEditable(school);
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.schoolId !== args.schoolId) {
      throw new ConvexError("The selected contact does not belong to this school.");
    }
    const callsMade = validateActivityCounter(args.callsMade, "Calls made");
    const demosGiven = validateActivityCounter(args.demosGiven, "Demos given");
    const note = args.note.trim();
    if (args.note.length > MAX_SCHOOL_ACTIVITY_NOTE_LENGTH) {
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
        schoolId: args.schoolId,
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
    await ctx.db.patch(args.schoolId, {
      touchpoints: (school.touchpoints ?? 0) + touchpointDelta,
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
      detail: `${viewer.fullName} logged activity for school ${school.name}.`,
      data: {
        schoolId: args.schoolId,
        contactId: contact?._id ?? null,
        callsMade,
        demosBooked,
        demosGiven,
      },
      metadata: { source },
    });
    const id = await ctx.db.insert("crm_school_activity_entries", {
      schoolId: args.schoolId,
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
 * Data fix: takes the calls off school activity entries that were logged by mistake (the user's
 * daily calls and the school's touchpoints go down with them). An entry left with nothing is deleted.
 */
export const correctSchoolActivityCalls = internalMutation({
  args: { entryIds: v.array(v.id("crm_school_activity_entries")) },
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
      const school = await ctx.db.get(entry.schoolId);
      const touchpointsBefore = calls + demos || (entry.note ? 1 : 0);
      const touchpointsAfter = demos || (entry.note ? 1 : 0);
      if (school) {
        await ctx.db.patch(school._id, {
          touchpoints: Math.max(0, (school.touchpoints ?? 0) - (touchpointsBefore - touchpointsAfter)),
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
        detail: `Removed ${calls} call(s) logged by mistake on school ${school?.name ?? entry.schoolId} (${entry.activityDate}).`,
        data: {
          schoolActivityEntryId: entryId,
          schoolId: entry.schoolId,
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

export const prepareSchoolEmail = internalMutation({
  args: {
    actorUserId: v.id("users"),
    schoolId: v.id("crm_schools"),
    contactId: v.optional(v.id("crm_contacts")),
  },
  handler: async (ctx, args) => {
    const viewer = await ctx.db.get(args.actorUserId);
    if (
      !viewer ||
      viewer.status !== "active" ||
      !canAccessSchoolManagementModule(viewer.profileKey, "schools", "edit")
    ) {
      throw new ConvexError("You do not have permission to email schools.");
    }
    const school = await ctx.db.get(args.schoolId);
    if (!school) throw new ConvexError("School not found.");
    assertSchoolEditable(school);
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.schoolId !== school._id)
      throw new ConvexError("The selected contact does not belong to this school.");
    if (contact?.emailOptOut) throw new ConvexError("This contact has opted out of email.");
    const recipientEmail = normalizeForecastRecipientEmail(contact?.email || school.email);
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
      recipientName: contact?.fullName || school.name || "",
      targetLabel: school.name || "",
      senderEmail: sender.senderEmail,
      from: sender.from,
    };
  },
});

export const recordSchoolEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    schoolId: v.id("crm_schools"),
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
      !canAccessSchoolManagementModule(viewer.profileKey, "schools", "edit")
    )
      throw new ConvexError("You do not have permission to email schools.");
    const school = await ctx.db.get(args.schoolId);
    if (!school) throw new ConvexError("School not found.");
    const contact = args.contactId ? await ctx.db.get(args.contactId) : null;
    if (contact && contact.schoolId !== school._id) {
      throw new ConvexError("The selected contact does not belong to this school.");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(args.schoolId, {
      lastContactAt: now,
      touchpoints: (school.touchpoints ?? 0) + 1,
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
      eventType: "school.email_sent",
      aggregateType: "school",
      aggregateId: args.schoolId,
      detail: `Email sent to ${args.recipientEmail} for ${school.name}.`,
      data: {
        contactId: args.contactId ?? null,
        recipientEmail: args.recipientEmail,
        subject: args.subject,
        providerEmailId: args.providerEmailId,
        senderEmail: args.senderEmail,
      },
      metadata: { source: "school-email" },
    });
  },
});

export const listSchoolOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireSchoolViewer(ctx);
    const schools = await ctx.db.query("crm_schools").collect();
    return schools
      .filter((school) => !isRecordArchived(school))
      .map((school) => ({
        id: school._id,
        name: school.name,
        ownerName: school.ownerName,
        status: school.status,
        region: school.region,
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  },
});

export const createSchool = mutation({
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
    terms: v.optional(schoolTermValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolEditor(ctx);
    const now = new Date().toISOString();
    const name = normalizeRequiredText(args.name, "School name");

    await ensureUniqueSchoolName(ctx, name);

    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
    });

    const id = await ctx.db.insert("crm_schools", {
      name,
      type: normalizeSchoolType(args.type),
      status: normalizeSchoolStatus(args.status),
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
      terms: normalizeSchoolTerm(args.terms),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    const created = await ctx.db.get(id);
    if (!created) {
      throw new Error("Failed to load newly created school.");
    }

    await appendSchoolAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "school.created",
      schoolId: id,
      detail: `Created school ${created.name}.`,
      data: {
        status: created.status,
        ownerName: created.ownerName,
      },
    });

    return { school: mapSchool(created) };
  },
});

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireSchoolEditor(ctx);
    const now = new Date().toISOString();

    const [
      existingSchools,
      existingContactsForBootstrap,
      existingDecisionProcessesForBootstrap,
      existingTasksForBootstrap,
      existingDemosForBootstrap,
      existingCalendarEventsForBootstrap,
    ] = await Promise.all([
      ctx.db.query("crm_schools").collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_school_decision_processes").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_calendar_events").collect(),
    ]);

    if (
      existingSchools.length > 0 ||
      existingContactsForBootstrap.length > 0 ||
      existingDecisionProcessesForBootstrap.length > 0 ||
      existingTasksForBootstrap.length > 0 ||
      existingDemosForBootstrap.length > 0 ||
      existingCalendarEventsForBootstrap.length > 0
    ) {
      return {
        seeded: false,
        skipped: true,
        reason: "School-management seed data already exists.",
        createdSchools: 0,
        createdContacts: 0,
        createdDecisionProcesses: 0,
        createdTasks: 0,
        createdDemos: 0,
        createdCalendarEvents: 0,
      };
    }

    const schoolIdsByLegacyId = new Map<string, Id<"crm_schools">>();
    const schoolIdsByName = new Map<string, Id<"crm_schools">>();
    let createdSchools = 0;

    for (const existing of existingSchools) {
      schoolIdsByName.set(normalizeMatchText(existing.name), existing._id);
    }

    for (const school of schoolSeedRecords) {
      const normalizedName = normalizeMatchText(school.name);
      let schoolId = schoolIdsByName.get(normalizedName) ?? null;

      if (!schoolId) {
        const ownerUserId = await resolveOwnerUserIdByName(ctx, school.owner);
        schoolId = await ctx.db.insert("crm_schools", {
          name: school.name,
          type: normalizeSchoolType(school.type),
          status: normalizeSchoolStatus(school.status),
          location: school.location,
          region: school.region,
          website: school.website,
          phone: school.phone,
          email: school.email,
          sizeLabel: school.size,
          learnerCount: school.learners,
          gradeBands: school.grades,
          currentSolutions: school.currentSolutions,
          ownerUserId: ownerUserId ?? undefined,
          ownerName: school.owner,
          notes: school.notes,
          lastContactAt: school.lastContacted,
          nextFollowUpAt: school.nextFollowUp,
          createdAt: now,
          updatedAt: now,
          createdByUserId: actor._id,
          updatedByUserId: actor._id,
        });
        schoolIdsByName.set(normalizedName, schoolId);
        createdSchools += 1;
      }

      schoolIdsByLegacyId.set(school.id, schoolId);
    }

    const contacts = existingContactsForBootstrap;
    const contactIdsByEmail = new Map<string, Id<"crm_contacts">>();
    for (const contact of contacts) {
      if (contact.email) {
        contactIdsByEmail.set(contact.email.trim().toLowerCase(), contact._id);
      }
    }

    let createdContacts = 0;
    for (const contact of schoolContactSeedRecords) {
      const legacySchool = findSeedSchoolByLegacyId(contact.schoolId);
      const schoolId =
        schoolIdsByLegacyId.get(contact.schoolId) ??
        (legacySchool
          ? (schoolIdsByName.get(normalizeMatchText(legacySchool.name)) ?? null)
          : null);
      if (!schoolId) {
        continue;
      }

      const normalizedEmail = contact.email.trim().toLowerCase();
      if (normalizedEmail && contactIdsByEmail.has(normalizedEmail)) {
        continue;
      }

      const ownerName = legacySchool?.owner ?? actor.fullName;
      const ownerUserId = await resolveOwnerUserIdByName(ctx, ownerName);
      const contactId = await ctx.db.insert("crm_contacts", {
        fullName: contact.name,
        contactRole: "School stakeholder",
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
        schoolId,
        ownerUserId: ownerUserId ?? undefined,
        ownerName,
        decisionRole: requireEnumValue(contact.decisionRole, decisionRoles, "Decision role"),
        influenceLevel: requireEnumValue(contact.influence, influenceLevels, "Influence level"),
        isPrimaryForSchool: contact.primary,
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
    const seededDecisionProcessSchoolIds = new Set(
      existingDecisionProcesses.map((record) => record.schoolId),
    );
    let createdDecisionProcesses = 0;

    for (const [legacySchoolId, process] of Object.entries(decisionProcessSeedRecords)) {
      const schoolId = schoolIdsByLegacyId.get(legacySchoolId);
      if (!schoolId || seededDecisionProcessSchoolIds.has(schoolId)) {
        continue;
      }

      await ctx.db.insert("crm_school_decision_processes", {
        schoolId,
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
      seededDecisionProcessSchoolIds.add(schoolId);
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

      const linkedSchoolId = findSchoolIdByName(
        schoolSeedRecords
          .map((school) => ({
            id: schoolIdsByLegacyId.get(school.id) ?? "",
            name: school.name,
          }))
          .filter((school) => school.id),
        task.related,
      );
      const ownerUserId = await resolveOwnerUserIdByName(ctx, task.owner);
      const linkedEntityType = linkedSchoolId ? "school" : "internal";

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
        linkedEntityId: linkedSchoolId ?? "",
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
      schoolId: contact.schoolId ?? null,
    }));
    const existingDemoKeys = new Set(
      existingDemosForBootstrap.map(
        (demo) =>
          `${demo.schoolId}::${demo.scheduledDate}::${demo.scheduledTime}::${demo.productLabel}`,
      ),
    );
    let createdDemos = 0;

    for (const demo of demoSeedRecords) {
      const schoolId = findSchoolIdByName(
        schoolSeedRecords
          .map((school) => ({
            id: schoolIdsByLegacyId.get(school.id) ?? "",
            name: school.name,
          }))
          .filter((school) => school.id),
        demo.school,
      );
      if (!schoolId) {
        continue;
      }

      const key = `${schoolId}::${demo.date}::${demo.time}::${demo.product}`;
      if (existingDemoKeys.has(key)) {
        continue;
      }

      const salespersonUserId = await resolveOwnerUserIdByName(ctx, demo.salesperson);
      const contactId = findContactIdByName(contactLookup, demo.contact, schoolId);
      await ctx.db.insert("crm_demos", {
        schoolId: schoolId as Id<"crm_schools">,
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
        createdSchools +
          createdContacts +
          createdDecisionProcesses +
          createdTasks +
          createdDemos +
          createdCalendarEvents >
        0,
      createdSchools,
      createdContacts,
      createdDecisionProcesses,
      createdTasks,
      createdDemos,
      createdCalendarEvents,
    };
  },
});

export const importSchools = mutation({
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
        terms: v.optional(schoolTermValidator),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolEditor(ctx);
    const ownerUsers = await listAssignableOwnerUsers(ctx);
    if (args.rows.length > 100) {
      throw new ConvexError("School imports are limited to 100 rows per batch.");
    }

    const now = new Date().toISOString();
    let created = 0;
    let skipped = 0;
    let updated = 0;
    let duplicates = 0;
    let conflicts = 0;
    const schools = await ctx.db.query("crm_schools").collect();
    const schoolByName = new Map<string, Id<"crm_schools"> | null>();
    const schoolByWebsite = new Map<string, Id<"crm_schools"> | null>();
    const seenImportIdentities = new Set<string>();

    const addMatch = (
      map: Map<string, Id<"crm_schools"> | null>,
      key: string,
      schoolId: Id<"crm_schools">,
    ) => {
      if (!key) return;
      const current = map.get(key);
      if (current === null) return;
      map.set(key, current && current !== schoolId ? null : schoolId);
    };

    for (const school of schools) {
      addMatch(schoolByName, normalizeIdentityText(school.name), school._id);
      addMatch(schoolByWebsite, normalizeWebsiteHost(school.website), school._id);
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

      const nameMatch = schoolByName.get(nameKey);
      const websiteMatch = websiteKey ? schoolByWebsite.get(websiteKey) : undefined;
      const hasAmbiguousMatch = nameMatch === null || websiteMatch === null;
      const hasConflictingMatch = Boolean(nameMatch && websiteMatch && nameMatch !== websiteMatch);
      if (hasAmbiguousMatch || hasConflictingMatch) {
        conflicts += 1;
        continue;
      }

      const existingId = websiteMatch || nameMatch || undefined;
      const existing = existingId ? await ctx.db.get(existingId) : null;
      if (existing) {
        // Existing schools keep their owner; only an empty owner is filled from the file.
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
          terms: existing.terms ?? normalizeSchoolTerm(row.terms),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        await appendSchoolAudit(ctx, {
          actorUserId: actor._id,
          actorDisplayName: actor.fullName,
          eventType: "school.updated",
          schoolId: existing._id,
          detail: `Merged account data into school ${existing.name}.`,
          data: { source: "accounts-import" },
        });
        updated += 1;
        continue;
      }

      const { ownerName, ownerUserId } = resolveImportedOwner(ownerUsers, row.ownerName, actor);

      const schoolId = await ctx.db.insert("crm_schools", {
        name,
        type: normalizeSchoolType(normalizeOptionalText(row.type) || undefined),
        status: normalizeSchoolStatus(normalizeOptionalText(row.status) || undefined),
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
        terms: normalizeSchoolTerm(row.terms),
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      addMatch(schoolByName, nameKey, schoolId);
      addMatch(schoolByWebsite, websiteKey, schoolId);
      await appendSchoolAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "school.created",
        schoolId,
        detail: `Imported account ${name} as a school.`,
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

export const reconcileExistingSchoolLinks = mutation({
  args: {},
  handler: async (ctx) => {
    await requireSchoolEditor(ctx);
    const schools = await ctx.db.query("crm_schools").collect();
    const schoolOptions = schools.map((school) => ({ id: school._id, name: school.name }));
    let linkedLeads = 0;
    let linkedDeals = 0;
    let linkedQuotes = 0;
    let linkedInvoices = 0;

    for (const lead of await ctx.db.query("crm_leads").collect()) {
      if (lead.schoolId) {
        continue;
      }

      const schoolId = findSchoolIdByName(schoolOptions, lead.company);
      if (!schoolId) {
        continue;
      }

      await ctx.db.patch(lead._id, {
        schoolId: schoolId as Id<"crm_schools">,
        updatedAt: new Date().toISOString(),
      });
      linkedLeads += 1;
    }

    for (const deal of await ctx.db.query("crm_deals").collect()) {
      if (deal.schoolId) {
        continue;
      }

      const schoolId = findSchoolIdByName(schoolOptions, deal.account);
      if (!schoolId) {
        continue;
      }

      await ctx.db.patch(deal._id, {
        schoolId: schoolId as Id<"crm_schools">,
        updatedAt: new Date().toISOString(),
      });
      linkedDeals += 1;
    }

    for (const quote of await ctx.db.query("crm_quotes").collect()) {
      if (quote.schoolId) {
        continue;
      }

      const schoolId = findSchoolIdByName(schoolOptions, quote.schoolName);
      if (!schoolId) {
        continue;
      }

      await ctx.db.patch(quote._id, {
        schoolId: schoolId as Id<"crm_schools">,
        updatedAt: new Date().toISOString(),
      });
      linkedQuotes += 1;
    }

    for (const invoice of await ctx.db.query("crm_invoices").collect()) {
      if (invoice.schoolId) {
        continue;
      }

      const schoolId = findSchoolIdByName(schoolOptions, invoice.schoolName);
      if (!schoolId) {
        continue;
      }

      await ctx.db.patch(invoice._id, {
        schoolId: schoolId as Id<"crm_schools">,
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

export const updateSchool = mutation({
  args: {
    schoolId: v.id("crm_schools"),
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
    terms: v.optional(schoolTermValidator),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolEditor(ctx);
    const existing = await ctx.db.get(args.schoolId);
    if (!existing) {
      throw new ConvexError("School not found.");
    }
    assertSchoolEditable(existing);

    const name = normalizeRequiredText(args.name, "School name");
    await ensureUniqueSchoolName(ctx, name, args.schoolId);

    const owner = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
      existing: { ownerUserId: existing.ownerUserId, ownerName: existing.ownerName },
    });
    const nextStatus = normalizeSchoolStatus(args.status);

    await ctx.db.patch(args.schoolId, {
      name,
      type: normalizeSchoolType(args.type),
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
      terms: normalizeSchoolTerm(args.terms),
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    const updated = await ctx.db.get(args.schoolId);
    if (!updated) {
      throw new Error("Failed to load updated school.");
    }

    await appendSchoolAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "school.updated",
      schoolId: args.schoolId,
      detail: `Updated school ${updated.name}.`,
      data: {
        previousStatus: existing.status,
        nextStatus: updated.status,
        previousOwnerName: existing.ownerName,
        nextOwnerName: updated.ownerName,
      },
    });

    return { school: mapSchool(updated) };
  },
});

// Archive is independent of status: archived schools keep their status and can be restored.
export const archiveSchool = mutation({
  args: {
    schoolId: v.id("crm_schools"),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolEditor(ctx);
    const existing = await ctx.db.get(args.schoolId);
    if (!existing) {
      throw new ConvexError("School not found.");
    }
    await setSchoolRecordsArchived(ctx, actor, [args.schoolId], true);
    const updated = await ctx.db.get(args.schoolId);
    if (!updated) {
      throw new Error("Failed to load archived school.");
    }
    return { school: mapSchool(updated) };
  },
});

export const setSchoolsArchived = mutation({
  args: {
    schoolIds: v.array(v.id("crm_schools")),
    archived: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolEditor(ctx);
    return setSchoolRecordsArchived(ctx, actor, args.schoolIds, args.archived);
  },
});

export const reassignSchools = mutation({
  args: {
    schoolIds: v.array(v.id("crm_schools")),
    ownerUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await requireSchoolAssigner(ctx);
    const schoolIds = Array.from(new Set(args.schoolIds));
    if (schoolIds.length === 0) {
      throw new ConvexError("Select at least one school to reassign.");
    }
    if (schoolIds.length > 100) {
      throw new ConvexError("Reassignment batches are limited to 100 schools.");
    }

    const owner = await ctx.db.get(args.ownerUserId);
    if (!owner || !isAssignableSchoolOwner(owner)) {
      throw new ConvexError("The selected school owner is not active or cannot work with schools.");
    }

    const now = new Date().toISOString();
    let reassigned = 0;
    let unchanged = 0;
    for (const schoolId of schoolIds) {
      const school = await ctx.db.get(schoolId);
      if (!school) continue;
      assertSchoolEditable(school);
      if (school.ownerUserId === owner._id && school.ownerName === owner.fullName) {
        unchanged += 1;
        continue;
      }

      const previousOwnerName = school.ownerName;
      await ctx.db.patch(schoolId, {
        ownerUserId: owner._id,
        ownerName: owner.fullName,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
      await appendSchoolAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "school.reassigned",
        schoolId,
        detail: `Reassigned school ${school.name} from ${previousOwnerName} to ${owner.fullName}.`,
        data: {
          previousOwnerName,
          previousOwnerUserId: school.ownerUserId ?? null,
          nextOwnerName: owner.fullName,
          nextOwnerUserId: owner._id,
        },
      });
      reassigned += 1;
    }

    return { reassigned, unchanged };
  },
});

// Bulk "Update field" for Schools: owner (same rules as reassignment), status, or region.
// Applies one normalized bulk field update to the schools; any throw rolls back the whole bulk update.
async function applySchoolFieldUpdate(
  ctx: MutationCtx,
  actor: Doc<"users">,
  schoolIds: readonly Id<"crm_schools">[],
  update: NormalizedSchoolBulkUpdate,
  now: string,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let owner: Doc<"users"> | null = null;
  if (update.field === "owner") {
    await requireSchoolAssigner(ctx);
    const ownerId = ctx.db.normalizeId("users", update.value);
    owner = ownerId ? await ctx.db.get(ownerId) : null;
    if (!owner || !isAssignableSchoolOwner(owner)) {
      throw new ConvexError("The selected school owner is not active or cannot work with schools.");
    }
  }

  for (const schoolId of schoolIds) {
    const school = await ctx.db.get(schoolId);
    if (!school || isRecordArchived(school)) {
      outcomes.mark(schoolId, "skipped");
      continue;
    }
    if (owner) {
      if (school.ownerUserId === owner._id && school.ownerName === owner.fullName) {
        outcomes.mark(schoolId, "unchanged");
        continue;
      }
      await ctx.db.patch(schoolId, {
        ownerUserId: owner._id,
        ownerName: owner.fullName,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
      await appendSchoolAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "school.reassigned",
        schoolId,
        detail: `Reassigned school ${school.name} from ${school.ownerName} to ${owner.fullName}.`,
        data: {
          bulk: true,
          previousOwnerName: school.ownerName,
          previousOwnerUserId: school.ownerUserId ?? null,
          nextOwnerName: owner.fullName,
          nextOwnerUserId: owner._id,
        },
      });
      outcomes.mark(schoolId, "changed");
      continue;
    }
    const field = update.field as Exclude<NormalizedSchoolBulkUpdate["field"], "owner">;
    const previous = String(school[field] ?? "");
    if (previous === update.value) {
      outcomes.mark(schoolId, "unchanged");
      continue;
    }
    const patch: Partial<Doc<"crm_schools">> =
      field === "status"
        ? { status: update.value as SchoolStatus }
        : field === "type"
          ? { type: update.value as SchoolType }
          : field === "terms"
            ? { terms: normalizeSchoolTerm(update.value) }
            : { [field]: update.value };
    await ctx.db.patch(schoolId, { ...patch, updatedAt: now, updatedByUserId: actor._id });
    await appendSchoolAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "school.updated",
      schoolId,
      detail: `Updated ${SCHOOL_BULK_UPDATE_LABELS[field].toLowerCase()} on school ${school.name}.`,
      data: { bulk: true, changedFields: [field], previousValue: previous, nextValue: update.value },
    });
    outcomes.mark(schoolId, "changed");
  }
  return outcomes;
}

// Bulk update: one or more column/value pairs applied to up to 100 Schools in one transaction.
export const bulkUpdateSchoolFields = mutation({
  args: {
    schoolIds: v.array(v.id("crm_schools")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const actor = await requireSchoolEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.schoolIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const updates = requested.updates.map((item): NormalizedSchoolBulkUpdate => {
      const normalized = normalizeSchoolBulkUpdate(item.field, item.value, {
        statuses: schoolStatuses,
        types: schoolTypes,
        terms: schoolTerms,
      });
      if (!normalized.ok) throw new ConvexError(normalized.error);
      return { field: normalized.field, value: normalized.value };
    });
    const now = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applySchoolFieldUpdate(ctx, actor, batch.ids, update, now));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

export const deleteSchools = mutation({
  args: { schoolIds: v.array(v.id("crm_schools")) },
  handler: async (ctx, args) => {
    const actor = await requireSchoolDeleter(ctx);
    const schoolIds = Array.from(new Set(args.schoolIds));
    if (schoolIds.length === 0) throw new ConvexError("Select at least one school to delete.");
    if (schoolIds.length > 25) {
      throw new ConvexError("School delete batches are limited to 25 records.");
    }

    let deleted = 0;
    let deletedContacts = 0;
    let preservedContacts = 0;
    let deletedDemos = 0;

    for (const schoolId of schoolIds) {
      const school = await ctx.db.get(schoolId);
      if (!school) continue;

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
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_school_decision_processes")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_demos")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_school_activity_entries")
          .withIndex("by_school_createdAt", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_leads")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_deals")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_quotes")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_invoices")
          .withIndex("by_schoolId", (q) => q.eq("schoolId", schoolId))
          .collect(),
        ctx.db
          .query("crm_tasks")
          .withIndex("by_linkedEntity", (q) =>
            q.eq("linkedEntityType", "school").eq("linkedEntityId", schoolId),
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
            schoolId: undefined,
            contactRole: "Account stakeholder",
            decisionRole: undefined,
            influenceLevel: undefined,
            isPrimaryForSchool: false,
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
        await ctx.db.patch(record._id, { schoolId: undefined });
      }
      for (const task of tasks) {
        await ctx.db.patch(task._id, {
          linkedEntityType: "internal",
          linkedEntityId: "",
          linkedEntityLabel: `Former school: ${school.name}`,
          updatedAt: new Date().toISOString(),
          updatedByUserId: actor._id,
        });
      }

      await appendSchoolAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "school.deleted",
        schoolId,
        detail: `Deleted school ${school.name}.`,
        data: {
          deletedContacts: contacts.filter((contact) => !contact.accountId).length,
          preservedSharedContacts: contacts.filter((contact) => contact.accountId).length,
          deletedDemos: demos.length,
          unlinkedSalesRecords: leads.length + deals.length + quotes.length + invoices.length,
          retainedTasks: tasks.length,
        },
      });
      await ctx.db.delete(schoolId);
      deletedDemos += demos.length;
      deleted += 1;
    }

    return { deleted, deletedContacts, preservedContacts, deletedDemos };
  },
});
