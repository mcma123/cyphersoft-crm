import { ConvexError, v } from "convex/values";
import { distinctRegions, matchesAnyRegion, pickedRegions } from "./region.lib";
import { resolveOwnerSelection } from "./ownerSelection.lib";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import { validateDemoBulkUpdate, type NormalizedDemoBulkUpdate } from "./demoBulkUpdate.lib";
import { demoLeadContact, normalizeDemoNotes, validateDemoDirectStatus } from "./demoDetails.lib";
import {
  canLinkUnmatchedRecord,
  dealBelongsToOrganization,
  isBookableDeal,
  isBookableLead,
  leadBelongsToOrganization,
  requireSingleDemoSource,
  searchDemoOpportunityOptions,
} from "./demoBooking.lib";
import { canViewLeads } from "./leadAccess.lib";
import { loadCatalogueProductNames } from "./dropdownOptions";
import { canAccessMeetingLink } from "./calendarIntegration.lib";
import { cancelLinkedDemoMeeting, releaseDeletedDemoCalendarEvents } from "./demoMeetings";
import { canViewDeals } from "./dealAccess.lib";
import { internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import {
  getDemoTiming,
  getWorkspaceTimeZone,
  normalizeDemoType,
  tryGetDemoTiming,
} from "./demoScheduling";
import {
  requireDemoDeleter,
  requireDemoEditor,
  requireDemoViewer,
  requireOrganizationManagementAccess,
} from "./organizationManagementAccess";
import { listUserModuleViews } from "./savedViews";
import {
  activeOpportunityLeadStatuses,
  reclassifyDealOpportunity,
  reclassifyLeadOpportunity,
  resolvePrimaryLeadOpportunity,
} from "./leadOpportunity.lib";
import { dateKeyInTimeZone, incrementDailyActivity, requirePastOrTodayDate } from "./activityCounters";
import { meetingInviteUid } from "./bookingSlots.lib";
import { loadCompanyProfile } from "./companyProfile";

const demoTypes = ["Online", "Onsite", "Phone", "Group demo"] as const;
const demoStatuses = ["Scheduled", "Completed", "Cancelled", "Rescheduled", "No-show"] as const;
const demoOutcomes = [
  "Interested",
  "Needs more information",
  "Requested proposal",
  "Not interested",
  "Decision pending",
  "Budget issue",
  "Follow-up required",
  "Closed sale",
] as const;
type DemoType = (typeof demoTypes)[number];
type DemoStatus = (typeof demoStatuses)[number];
type DemoOutcome = (typeof demoOutcomes)[number];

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

function normalizeDemoStatus(value: string | undefined): DemoStatus {
  return demoStatuses.includes((value ?? "") as DemoStatus)
    ? (value as DemoStatus)
    : "Scheduled";
}

function normalizeDemoOutcome(value: string | undefined): DemoOutcome | "" {
  if (!value) {
    return "";
  }

  if (!demoOutcomes.includes(value as DemoOutcome)) {
    throw new ConvexError("Demo outcome is invalid.");
  }

  return value as DemoOutcome;
}

function normalizeAttendees(value: string[] | undefined) {
  return (value ?? []).map((entry) => entry.trim()).filter(Boolean);
}

// Online meeting summary for the demo details; the join link follows the Calendar
// visibility rule, and the demo's salesperson may always see it.
function demoMeetingSummary(
  event: Doc<"crm_calendar_events"> | null | undefined,
  viewer: Doc<"users">,
  salespersonUserId: Id<"users"> | undefined,
) {
  if (!event || !event.conferenceProvider) return null;
  const canJoin =
    salespersonUserId === viewer._id ||
    canAccessMeetingLink({
      hasConferenceProvider: true,
      viewerUserId: String(viewer._id),
      viewerEmail: viewer.email,
      viewerIsAdministrator: viewer.profileKey === "admin",
      createdByUserId: String(event.createdByUserId),
      attendeeUserIds: (event.attendeeUserIds ?? []).map(String),
      attendeeEmails: event.attendeeEmails,
    });
  return {
    calendarEventId: event._id,
    provider: event.conferenceProvider,
    eventStatus: event.eventStatus ?? "scheduled",
    linkStatus: event.linkStatus ?? "none",
    invitationStatus: event.invitationStatus ?? "not_applicable",
    ownerName: event.ownerName,
    durationMinutes: event.durationMinutes ?? 60,
    joinUrl: canJoin ? (event.joinUrl ?? null) : null,
    attendeeEmails: canJoin ? (event.attendeeEmails ?? []) : [],
    attendeeUserIds: canJoin ? (event.attendeeUserIds ?? []).map(String) : [],
  };
}

function mapDemo(
  document: Doc<"crm_demos">,
  organizationMap: Map<string, Doc<"crm_organizations">>,
  contactMap: Map<string, Doc<"crm_contacts">>,
  meeting: ReturnType<typeof demoMeetingSummary> = null,
) {
  return {
    id: document._id,
    organizationId: document.organizationId,
    organizationName: organizationMap.get(document.organizationId)?.name ?? "Unknown organization",
    // Demos have no region of their own; the organization's is used for the Region filter.
    region: organizationMap.get(document.organizationId)?.region?.trim() ?? "",
    contactId: document.contactId ?? null,
    contactName: document.contactId ? contactMap.get(document.contactId)?.fullName ?? null : null,
    sourceLeadId: document.sourceLeadId ?? null,
    sourceDealId: document.sourceDealId ?? null,
    meeting,
    salespersonUserId: document.salespersonUserId ?? null,
    salespersonName: document.salespersonName,
    scheduledDate: document.scheduledDate,
    scheduledTime: document.scheduledTime,
    scheduledAt: document.scheduledAt ?? null,
    reminderAt: document.reminderAt ?? null,
    reminderAcknowledgedAt: document.reminderAcknowledgedAt || null,
    type: document.type,
    productLabel: document.productLabel,
    attendeeLabels: document.attendees,
    status: document.status,
    outcome: document.outcome || null,
    notes: document.notes || null,
    nextAction: document.nextAction || null,
    followUpDate: document.followUpDate || null,
    completedDate: document.completedDate ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function isActiveReminderStatus(status: DemoStatus) {
  return status === "Scheduled" || status === "Rescheduled";
}

function isDemoOwner(document: Doc<"crm_demos">, userId: Id<"users">, fullName: string) {
  if (document.salespersonUserId) {
    return document.salespersonUserId === userId;
  }
  return document.salespersonName.trim().toLowerCase() === fullName.trim().toLowerCase();
}

async function validateDemoLinks(
  ctx: MutationCtx,
  organizationId: Id<"crm_organizations">,
  contactId: Id<"crm_contacts"> | undefined,
) {
  const organization = await ctx.db.get(organizationId);
  if (!organization) {
    throw new ConvexError("Organization not found.");
  }

  if (!contactId) {
    return organization;
  }

  const contact = await ctx.db.get(contactId);
  if (!contact) {
    throw new ConvexError("Contact not found.");
  }

  if (contact.organizationId && contact.organizationId !== organizationId) {
    throw new ConvexError("Contact is not linked to the selected organization.");
  }

  return organization;
}

async function createFollowUpTaskForDemo(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    demoId: Id<"crm_demos">;
    organizationName: string;
    salespersonName: string;
    salespersonUserId?: Id<"users">;
    contactName?: string | null;
    nextAction: string;
    followUpDate?: string;
  },
) {
  const title = `Follow up after demo: ${input.organizationName}`;
  const now = new Date().toISOString();
  await ctx.db.insert("crm_tasks", {
    title,
    description: input.contactName
      ? `${input.nextAction} Contact: ${input.contactName}.`
      : input.nextAction,
    type: "Follow-up",
    status: "To Do",
    priority: "High",
    dueDate: input.followUpDate ?? "",
    reminderAt: input.followUpDate ? `${input.followUpDate}T09:00:00.000Z` : "",
    ownerUserId: input.salespersonUserId,
    ownerName: input.salespersonName,
    linkedEntityType: "demo",
    linkedEntityId: input.demoId,
    linkedEntityLabel: input.organizationName,
    isRecurring: false,
    recurrenceRule: "",
    completedAt: "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: input.actorUserId,
    updatedByUserId: input.actorUserId,
  });
}

async function appendDemoAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    demoId: Id<"crm_demos">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "demo",
    aggregateId: input.demoId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "demos" },
  });
}

type DemoCriteria = {
  search?: string;
  organizationId?: string;
  status?: string;
  outcome?: string;
  type?: string;
  salespersonName?: string;
  // Organization region; any of `regions` matches (`region` is the older single-value argument).
  region?: string;
  regions?: readonly string[];
};

const DEMO_VIEW_FILTER_COLUMNS = new Set(["organizationId", "status", "outcome", "type", "salespersonName", "region"]);

// Shared by listDemos and saved-view counts so a view total always equals its list.
function filterMappedDemos(items: Array<ReturnType<typeof mapDemo>>, criteria: DemoCriteria) {
  const search = criteria.search?.trim().toLowerCase() ?? "";
  const status = criteria.status?.trim() ?? "";
  const outcome = criteria.outcome?.trim() ?? "";
  const type = criteria.type?.trim() ?? "";
  const salespersonName = criteria.salespersonName?.trim() ?? "";
  const organizationId = criteria.organizationId?.trim() ?? "";
  const regions = pickedRegions(criteria.region, criteria.regions);
  return items
    .filter((demo) => (organizationId ? demo.organizationId === organizationId : true))
    .filter((demo) => (status ? demo.status === status : true))
    .filter((demo) => (outcome ? demo.outcome === outcome : true))
    .filter((demo) => (type ? demo.type === type : true))
    .filter((demo) => (salespersonName ? demo.salespersonName === salespersonName : true))
    .filter((demo) => matchesAnyRegion(demo.region, regions))
    .filter((demo) => {
      if (!search) {
        return true;
      }

      const haystack = [
        demo.organizationName,
        demo.contactName,
        demo.productLabel,
        demo.salespersonName,
        demo.type,
        demo.status,
        demo.outcome,
        demo.nextAction,
        ...demo.attendeeLabels,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(search);
    });
}

function demoCriteriaFromSavedView(view: Pick<Doc<"crm_saved_views">, "filters" | "searchText">): DemoCriteria {
  const criteria: DemoCriteria = { search: view.searchText };
  for (const filter of view.filters) {
    if (filter.column === "region") {
      // Several regions may be saved; any of them matches.
      criteria.regions = [...(criteria.regions ?? []), filter.value];
    } else if (DEMO_VIEW_FILTER_COLUMNS.has(filter.column) && filter.value !== "all") {
      criteria[filter.column as keyof Omit<DemoCriteria, "search" | "region" | "regions">] = filter.value;
    }
  }
  return criteria;
}

export const listDemos = query({
  args: {
    search: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    status: v.optional(v.string()),
    outcome: v.optional(v.string()),
    type: v.optional(v.string()),
    salespersonName: v.optional(v.string()),
    region: v.optional(v.string()),
    regions: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDemoViewer(ctx);
    const [demos, organizations, contacts] = await Promise.all([
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_contacts").collect(),
    ]);

    const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
    const contactMap = new Map(contacts.map((contact) => [contact._id, contact]));
    const meetingEvents = new Map(
      await Promise.all(
        demos
          .filter((demo) => demo.calendarEventId)
          .map(async (demo) => [demo._id, await ctx.db.get(demo.calendarEventId!)] as const),
      ),
    );
    const items = filterMappedDemos(
      demos.map((demo) =>
        mapDemo(
          demo,
          organizationMap,
          contactMap,
          demoMeetingSummary(meetingEvents.get(demo._id), viewer, demo.salespersonUserId),
        ),
      ),
      {
        search: args.search,
        organizationId: args.organizationId,
        status: args.status,
        outcome: args.outcome,
        type: args.type,
        salespersonName: args.salespersonName,
        region: args.region,
        regions: args.regions,
      },
    )
      .sort((left, right) =>
        `${left.scheduledDate}T${left.scheduledTime}`.localeCompare(`${right.scheduledDate}T${right.scheduledTime}`),
      );

    const completed = items.filter((demo) => demo.status === "Completed");
    const closedSales = items.filter((demo) => demo.outcome === "Closed sale").length;

    return {
      demos: items,
      summary: {
        scheduled: items.filter((demo) => demo.status === "Scheduled").length,
        completed: completed.length,
        closedSales,
        followUps: items.filter(
          (demo) => demo.outcome === "Follow-up required" || demo.outcome === "Requested proposal",
        ).length,
        conversion: completed.length > 0 ? Math.round((closedSales / completed.length) * 100) : 0,
      },
      filters: {
        organizations: organizations
          .map((organization) => ({ id: organization._id, name: organization.name }))
          .sort((left, right) => left.name.localeCompare(right.name)),
        // Schedule demo dialog offers only active (non-archived) organizations.
        bookingOrganizations: organizations
          .filter((organization) => !organization.archivedAt)
          .map((organization) => ({ id: organization._id, name: organization.name }))
          .sort((left, right) => left.name.localeCompare(right.name)),
        salespeople: Array.from(new Set(demos.map((demo) => demo.salespersonName))).sort((a, b) =>
          a.localeCompare(b),
        ),
        regions: distinctRegions(demos.map((demo) => organizationMap.get(demo.organizationId)?.region)),
        statuses: demoStatuses,
        outcomes: demoOutcomes,
        types: demoTypes,
      },
    };
  },
});

/** One demo as listDemos maps it (Calendar's in-place "Change date" needs its meeting details). */
export const getDemo = query({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const viewer = await requireDemoViewer(ctx);
    const demo = await ctx.db.get(args.demoId);
    if (!demo) return null;
    const organization = await ctx.db.get(demo.organizationId);
    const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
    const meeting = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
    return mapDemo(
      demo,
      new Map(organization ? [[organization._id, organization]] : []),
      new Map(contact ? [[contact._id, contact]] : []),
      demoMeetingSummary(meeting, viewer, demo.salespersonUserId),
    );
  },
});

/**
 * The demo's lead for the bottom of the Demos details sheet (who to call, WhatsApp or email):
 * its source lead, else its source deal's lead, else the deal's contact. Archived leads are
 * included and flagged, because reps still run demos with them.
 */
export const getDemoLeadDetails = query({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    await requireDemoViewer(ctx);
    const demo = await ctx.db.get(args.demoId);
    if (!demo) return null;
    const deal = demo.sourceDealId ? await ctx.db.get(demo.sourceDealId) : null;
    const leadId = demo.sourceLeadId ?? deal?.sourceLeadId;
    const lead = leadId ? await ctx.db.get(leadId) : null;
    return demoLeadContact(lead, deal);
  },
});

export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireDemoViewer(ctx);
    const [demos, organizations, contacts, views] = await Promise.all([
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_contacts").collect(),
      listUserModuleViews(ctx, viewer._id, "demos"),
    ]);
    const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
    const contactMap = new Map(contacts.map((contact) => [contact._id, contact]));
    const items = demos.map((demo) => mapDemo(demo, organizationMap, contactMap));
    return {
      total: items.length,
      views: views.map((view) => ({
        viewId: view._id,
        total: filterMappedDemos(items, demoCriteriaFromSavedView(view)).length,
      })),
    };
  },
});

export const listMyDemoReminders = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireDemoViewer(ctx);
    const [demos, organizations, timeZone] = await Promise.all([
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_organizations").collect(),
      getWorkspaceTimeZone(ctx),
    ]);
    const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
    const now = Date.now();

    const reminders = demos
      .filter((demo) => isActiveReminderStatus(demo.status))
      .filter((demo) => isDemoOwner(demo, actor._id, actor.fullName))
      .map((demo) => {
        const derived = tryGetDemoTiming(demo.scheduledDate, demo.scheduledTime, timeZone);
        const scheduledAt = demo.scheduledAt ?? derived?.scheduledAt ?? null;
        const reminderAt = demo.reminderAt ?? derived?.reminderAt ?? null;
        if (!scheduledAt || !reminderAt || Date.parse(scheduledAt) <= now) {
          return null;
        }
        return {
          demoId: demo._id,
          sourceLeadId: demo.sourceLeadId ?? null,
          organizationName: organizationMap.get(demo.organizationId)?.name ?? "Unknown organization",
          productLabel: demo.productLabel,
          type: demo.type,
          scheduledDate: demo.scheduledDate,
          scheduledTime: demo.scheduledTime,
          scheduledAt,
          reminderAt,
          acknowledgedAt: demo.reminderAcknowledgedAt || null,
        };
      })
      .filter((reminder): reminder is NonNullable<typeof reminder> => reminder !== null)
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))
      .slice(0, 50);

    return { reminders, timeZone };
  },
});

export const ensureMyDemoReminderTimes = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await requireDemoViewer(ctx);
    const [demos, timeZone] = await Promise.all([
      ctx.db.query("crm_demos").collect(),
      getWorkspaceTimeZone(ctx),
    ]);
    let updated = 0;

    for (const demo of demos) {
      if (!isActiveReminderStatus(demo.status) || !isDemoOwner(demo, actor._id, actor.fullName)) {
        continue;
      }
      const timing = tryGetDemoTiming(demo.scheduledDate, demo.scheduledTime, timeZone);
      if (!timing || Date.parse(timing.scheduledAt) <= Date.now()) {
        continue;
      }
      if (demo.scheduledAt && demo.reminderAt && demo.salespersonUserId) {
        continue;
      }
      await ctx.db.patch(demo._id, {
        salespersonUserId: demo.salespersonUserId ?? actor._id,
        scheduledAt: demo.scheduledAt ?? timing.scheduledAt,
        reminderAt: demo.reminderAt ?? timing.reminderAt,
      });
      updated += 1;
    }

    return { updated };
  },
});

export const acknowledgeDemoReminder = mutation({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const actor = await requireDemoViewer(ctx);
    const demo = await ctx.db.get(args.demoId);
    if (!demo) {
      throw new ConvexError("Demo not found.");
    }
    if (!isDemoOwner(demo, actor._id, actor.fullName)) {
      throw new ConvexError("You can only acknowledge your own demo reminders.");
    }
    const acknowledgedAt = new Date().toISOString();
    await ctx.db.patch(args.demoId, { reminderAcknowledgedAt: acknowledgedAt });
    return { demoId: args.demoId, acknowledgedAt };
  },
});

// Schedule demo dialog: Leads and Deals a demo can be booked for, optionally scoped to an organization.
export const searchDemoOpportunities = query({
  args: {
    search: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireOrganizationManagementAccess(ctx, "demos", "edit");
    const search = args.search.trim();
    if (search.length > 100) throw new ConvexError("Search must be 100 characters or fewer.");
    const [leads, deals, organizations] = await Promise.all([
      canViewLeads(viewer.profileKey) ? ctx.db.query("crm_leads").collect() : [],
      canViewDeals(viewer.profileKey) ? ctx.db.query("crm_deals").collect() : [],
      ctx.db.query("crm_organizations").collect(),
    ]);
    return searchDemoOpportunityOptions({
      leads: leads as never,
      deals: deals as never,
      organizations: organizations as never,
      search,
      organizationId: args.organizationId,
    });
  },
});

/**
 * Product choices for the Schedule / Log completed demo form: every Active product on the Products
 * page, by name. Needs only Demos access (salespeople can't open the Products module itself).
 */
export const listDemoProductOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireOrganizationManagementAccess(ctx, "demos", "view");
    return await loadCatalogueProductNames(ctx);
  },
});

// Resolves the required Lead or Deal source for a new demo and checks it belongs to the organization.
// A record with no organization yet (not linked, and named after no existing organization) is linked to the
// chosen organization instead, so e.g. a converted "Eagle house" deal can be booked once the organization exists.
async function resolveDemoSource(
  ctx: MutationCtx,
  organization: Doc<"crm_organizations">,
  args: { sourceLeadId?: Id<"crm_leads">; sourceDealId?: Id<"crm_deals"> },
) {
  const source = requireSingleDemoSource(args);
  if (!source.ok) throw new ConvexError(source.error);
  if (args.sourceLeadId) {
    const lead = await ctx.db.get(args.sourceLeadId);
    if (!lead || !isBookableLead(lead)) throw new ConvexError("That lead is not available for a demo.");
    if (!leadBelongsToOrganization(lead, organization)) {
      const organizations = await ctx.db.query("crm_organizations").collect();
      if (!canLinkUnmatchedRecord({ organizationId: lead.organizationId, name: lead.company }, organizations)) {
        throw new ConvexError("The selected lead does not belong to this organization.");
      }
      await ctx.db.patch(lead._id, { organizationId: organization._id });
    }
    return { sourceLeadId: lead._id, sourceDealId: undefined, contactId: undefined, label: lead.company };
  }
  const deal = await ctx.db.get(args.sourceDealId as Id<"crm_deals">);
  if (!deal || !isBookableDeal(deal)) throw new ConvexError("That deal is not available for a demo.");
  const sourceLead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  if (!dealBelongsToOrganization(deal, organization, sourceLead)) {
    const organizations = await ctx.db.query("crm_organizations").collect();
    const unmatched = canLinkUnmatchedRecord(
      { organizationId: deal.organizationId, name: deal.account, sourceLeadOrganizationId: sourceLead?.organizationId },
      organizations,
    );
    if (!unmatched) throw new ConvexError("The selected deal does not belong to this organization.");
    await ctx.db.patch(deal._id, { organizationId: organization._id });
  }
  // The deal's contact becomes the demo contact only when it is linked to this organization.
  const contact = deal.sourceContactId ? await ctx.db.get(deal.sourceContactId) : null;
  const contactId =
    contact && (!contact.organizationId || contact.organizationId === organization._id) ? contact._id : undefined;
  return { sourceLeadId: undefined, sourceDealId: deal._id, contactId, label: deal.name };
}

export const scheduleDemo = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    sourceLeadId: v.optional(v.id("crm_leads")),
    sourceDealId: v.optional(v.id("crm_deals")),
    contactId: v.optional(v.id("crm_contacts")),
    salespersonName: v.optional(v.string()),
    salespersonUserId: v.optional(v.id("users")),
    scheduledDate: v.string(),
    scheduledTime: v.string(),
    type: v.optional(v.string()),
    productLabel: v.string(),
    attendeeLabels: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    nextAction: v.optional(v.string()),
    followUpDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const organization = await validateDemoLinks(ctx, args.organizationId, args.contactId);
    const source = await resolveDemoSource(ctx, organization, args);
    const contactId = args.contactId ?? source.contactId;
    const now = new Date().toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const timing = getDemoTiming(args.scheduledDate, args.scheduledTime, timeZone, {
      requireFuture: true,
    });
    const salesperson = await resolveOwnerSelection(ctx, {
      ownerUserId: args.salespersonUserId,
      ownerName: args.salespersonName,
      actor,
    });
    const salespersonName = salesperson.ownerName;
    const salespersonUserId = salesperson.ownerUserId;

    const id = await ctx.db.insert("crm_demos", {
      organizationId: args.organizationId,
      contactId,
      sourceLeadId: source.sourceLeadId,
      sourceDealId: source.sourceDealId,
      salespersonUserId: salespersonUserId ?? undefined,
      salespersonName,
      ...timing,
      type: normalizeDemoType(args.type),
      productLabel: normalizeRequiredText(args.productLabel, "Product"),
      attendees: normalizeAttendees(args.attendeeLabels),
      status: "Scheduled",
      outcome: "",
      notes: normalizeOptionalText(args.notes),
      nextAction: normalizeOptionalText(args.nextAction),
      followUpDate: normalizeOptionalText(args.followUpDate),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.scheduled",
      demoId: id,
      detail: `Scheduled demo for ${organization.name} (${source.label}).`,
      data: {
        organizationId: args.organizationId,
        contactId: contactId ?? null,
        sourceLeadId: source.sourceLeadId ?? null,
        sourceDealId: source.sourceDealId ?? null,
        salespersonName,
      },
    });
    await incrementDailyActivity(
      ctx,
      salespersonUserId ?? actor._id,
      dateKeyInTimeZone(new Date(), timeZone),
      { demosBooked: 1 },
      actor._id,
    );

    return { demoId: id };
  },
});

export const updateDemo = mutation({
  args: {
    demoId: v.id("crm_demos"),
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    salespersonName: v.optional(v.string()),
    salespersonUserId: v.optional(v.id("users")),
    scheduledDate: v.string(),
    scheduledTime: v.string(),
    type: v.optional(v.string()),
    productLabel: v.string(),
    attendeeLabels: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    nextAction: v.optional(v.string()),
    followUpDate: v.optional(v.string()),
    status: v.optional(v.string()),
    outcome: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }

    const organization = await validateDemoLinks(ctx, args.organizationId, args.contactId);
    const salesperson = await resolveOwnerSelection(ctx, {
      ownerUserId: args.salespersonUserId,
      ownerName: args.salespersonName,
      actor,
      existing: { ownerUserId: existing.salespersonUserId, ownerName: existing.salespersonName },
    });
    const salespersonName = salesperson.ownerName;
    const salespersonUserId = salesperson.ownerUserId;
    const nextStatus = normalizeDemoStatus(args.status);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const timing = getDemoTiming(args.scheduledDate, args.scheduledTime, timeZone, {
      requireFuture: isActiveReminderStatus(nextStatus),
    });
    const reminderChanged =
      timing.scheduledAt !== existing.scheduledAt ||
      (salespersonUserId ?? undefined) !== existing.salespersonUserId;
    // A moved or cancelled demo no longer matches its online meeting.
    const releaseMeeting =
      nextStatus === "Cancelled" || timing.scheduledAt !== existing.scheduledAt
        ? await cancelLinkedDemoMeeting(ctx, existing, actor._id)
        : false;

    await ctx.db.patch(args.demoId, {
      organizationId: args.organizationId,
      contactId: args.contactId,
      salespersonUserId: salespersonUserId ?? undefined,
      salespersonName,
      ...timing,
      reminderAcknowledgedAt: reminderChanged ? "" : existing.reminderAcknowledgedAt,
      type: normalizeDemoType(args.type),
      productLabel: normalizeRequiredText(args.productLabel, "Product"),
      attendees: normalizeAttendees(args.attendeeLabels),
      status: nextStatus,
      outcome: normalizeDemoOutcome(args.outcome),
      notes: normalizeOptionalText(args.notes),
      nextAction: normalizeOptionalText(args.nextAction),
      followUpDate: normalizeOptionalText(args.followUpDate),
      ...(releaseMeeting ? { calendarEventId: undefined } : {}),
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.updated",
      demoId: args.demoId,
      detail: `Updated demo for ${organization.name}.`,
      data: {
        previousStatus: existing.status,
        nextStatus,
      },
    });

    return { demoId: args.demoId };
  },
});

/**
 * The team members and outside guests on a demo's active online meeting, merged into the demo's own
 * attendee fields. Returns the patch (empty when there is no meeting or nothing new).
 */
async function peopleFromLinkedMeeting(ctx: MutationCtx, demo: Doc<"crm_demos">) {
  if (!demo.calendarEventId) return {};
  const event = await ctx.db.get(demo.calendarEventId);
  if (!event || event.eventStatus === "cancelled") return {};
  const userIds = Array.from(new Set([...(demo.attendeeUserIds ?? []), ...(event.attendeeUserIds ?? [])]));
  // Meeting emails include team members' own addresses; only outside guests go to attendeeEmails.
  const teamEmails = new Set<string>();
  const names: string[] = [];
  for (const userId of [...userIds, ...(demo.salespersonUserId ? [demo.salespersonUserId] : [])]) {
    const user = await ctx.db.get(userId);
    if (!user) continue;
    if (userIds.includes(userId)) names.push(user.fullName);
    if (user.email) teamEmails.add(user.email.trim().toLowerCase());
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    if (settings?.emailAddress) teamEmails.add(settings.emailAddress.trim().toLowerCase());
  }
  const emails = Array.from(
    new Set(
      [...(demo.attendeeEmails ?? []), ...(event.attendeeEmails ?? [])]
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email && !teamEmails.has(email)),
    ),
  );
  const attendees = Array.from(new Set([...demo.attendees, ...names].filter(Boolean)));
  return { attendeeUserIds: userIds, attendeeEmails: emails, attendees };
}

export const rescheduleDemo = mutation({
  args: {
    demoId: v.id("crm_demos"),
    scheduledDate: v.string(),
    scheduledTime: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }

    const timeZone = await getWorkspaceTimeZone(ctx);
    const timing = getDemoTiming(args.scheduledDate, args.scheduledTime, timeZone, {
      requireFuture: true,
    });

    // The old online meeting is cancelled and a new one is booked for the new time on the server
    // (demoMeetingActions.ensureDemoMeeting, same provider and length). The people added to it stay
    // on the demo, so they are kept (and told) even if no new meeting can be booked.
    const keptPeople = await peopleFromLinkedMeeting(ctx, existing);
    const previousMeeting = existing.calendarEventId ? await ctx.db.get(existing.calendarEventId) : null;
    const releaseMeeting = await cancelLinkedDemoMeeting(ctx, existing, actor._id);
    const updatedAt = new Date().toISOString();
    await ctx.db.patch(args.demoId, {
      ...timing,
      ...(releaseMeeting ? { calendarEventId: undefined } : {}),
      ...keptPeople,
      reminderAcknowledgedAt: "",
      status: "Rescheduled",
      updatedAt,
      updatedByUserId: actor._id,
    });

    // Tell the lead and everyone on the demo about the new time. Online demos first get their new
    // meeting, so the email carries the join link.
    if (existing.type === "Online") {
      await ctx.scheduler.runAfter(0, internal.demoMeetingActions.ensureDemoMeeting, {
        demoId: args.demoId,
        actorUserId: actor._id,
        provider: previousMeeting?.conferenceProvider ?? undefined,
        durationMinutes: previousMeeting?.durationMinutes ?? undefined,
        notifyReschedule: {
          previousScheduledAt: existing.scheduledAt ?? "",
          changedByName: actor.fullName,
          changeKey: updatedAt,
        },
      });
    } else {
      await ctx.scheduler.runAfter(0, internal.demoRescheduleEmails.sendRescheduled, {
        demoId: args.demoId,
        previousScheduledAt: existing.scheduledAt ?? "",
        changedByUserId: actor._id,
        changedByName: actor.fullName,
        online: false,
        changeKey: updatedAt,
      });
    }

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.rescheduled",
      demoId: args.demoId,
      detail: `Rescheduled demo ${existing.productLabel}.`,
      data: {
        previousScheduledDate: existing.scheduledDate,
        nextScheduledDate: args.scheduledDate,
        previousScheduledTime: existing.scheduledTime,
        nextScheduledTime: args.scheduledTime,
      },
    });

    return { demoId: args.demoId };
  },
});

export const cancelDemo = mutation({
  args: {
    demoId: v.id("crm_demos"),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }

    await cancelLinkedDemoMeeting(ctx, existing, actor._id);
    await ctx.db.patch(args.demoId, {
      status: "Cancelled",
      notes: normalizeOptionalText(args.notes) || existing.notes,
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.cancelled",
      demoId: args.demoId,
      detail: `Cancelled demo ${existing.productLabel}.`,
    });

    return { demoId: args.demoId };
  },
});

// Single-demo status change from the board or details view (Cancelled / No-show only).
// A completed demo moves the linked opportunity to 20% (Demo given) when it is lower.
async function reclassifyCompletedDemoOpportunity(
  ctx: MutationCtx,
  demo: Doc<"crm_demos">,
  actor: Pick<Doc<"users">, "_id" | "fullName">,
) {
  const hint = { contacted: true, demoCompleted: true };
  if (demo.sourceDealId) {
    await reclassifyDealOpportunity(ctx, demo.sourceDealId, actor, "demo-completed", hint);
  }
  const lead = demo.sourceLeadId ? await ctx.db.get(demo.sourceLeadId) : null;
  if (lead) {
    const primary = await resolvePrimaryLeadOpportunity(ctx, lead);
    if (primary && primary._id !== demo.sourceDealId) {
      await reclassifyDealOpportunity(ctx, primary._id, actor, "demo-completed", hint);
    } else if (!primary && activeOpportunityLeadStatuses.has(lead.status)) {
      // An active lead without an opportunity yet gets one, so the completed demo moves it to 20%.
      await reclassifyLeadOpportunity(ctx, lead, actor, "demo-completed", hint);
    }
  }
}

export const updateDemoStatus = mutation({
  args: {
    demoId: v.id("crm_demos"),
    status: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }
    const status = validateDemoDirectStatus(args.status);
    if (!status.ok) throw new ConvexError(status.error);
    if (existing.status === status.value) {
      return { demoId: args.demoId, changed: false };
    }
    if (status.value === "Cancelled") await cancelLinkedDemoMeeting(ctx, existing, actor._id);

    await ctx.db.patch(args.demoId, {
      status: status.value,
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.updated",
      demoId: args.demoId,
      detail: `Updated status on demo ${existing.productLabel}.`,
      data: {
        field: "status",
        previous: existing.status,
        next: status.value,
      },
    });

    return { demoId: args.demoId, changed: true };
  },
});

export const updateDemoNotes = mutation({
  args: {
    demoId: v.id("crm_demos"),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }
    const notes = normalizeDemoNotes(args.notes);
    if (!notes.ok) throw new ConvexError(notes.error);
    if (existing.notes === notes.value) {
      return { demoId: args.demoId, changed: false };
    }

    await ctx.db.patch(args.demoId, {
      notes: notes.value,
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.updated",
      demoId: args.demoId,
      detail: `Updated notes on demo ${existing.productLabel}.`,
      data: { field: "notes" },
    });

    return { demoId: args.demoId, changed: true };
  },
});

// Applies one validated bulk field update to the given demos (missing demos skipped).
async function applyDemoFieldUpdate(
  ctx: MutationCtx,
  actor: Doc<"users">,
  demoIds: readonly Id<"crm_demos">[],
  update: NormalizedDemoBulkUpdate,
  updatedAt: string,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let salesperson: { ownerUserId: Id<"users"> | undefined; ownerName: string } | null = null;
  if (update.field === "salesperson") {
    const ownerUserId = ctx.db.normalizeId("users", update.value);
    if (!ownerUserId) throw new ConvexError("Choose a salesperson from the list of CRM users.");
    salesperson = await resolveOwnerSelection(ctx, { ownerUserId, actor });
  }

  for (const demoId of demoIds) {
    const demo = await ctx.db.get(demoId);
    if (!demo) {
      outcomes.mark(demoId, "skipped");
      continue;
    }
    let previous: string;
    let next: string;
    if (salesperson) {
      if (demo.salespersonUserId === salesperson.ownerUserId && demo.salespersonName === salesperson.ownerName) {
        outcomes.mark(demo._id, "unchanged");
        continue;
      }
      await ctx.db.patch(demo._id, {
        salespersonUserId: salesperson.ownerUserId,
        salespersonName: salesperson.ownerName,
        // A new salesperson must see the reminder again, as in updateDemo.
        reminderAcknowledgedAt: "",
        updatedAt,
        updatedByUserId: actor._id,
      });
      previous = demo.salespersonName;
      next = salesperson.ownerName;
    } else if (update.field === "status") {
      if (demo.status === update.value) {
        outcomes.mark(demo._id, "unchanged");
        continue;
      }
      if (update.value === "Cancelled") await cancelLinkedDemoMeeting(ctx, demo, actor._id);
      await ctx.db.patch(demo._id, {
        status: update.value as DemoStatus,
        updatedAt,
        updatedByUserId: actor._id,
      });
      previous = demo.status;
      next = update.value;
    } else {
      // type, nextAction, followUpDate: plain field writes without calendar side effects (as in updateDemo).
      const key = update.field as "type" | "nextAction" | "followUpDate";
      if (demo[key] === update.value) {
        outcomes.mark(demo._id, "unchanged");
        continue;
      }
      const patch: Partial<Doc<"crm_demos">> =
        key === "type" ? { type: update.value as DemoType } : { [key]: update.value };
      await ctx.db.patch(demo._id, { ...patch, updatedAt, updatedByUserId: actor._id });
      previous = demo[key];
      next = update.value;
    }
    await appendDemoAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "demo.updated",
      demoId: demo._id,
      detail: `Updated ${update.field} on demo ${demo.productLabel}.`,
      data: { bulk: true, field: update.field, previous, next },
    });
    outcomes.mark(demo._id, "changed");
  }
  return outcomes;
}

// Bulk update: one or more of Salesperson, Status (Cancelled/No-show), Type, Next action, and
// Follow-up date applied to up to 100 demos in one transaction (Demo edit permission).
export const bulkUpdateDemoFields = mutation({
  args: {
    demoIds: v.array(v.id("crm_demos")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const actor = await requireDemoEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.demoIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const updates = requested.updates.map((item): NormalizedDemoBulkUpdate => {
      const normalized = validateDemoBulkUpdate(item.field, item.value);
      if (!normalized.ok) throw new ConvexError(normalized.error);
      if (normalized.field === "type" && !demoTypes.includes(normalized.value as DemoType)) {
        throw new ConvexError("Choose a valid demo type.");
      }
      return { field: normalized.field, value: normalized.value };
    });

    const updatedAt = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyDemoFieldUpdate(ctx, actor, batch.ids, update, updatedAt));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

export const deleteDemos = mutation({
  args: { demoIds: v.array(v.id("crm_demos")) },
  handler: async (ctx, args) => {
    const actor = await requireDemoDeleter(ctx);
    const demoIds = Array.from(new Set(args.demoIds));
    if (demoIds.length === 0) {
      throw new ConvexError("Select at least one demo to delete.");
    }
    if (demoIds.length > 100) {
      throw new ConvexError("Demo delete batches are limited to 100 records.");
    }

    const demoIdSet = new Set(demoIds.map((demoId) => demoId as string));
    const demoCalendarEvents = (await ctx.db
      .query("crm_calendar_events")
      .withIndex("by_sourceType", (q) => q.eq("sourceType", "demo"))
      .collect()).filter((event) => demoIdSet.has(event.sourceId));
    const calendarEventsByDemoId = new Map<string, typeof demoCalendarEvents>();
    for (const event of demoCalendarEvents) {
      const events = calendarEventsByDemoId.get(event.sourceId) ?? [];
      events.push(event);
      calendarEventsByDemoId.set(event.sourceId, events);
    }

    let deleted = 0;
    let deletedCalendarEvents = 0;

    for (const demoId of demoIds) {
      const demo = await ctx.db.get(demoId);
      if (!demo) {
        continue;
      }

      const linkedCalendarEvents = calendarEventsByDemoId.get(demoId as string) ?? [];
      deletedCalendarEvents += await releaseDeletedDemoCalendarEvents(
        ctx,
        linkedCalendarEvents,
        actor._id,
      );

      await appendDemoAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "demo.deleted",
        demoId,
        detail: `Deleted demo ${demo.productLabel}.`,
        data: {
          organizationId: demo.organizationId,
          contactId: demo.contactId ?? null,
          scheduledDate: demo.scheduledDate,
          scheduledTime: demo.scheduledTime,
          status: demo.status,
        },
      });

      await ctx.db.delete(demoId);
      deleted += 1;
    }

    return { deleted, deletedCalendarEvents };
  },
});

export const DEMO_COMPLETABLE_STATUSES = ["Scheduled", "Rescheduled", "No-show"] as const;

function defaultCompletedDate(demo: Pick<Doc<"crm_demos">, "scheduledDate">, today: string) {
  return demo.scheduledDate && demo.scheduledDate <= today ? demo.scheduledDate : today;
}

// Marks one demo completed: stores the completion day (backdating allowed, never the future),
// counts one "Demos completed" for the salesperson on that day, creates the optional follow-up
// task, audits, and moves the linked opportunity to 20%. Completed/cancelled demos are refused.
async function completeDemoRecord(
  ctx: MutationCtx,
  existing: Doc<"crm_demos">,
  actor: Doc<"users">,
  input: {
    outcome: string;
    notes?: string;
    nextAction?: string;
    followUpDate?: string;
    completedDate?: string;
  },
) {
  if (!(DEMO_COMPLETABLE_STATUSES as readonly string[]).includes(existing.status)) {
    throw new ConvexError(`This demo is ${existing.status.toLowerCase()} and cannot be completed.`);
  }
  const timeZone = await getWorkspaceTimeZone(ctx);
  const today = dateKeyInTimeZone(new Date(), timeZone);
  const completedDate = requirePastOrTodayDate(
    input.completedDate?.trim() || defaultCompletedDate(existing, today),
    timeZone,
    "Demo date",
  );
  const outcome = normalizeDemoOutcome(input.outcome);
  const nextAction = normalizeOptionalText(input.nextAction);
  const followUpDate = normalizeOptionalText(input.followUpDate);
  const completedAt = new Date().toISOString();

  await ctx.db.patch(existing._id, {
    status: "Completed",
    outcome,
    // Omitted notes keep what was recorded in the details view.
    notes: input.notes === undefined ? existing.notes : normalizeOptionalText(input.notes),
    nextAction,
    followUpDate,
    completedAt,
    completedDate,
    updatedAt: completedAt,
    updatedByUserId: actor._id,
  });
  await incrementDailyActivity(
    ctx,
    existing.salespersonUserId ?? actor._id,
    completedDate,
    { demosGiven: 1 },
    actor._id,
  );

  const organization = await ctx.db.get(existing.organizationId);
  const contact = existing.contactId ? await ctx.db.get(existing.contactId) : null;
  if (nextAction) {
    await createFollowUpTaskForDemo(ctx, {
      actorUserId: actor._id,
      demoId: existing._id,
      organizationName: organization?.name ?? "Unknown organization",
      salespersonName: existing.salespersonName,
      salespersonUserId: existing.salespersonUserId,
      contactName: contact?.fullName ?? null,
      nextAction,
      followUpDate: followUpDate || undefined,
    });
  }

  await appendDemoAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "demo.completed",
    demoId: existing._id,
    detail: `Completed demo ${existing.productLabel}.`,
    data: {
      outcome,
      completedDate,
      followUpDate: followUpDate || null,
      followUpTaskCreated: Boolean(nextAction),
    },
  });
  await reclassifyCompletedDemoOpportunity(ctx, existing, actor);
  return { completedDate };
}

export const completeDemo = mutation({
  args: {
    demoId: v.id("crm_demos"),
    outcome: v.string(),
    notes: v.optional(v.string()),
    nextAction: v.optional(v.string()),
    followUpDate: v.optional(v.string()),
    completedDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const existing = await ctx.db.get(args.demoId);
    if (!existing) {
      throw new ConvexError("Demo not found.");
    }
    await completeDemoRecord(ctx, existing, actor, args);
    return { demoId: args.demoId };
  },
});

// Bulk "Demo completed" with one outcome and an optional shared (backdated) demo date.
export const completeDemos = mutation({
  args: {
    demoIds: v.array(v.id("crm_demos")),
    outcome: v.string(),
    completedDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.demoIds);
    if (batch.error) throw new ConvexError(batch.error);
    let completed = 0;
    let skipped = 0;
    for (const demoId of batch.ids) {
      const demo = await ctx.db.get(demoId);
      if (!demo || !(DEMO_COMPLETABLE_STATUSES as readonly string[]).includes(demo.status)) {
        skipped++;
        continue;
      }
      await completeDemoRecord(ctx, demo, actor, {
        outcome: args.outcome,
        completedDate: args.completedDate,
      });
      completed++;
    }
    return { completed, skipped };
  },
});

// Impromptu demo: held without a booking. Recorded straight as Completed (no reminder or meeting)
// for a Lead or Deal at the organization, and counted on the day it took place.
export async function insertCompletedDemo(
  ctx: MutationCtx,
  actor: Doc<"users">,
  input: {
    organizationId: Id<"crm_organizations">;
    contactId?: Id<"crm_contacts">;
    sourceLeadId?: Id<"crm_leads">;
    sourceDealId?: Id<"crm_deals">;
    salespersonUserId?: Id<"users">;
    salespersonName: string;
    completedDate: string;
    completedTime?: string;
    type?: string;
    productLabel: string;
    attendees?: string[];
    notes?: string;
    outcome: string;
    nextAction?: string;
    followUpDate?: string;
  },
) {
  const now = new Date().toISOString();
  const demoId = await ctx.db.insert("crm_demos", {
    organizationId: input.organizationId,
    contactId: input.contactId,
    sourceLeadId: input.sourceLeadId,
    sourceDealId: input.sourceDealId,
    salespersonUserId: input.salespersonUserId,
    salespersonName: input.salespersonName,
    scheduledDate: input.completedDate,
    // Calendar placement needs a time; impromptu demos without one sit at 09:00 that day.
    scheduledTime: normalizeOptionalText(input.completedTime) || "09:00",
    type: normalizeDemoType(input.type),
    productLabel: normalizeRequiredText(input.productLabel, "Product"),
    attendees: normalizeAttendees(input.attendees),
    status: "Scheduled",
    outcome: "",
    notes: normalizeOptionalText(input.notes),
    nextAction: "",
    followUpDate: "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });
  const demo = (await ctx.db.get(demoId))!;
  await completeDemoRecord(ctx, demo, actor, {
    outcome: input.outcome,
    nextAction: input.nextAction,
    followUpDate: input.followUpDate,
    completedDate: input.completedDate,
  });
  return demoId;
}

export const recordCompletedDemo = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    sourceLeadId: v.optional(v.id("crm_leads")),
    sourceDealId: v.optional(v.id("crm_deals")),
    contactId: v.optional(v.id("crm_contacts")),
    salespersonName: v.optional(v.string()),
    salespersonUserId: v.optional(v.id("users")),
    completedDate: v.string(),
    completedTime: v.optional(v.string()),
    type: v.optional(v.string()),
    productLabel: v.string(),
    attendeeLabels: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    outcome: v.string(),
    nextAction: v.optional(v.string()),
    followUpDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireDemoEditor(ctx);
    const organization = await validateDemoLinks(ctx, args.organizationId, args.contactId);
    const source = await resolveDemoSource(ctx, organization, args);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const completedDate = requirePastOrTodayDate(args.completedDate, timeZone, "Demo date");
    const salesperson = await resolveOwnerSelection(ctx, {
      ownerUserId: args.salespersonUserId,
      ownerName: args.salespersonName,
      actor,
    });
    const demoId = await insertCompletedDemo(ctx, actor, {
      organizationId: args.organizationId,
      contactId: args.contactId ?? source.contactId,
      sourceLeadId: source.sourceLeadId,
      sourceDealId: source.sourceDealId,
      salespersonUserId: salesperson.ownerUserId ?? undefined,
      salespersonName: salesperson.ownerName,
      completedDate,
      completedTime: args.completedTime,
      type: args.type,
      productLabel: args.productLabel,
      attendees: args.attendeeLabels,
      notes: args.notes,
      outcome: args.outcome,
      nextAction: args.nextAction,
      followUpDate: args.followUpDate,
    });
    return { demoId };
  },
});

/** Content and recipients for demoRescheduleEmails.sendRescheduled. */
export const getRescheduleNoticeContext = internalQuery({
  args: {
    demoId: v.id("crm_demos"),
    changedByUserId: v.id("users"),
    alsoUserIds: v.optional(v.array(v.id("users"))),
  },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    if (!demo) return null;
    const organization = await ctx.db.get(demo.organizationId);
    const deal = demo.sourceDealId ? await ctx.db.get(demo.sourceDealId) : null;
    const leadId = demo.sourceLeadId ?? deal?.sourceLeadId;
    const lead = leadId ? await ctx.db.get(leadId) : null;
    const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
    // The lead/customer: the linked lead's email, else the deal contact (as demo confirmations do).
    const customer = lead
      ? {
          name: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name,
          email: lead.email,
        }
      : deal
        ? { name: deal.contactName, email: deal.contactEmail }
        : contact
          ? { name: contact.fullName, email: contact.email }
          : null;
    // Respect opt-outs, as demo confirmations do.
    const customerEmail = customer?.email?.trim().toLowerCase() ?? "";
    const optedOut = customerEmail
      ? await ctx.db
          .query("crm_forecast_email_suppressions")
          .withIndex("by_recipientEmail", (q) => q.eq("recipientEmail", customerEmail))
          .unique()
      : null;
    const salespersonSettings = demo.salespersonUserId
      ? await ctx.db
          .query("user_email_settings")
          .withIndex("by_userId", (q) => q.eq("userId", demo.salespersonUserId!))
          .unique()
      : null;
    const teamIds = Array.from(
      new Set([
        ...(demo.salespersonUserId ? [demo.salespersonUserId] : []),
        ...(demo.attendeeUserIds ?? []),
        ...(args.alsoUserIds ?? []),
      ]),
    );
    const team: Array<{ userId: Id<"users">; name: string; email: string | null }> = [];
    for (const userId of teamIds) {
      const user = await ctx.db.get(userId);
      if (!user || user.status !== "active") continue;
      const settings = await ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique();
      team.push({ userId, name: user.fullName, email: settings?.emailAddress || user.email || null });
    }
    return {
      demoId: demo._id,
      status: demo.status,
      scheduledAt: demo.scheduledAt ?? null,
      organization: organization?.name ?? lead?.company ?? deal?.account ?? "",
      productLabel: demo.productLabel,
      demoType: demo.type,
      timeZone: await getWorkspaceTimeZone(ctx),
      customer: optedOut ? null : customer,
      replyTo: salespersonSettings?.emailAddress || null,
      ...(await (async () => {
        const found = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
        const meeting = found && found.eventStatus !== "cancelled" ? found : null;
        const profile = await loadCompanyProfile(ctx);
        return {
          joinUrl: meeting?.joinUrl ?? null,
          inviteUid: meetingInviteUid(
            {
              calendarEventId: meeting ? String(meeting._id) : null,
              demoId: String(demo._id),
              conferenceProvider: meeting?.conferenceProvider,
              providerEventId: meeting?.providerEventId,
            },
            profile.emailSenderDomain,
          ),
          emailSignOff: profile.emailSignOff,
        };
      })()),
      team,
      guests: (demo.attendeeEmails ?? []).filter((email) => email.trim().toLowerCase() !== customerEmail || !optedOut),
    };
  },
});

/**
 * What demoMeetingActions.ensureDemoMeeting needs to book an Online demo's Google Meet / Zoom
 * meeting: null when the demo isn't Online, isn't upcoming, or already has an active meeting.
 */
export const getDemoMeetingContext = internalQuery({
  args: { demoId: v.id("crm_demos"), actorUserId: v.id("users") },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    if (!demo || demo.type !== "Online") return null;
    if (demo.status !== "Scheduled" && demo.status !== "Rescheduled") return null;
    if (!demo.scheduledAt || Date.parse(demo.scheduledAt) <= Date.now()) return null;
    const linked = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
    if (linked && linked.eventStatus !== "cancelled") return null;

    const organization = await ctx.db.get(demo.organizationId);
    const deal = demo.sourceDealId ? await ctx.db.get(demo.sourceDealId) : null;
    const leadId = demo.sourceLeadId ?? deal?.sourceLeadId;
    const lead = leadId ? await ctx.db.get(leadId) : null;
    const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
    // The client (lead, else deal contact, else demo contact) and the outside guests on the demo.
    const clientEmail = lead?.email || deal?.contactEmail || contact?.email || "";
    const emails = Array.from(
      new Set(
        [clientEmail, ...(demo.attendeeEmails ?? [])]
          .map((email) => email.trim().toLowerCase())
          .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
      ),
    );

    // Whose connected calendar books it: the person acting, else the demo's salesperson.
    const connectedProviders = async (userId: Id<"users">) => {
      const providers: Array<"google_meet" | "zoom"> = [];
      for (const provider of ["google_meet", "zoom"] as const) {
        const connection = await ctx.db
          .query("calendar_provider_connections")
          .withIndex("by_user_provider", (q) => q.eq("userId", userId).eq("provider", provider))
          .unique();
        if (connection?.status === "connected") providers.push(provider);
      }
      return providers;
    };
    const candidates = Array.from(
      new Set([args.actorUserId, ...(demo.salespersonUserId ? [demo.salespersonUserId] : [])]),
    );
    const bookers: Array<{ userId: Id<"users">; providers: Array<"google_meet" | "zoom"> }> = [];
    for (const userId of candidates) {
      const user = await ctx.db.get(userId);
      if (!user || user.status !== "active") continue;
      bookers.push({ userId, providers: await connectedProviders(userId) });
    }

    const timeZone = await getWorkspaceTimeZone(ctx);
    const organizationName = organization?.name ?? lead?.company ?? deal?.account ?? "Organization";
    const product = demo.productLabel.trim();
    return {
      title: `${organizationName} demo${product ? ` – ${product}` : ""}`.slice(0, 200),
      scheduledDate: demo.scheduledDate,
      scheduledTime: demo.scheduledTime,
      scheduledAt: demo.scheduledAt,
      notes: demo.notes,
      emails,
      attendeeUserIds: demo.attendeeUserIds ?? [],
      bookers,
      timeZone,
    };
  },
});

/** An Online demo whose meeting could not be booked automatically (shown in its audit trail). */
export const recordDemoMeetingNotCreated = internalMutation({
  args: { demoId: v.id("crm_demos"), actorUserId: v.id("users"), reason: v.string() },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    await appendDemoAudit(ctx, {
      actorUserId: args.actorUserId,
      actorDisplayName: actor?.fullName ?? "System",
      eventType: "demo.meeting_not_created",
      demoId: args.demoId,
      detail: `Online meeting not created: ${args.reason}`.slice(0, 500),
      data: { reason: args.reason },
    });
  },
});

/**
 * Who a new online meeting for this demo should invite (Demos details "Create online meeting"):
 * the client (lead, else deal contact, else demo contact), outside guests and team members already
 * on the demo.
 */
export const getDemoMeetingDefaults = query({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    await requireDemoViewer(ctx);
    const demo = await ctx.db.get(args.demoId);
    if (!demo) return { emails: [] as string[], attendeeUserIds: [] as string[] };
    const deal = demo.sourceDealId ? await ctx.db.get(demo.sourceDealId) : null;
    const leadId = demo.sourceLeadId ?? deal?.sourceLeadId;
    const lead = leadId ? await ctx.db.get(leadId) : null;
    const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
    const emails = Array.from(
      new Set(
        [lead?.email || deal?.contactEmail || contact?.email || "", ...(demo.attendeeEmails ?? [])]
          .map((email) => email.trim().toLowerCase())
          .filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
      ),
    );
    return { emails, attendeeUserIds: (demo.attendeeUserIds ?? []).map(String) };
  },
});
