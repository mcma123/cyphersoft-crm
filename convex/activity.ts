import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import {
  BULK_WHATSAPP_QUEUE_MS,
  EMAIL_KIND_LABELS,
  WHATSAPP_STATUS_LABELS,
  acceptedBulkWhatsAppsInRange,
  activityUtcRange,
  approvedQuotesInRange,
  bookedMeetingsInRange,
  calendarTimeMs,
  completedMeetingsInRange,
  meetingEndMs,
  bulkWhatsAppSentAt,
  completedDemosInRange,
  demoSourceClass,
  isCustomerEmailSent,
  splitCustomerEmails,
  paginateActivityReport,
  reconcileActivityCounts,
} from "./activityReporting.lib";
import { canViewActivitySubject } from "./activityAccess.lib";
import { preferredLeadSource } from "./forecastDashboard.lib";

type Viewer = Doc<"users">;

const DEFAULT_TIME_ZONE = "Africa/Johannesburg";
const MAX_NOTES_LENGTH = 10_000;
const MAX_RANGE_DAYS = 366;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const activityReportMetricValidator = v.union(
  v.literal("calls_made"),
  v.literal("demos_booked"),
  v.literal("demos_given"),
  v.literal("quotes_created"),
  v.literal("quotes_approved"),
  v.literal("deals_created"),
  v.literal("bulk_emails_sent"),
  v.literal("emails_sent"),
  v.literal("bulk_whatsapp_sent"),
  v.literal("whatsapp_sent"),
  v.literal("system_sourced_demos"),
  v.literal("rep_sourced_demos"),
  v.literal("meetings_booked"),
  v.literal("meetings_completed"),
);

type ActivityReportMetric =
  | "calls_made"
  | "demos_booked"
  | "demos_given"
  | "quotes_created"
  | "quotes_approved"
  | "deals_created"
  | "bulk_emails_sent"
  | "emails_sent"
  | "bulk_whatsapp_sent"
  | "whatsapp_sent"
  | "system_sourced_demos"
  | "rep_sourced_demos"
  | "meetings_booked"
  | "meetings_completed";

const profileLabels = {
  sales_only: "Sales Only",
  sales_plus_development: "Sales + Development",
  product_stock_manager: "Product / Stock Manager",
  sales_manager: "Sales Manager",
  admin: "Admin",
} as const;

async function requireActiveViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const viewer = await ctx.db.get(userId);
  if (!viewer) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (viewer.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  return viewer;
}

function requireAdmin(viewer: Viewer) {
  if (viewer.profileKey !== "admin") {
    throw new ConvexError("Administrator access is required.");
  }
}

function requireActivitySubjectAccess(viewer: Viewer, subjectUserId: Id<"users">) {
  if (
    !canViewActivitySubject(
      { id: String(viewer._id), profileKey: viewer.profileKey },
      String(subjectUserId),
    )
  ) {
    throw new ConvexError("You can view only your own Activity reports.");
  }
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

function parseDateKey(value: string, fieldName = "Date") {
  if (!DATE_KEY_PATTERN.test(value)) {
    throw new ConvexError(`${fieldName} must use YYYY-MM-DD format.`);
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ConvexError(`${fieldName} is not a valid calendar date.`);
  }

  return date;
}

function toDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function validateRange(dateFrom: string, dateTo: string) {
  const from = parseDateKey(dateFrom, "Start date");
  const to = parseDateKey(dateTo, "End date");
  if (from > to) {
    throw new ConvexError("Start date must be on or before end date.");
  }

  const numberOfDays = Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (numberOfDays > MAX_RANGE_DAYS) {
    throw new ConvexError(`Activity ranges may include at most ${MAX_RANGE_DAYS} days.`);
  }

  return { from, numberOfDays };
}

function validateCounter(value: number, fieldName: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ConvexError(`${fieldName} must be a non-negative whole number.`);
  }
  return value;
}

function validateNotes(value: string) {
  if (value.length > MAX_NOTES_LENGTH) {
    throw new ConvexError(
      `Notes must be ${MAX_NOTES_LENGTH.toLocaleString("en-US")} characters or fewer.`,
    );
  }
  return value;
}

function mapLog(log: Doc<"crm_activity_logs">) {
  return {
    id: log._id,
    userId: log.userId,
    activityDate: log.activityDate,
    callsMade: log.callsMade,
    demosBooked: log.demosBooked,
    demosGiven: log.demosGiven,
    notes: log.notes,
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
  };
}

function mapUser(user: Viewer) {
  return {
    id: user._id,
    fullName: user.fullName,
    username: user.username,
    initials: user.initials,
    profileKey: user.profileKey,
    profileLabel: profileLabels[user.profileKey],
    status: user.status,
  };
}

function leadLabel(lead: Doc<"crm_leads"> | null) {
  if (!lead) return { primaryLabel: "Deleted lead", secondaryLabel: "Lead" };
  const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
  return {
    primaryLabel: person || lead.contactName || lead.company || "Unnamed lead",
    secondaryLabel: lead.company || lead.contactName || "Lead",
    // Lets the report open the lead's notes.
    leadId: String(lead._id),
  };
}

function organizationLabel(organization: Doc<"crm_organizations"> | null, contact: Doc<"crm_contacts"> | null) {
  if (!organization) return { primaryLabel: "Deleted organization", secondaryLabel: "Organization" };
  const contactName = contact
    ? [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim()
    : "";
  return {
    primaryLabel: organization.name,
    secondaryLabel: contactName || contact?.email || "Organization",
  };
}

function contactLabel(contact: Doc<"crm_contacts"> | null, organization: Doc<"crm_organizations"> | null) {
  if (!contact) return { primaryLabel: "Deleted contact", secondaryLabel: "Contact" };
  return {
    primaryLabel: contact.fullName || contact.email || "Unnamed contact",
    secondaryLabel: organization?.name || contact.email || "Contact",
  };
}

// Bookings from the Demos page and booking links add Demos booked without an activity entry;
// their demo.scheduled audit says where they came from.
const ENTRYLESS_BOOKING_SOURCES: Record<string, string> = {
  demos: "Booked on the Demos page",
  "booking-link": "Booked through a booking link",
};

function demoTimeLabel(demo: Doc<"crm_demos">) {
  return [demo.scheduledDate, demo.scheduledTime].filter(Boolean).join(" at ");
}

function dealLabel(deal: Doc<"crm_deals"> | null) {
  if (!deal) return { primaryLabel: "Deleted deal", secondaryLabel: "Deal" };
  return {
    primaryLabel: deal.name,
    secondaryLabel: [deal.account, deal.contactName].filter(Boolean).join(" · ") || "Deal",
  };
}

async function loadCustomerEmailsSent(
  ctx: QueryCtx,
  senderUserId: Id<"users">,
  dateFrom: string,
  dateTo: string,
) {
  // dayKey is the workspace-local send day, matching the Activity date range.
  const rows = await ctx.db
    .query("crm_email_log")
    .withIndex("by_sender_dayKey", (index) =>
      index.eq("senderUserId", senderUserId).gte("dayKey", dateFrom).lte("dayKey", dateTo),
    )
    .collect();
  return rows.filter(isCustomerEmailSent);
}

// WhatsApp > Send messages this user sent in the UTC range, once WhatsApp accepted them (per recipient).
async function loadBulkWhatsAppsSent(ctx: QueryCtx, userId: Id<"users">, startAt: string, endAtExclusive: string) {
  // Queued messages can go out a little later, so read from a day earlier and keep those sent in range.
  const queuedFrom = new Date(Date.parse(startAt) - BULK_WHATSAPP_QUEUE_MS).toISOString();
  const rows = await ctx.db
    .query("crm_whatsapp_messages")
    .withIndex("by_actor_createdAt", (index) =>
      index.eq("actorUserId", userId).gte("createdAt", queuedFrom).lt("createdAt", endAtExclusive),
    )
    .collect();
  return acceptedBulkWhatsAppsInRange(rows, startAt, endAtExclusive);
}

// One-to-one WhatsApps (Responses replies and templates) this user sent in the UTC range.
async function loadWhatsAppsSent(ctx: QueryCtx, userId: Id<"users">, startAt: string, endAtExclusive: string) {
  const rows = await ctx.db
    .query("crm_whatsapp_sent_log")
    .withIndex("by_user_sentAt", (index) =>
      index.eq("userId", userId).gte("sentAt", startAt).lt("sentAt", endAtExclusive),
    )
    .collect();
  return rows.sort((left, right) => right.sentAt.localeCompare(left.sentAt));
}

// Quotes this user created whose latest approval falls in the UTC range (see approvedQuotesInRange).
async function loadApprovedQuotes(ctx: QueryCtx, userId: Id<"users">, startAt: string, endAtExclusive: string) {
  const rows = await ctx.db
    .query("crm_quotes")
    .withIndex("by_creator_reviewedAt", (index) =>
      index.eq("createdByUserId", userId).gte("reviewedAt", startAt).lt("reviewedAt", endAtExclusive),
    )
    .collect();
  return approvedQuotesInRange(rows, startAt, endAtExclusive);
}

// One person's Activity totals for a workspace-local date range. Shared by the dashboard
// cards and the admin team report so both always show the same numbers.
// Completed demos credited to the user in range, each with its lead source (linked Lead, else
// linked Deal) and System/Rep classification; demos with no or an unlisted source get null.
async function loadSourcedDemos(
  ctx: QueryCtx,
  userId: Id<"users">,
  dateFrom: string,
  dateTo: string,
) {
  const demos = completedDemosInRange(
    await ctx.db.query("crm_demos").collect(),
    userId,
    dateFrom,
    dateTo,
  );
  return Promise.all(
    demos.map(async (demo) => {
      const [lead, deal] = await Promise.all([
        demo.sourceLeadId ? ctx.db.get(demo.sourceLeadId) : Promise.resolve(null),
        demo.sourceDealId ? ctx.db.get(demo.sourceDealId) : Promise.resolve(null),
      ]);
      const leadSource = lead
        ? preferredLeadSource(lead)
        : deal?.leadSource?.trim() || "Unknown";
      return { demo, lead, leadSource, sourceClass: demoSourceClass(leadSource) };
    }),
  );
}

async function loadCalendarMeetings(ctx: QueryCtx) {
  return await ctx.db
    .query("crm_calendar_events")
    .withIndex("by_sourceType", (index) => index.eq("sourceType", "meeting"))
    .collect();
}

async function loadMeetingsBooked(
  ctx: QueryCtx,
  userId: Id<"users">,
  startAt: string,
  endAtExclusive: string,
) {
  return bookedMeetingsInRange(await loadCalendarMeetings(ctx), userId, startAt, endAtExclusive);
}

/** Meetings Completed: logged afterwards, or whose time has passed (completedMeetingsInRange). */
async function loadMeetingsCompleted(
  ctx: QueryCtx,
  userId: Id<"users">,
  startAt: string,
  endAtExclusive: string,
  timeZone: string,
  meetings?: Doc<"crm_calendar_events">[],
) {
  return completedMeetingsInRange(meetings ?? (await loadCalendarMeetings(ctx)), {
    userId,
    startAt,
    endAtExclusive,
    now: Date.now(),
    timeZone,
  });
}

export async function loadActivityTotals(
  ctx: QueryCtx,
  userId: Id<"users">,
  dateFrom: string,
  dateTo: string,
  timeZone: string,
) {
  const { startAt, endAtExclusive } = activityUtcRange(dateFrom, dateTo, timeZone);
  const [
    logs,
    createdQuotes,
    approvedQuotes,
    createdDeals,
    customerEmails,
    bulkWhatsApps,
    whatsApps,
    sourcedDemos,
    calendarMeetings,
  ] = await Promise.all([
    ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) =>
        index.eq("userId", userId).gte("activityDate", dateFrom).lte("activityDate", dateTo),
      )
      .collect(),
    ctx.db
      .query("crm_quotes")
      .withIndex("by_creator_createdAt", (index) =>
        index.eq("createdByUserId", userId).gte("createdAt", startAt).lt("createdAt", endAtExclusive),
      )
      .collect(),
    loadApprovedQuotes(ctx, userId, startAt, endAtExclusive),
    ctx.db
      .query("crm_deals")
      .withIndex("by_creator_createdAt", (index) =>
        index.eq("createdByUserId", userId).gte("createdAt", startAt).lt("createdAt", endAtExclusive),
      )
      .collect(),
    loadCustomerEmailsSent(ctx, userId, dateFrom, dateTo),
    loadBulkWhatsAppsSent(ctx, userId, startAt, endAtExclusive),
    loadWhatsAppsSent(ctx, userId, startAt, endAtExclusive),
    loadSourcedDemos(ctx, userId, dateFrom, dateTo),
    loadCalendarMeetings(ctx),
  ]);
  // One read of the Calendar meetings serves both Meetings Booked and Meetings Completed.
  const meetingsBooked = bookedMeetingsInRange(calendarMeetings, userId, startAt, endAtExclusive);
  const meetingsCompleted = await loadMeetingsCompleted(
    ctx,
    userId,
    startAt,
    endAtExclusive,
    timeZone,
    calendarMeetings,
  );
  const emails = splitCustomerEmails(customerEmails);
  const totals = logs.reduce(
    (total, log) => ({
      callsMade: total.callsMade + (log.callsMade ?? 0),
      demosBooked: total.demosBooked + (log.demosBooked ?? 0),
      demosGiven: total.demosGiven + (log.demosGiven ?? 0),
    }),
    { callsMade: 0, demosBooked: 0, demosGiven: 0 },
  );
  return {
    logs,
    totals,
    recordTotals: {
      quotesCreated: createdQuotes.length,
      quotesApproved: approvedQuotes.length,
      dealsCreated: createdDeals.length,
      bulkEmailsSent: emails.bulk.length,
      emailsSent: emails.individual.length,
      bulkWhatsAppSent: bulkWhatsApps.length,
      whatsAppSent: whatsApps.length,
      systemSourcedDemos: sourcedDemos.filter((item) => item.sourceClass === "system").length,
      repSourcedDemos: sourcedDemos.filter((item) => item.sourceClass === "rep").length,
      meetingsBooked: meetingsBooked.length,
      meetingsCompleted: meetingsCompleted.length,
    },
  };
}

function metricEntryCount(
  metric: ActivityReportMetric,
  entry: { callsMade: number; demosBooked: number; demosGiven: number },
) {
  if (metric === "calls_made") return entry.callsMade;
  if (metric === "demos_booked") return entry.demosBooked;
  if (metric === "demos_given") return entry.demosGiven;
  return 0;
}

export const saveMyDailyLog = mutation({
  args: {
    activityDate: v.string(),
    callsMade: v.number(),
    // Demo counts are automatic (bookings and completions); older clients may still send them.
    demosBooked: v.optional(v.number()),
    demosGiven: v.optional(v.number()),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    parseDateKey(args.activityDate, "Activity date");
    const timeZone = await getWorkspaceTimeZone(ctx);
    const today = dateKeyInTimeZone(new Date(), timeZone);
    if (args.activityDate > today) {
      throw new ConvexError("Activity cannot be logged for a future date.");
    }

    const callsMade = validateCounter(args.callsMade, "Calls made");
    const notes = validateNotes(args.notes);
    if (callsMade === 0 && !notes.trim()) {
      throw new ConvexError("Enter calls made or add a note before saving.");
    }

    const existing = await ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) =>
        index.eq("userId", viewer._id).eq("activityDate", args.activityDate),
      )
      .first();
    // Demos booked/completed are counted automatically and are never overwritten here.
    const demosBooked = existing?.demosBooked ?? 0;
    const demosGiven = existing?.demosGiven ?? 0;
    const now = new Date().toISOString();
    let activityLogId: Id<"crm_activity_logs">;

    if (existing) {
      activityLogId = existing._id;
      await ctx.db.patch(existing._id, {
        callsMade,
        demosBooked,
        demosGiven,
        notes,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    } else {
      activityLogId = await ctx.db.insert("crm_activity_logs", {
        userId: viewer._id,
        activityDate: args.activityDate,
        callsMade,
        demosBooked,
        demosGiven,
        notes,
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
      eventType: existing ? "activity.updated" : "activity.logged",
      aggregateType: "activity",
      aggregateId: activityLogId,
      detail: `${viewer.fullName} ${existing ? "updated" : "logged"} activity for ${args.activityDate}.`,
      data: {
        activityDate: args.activityDate,
        callsMade,
        demosBooked,
        demosGiven,
      },
    });

    const saved = await ctx.db.get(activityLogId);
    if (!saved) {
      throw new ConvexError("The activity log could not be loaded after saving.");
    }

    return { created: !existing, log: mapLog(saved) };
  },
});

export const getMyDailyLog = query({
  args: { activityDate: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    parseDateKey(args.activityDate, "Activity date");
    const timeZone = await getWorkspaceTimeZone(ctx);
    const log = await ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) =>
        index.eq("userId", viewer._id).eq("activityDate", args.activityDate),
      )
      .first();

    return {
      activityDate: args.activityDate,
      today: dateKeyInTimeZone(new Date(), timeZone),
      timeZone,
      log: log ? mapLog(log) : null,
    };
  },
});

export const listActivityUsers = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireActiveViewer(ctx);
    requireAdmin(viewer);
    const users = await ctx.db.query("users").collect();
    const statusOrder = { active: 0, invited: 1, disabled: 2 } as const;
    const sorted = [...users].sort(
      (left, right) =>
        statusOrder[left.status] - statusOrder[right.status] ||
        left.fullName.localeCompare(right.fullName),
    );

    return {
      totalUsers: sorted.length,
      statusCounts: {
        active: sorted.filter((user) => user.status === "active").length,
        invited: sorted.filter((user) => user.status === "invited").length,
        disabled: sorted.filter((user) => user.status === "disabled").length,
      },
      users: sorted.map(mapUser),
    };
  },
});

// Admin-only Activity totals for the Excel download. With `userId` (the person selected on the
// page) only that person is returned; without it, every person (disabled/invited users only
// when they have activity in the range).
export const getTeamActivityReport = query({
  args: {
    dateFrom: v.string(),
    dateTo: v.string(),
    userId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    requireAdmin(viewer);
    validateRange(args.dateFrom, args.dateTo);
    const timeZone = await getWorkspaceTimeZone(ctx);
    if (args.userId) {
      const user = await ctx.db.get(args.userId);
      if (!user) throw new ConvexError("Activity user not found.");
      const { totals, recordTotals } = await loadActivityTotals(
        ctx,
        user._id,
        args.dateFrom,
        args.dateTo,
        timeZone,
      );
      return {
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        rows: [{ ...mapUser(user), ...totals, ...recordTotals }],
      };
    }
    const users = (await ctx.db.query("users").collect()).sort((left, right) =>
      left.fullName.localeCompare(right.fullName),
    );
    const rows = [];
    for (const user of users) {
      const { totals, recordTotals } = await loadActivityTotals(
        ctx,
        user._id,
        args.dateFrom,
        args.dateTo,
        timeZone,
      );
      const row = { ...mapUser(user), ...totals, ...recordTotals };
      const hasActivity =
        row.callsMade + row.demosBooked + row.demosGiven + row.quotesCreated + row.quotesApproved + row.dealsCreated +
          row.bulkEmailsSent + row.emailsSent + row.bulkWhatsAppSent + row.whatsAppSent > 0;
      if (user.status === "active" || hasActivity) rows.push(row);
    }
    return {
      range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
      rows,
    };
  },
});

export const getDashboard = query({
  args: {
    dateFrom: v.string(),
    dateTo: v.string(),
    userId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const { from, numberOfDays } = validateRange(args.dateFrom, args.dateTo);
    const subjectUserId = args.userId ?? viewer._id;
    requireActivitySubjectAccess(viewer, subjectUserId);

    const subject = await ctx.db.get(subjectUserId);
    if (!subject) {
      throw new ConvexError("Activity user not found.");
    }

    const timeZone = await getWorkspaceTimeZone(ctx);
    const { logs, recordTotals } = await loadActivityTotals(
      ctx,
      subjectUserId,
      args.dateFrom,
      args.dateTo,
      timeZone,
    );
    const logsByDate = new Map(logs.map((log) => [log.activityDate, log]));
    const days = Array.from({ length: numberOfDays }, (_, offset) => {
      const date = addDays(from, offset);
      const activityDate = toDateKey(date);
      const log = logsByDate.get(activityDate);
      return {
        activityDate,
        dayLabel: date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
        dateLabel: date.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
        callsMade: log?.callsMade ?? 0,
        demosBooked: log?.demosBooked ?? 0,
        demosGiven: log?.demosGiven ?? 0,
        notes: log?.notes ?? "",
        hasLog: !!log,
        updatedAt: log?.updatedAt ?? null,
      };
    });
    const totals = days.reduce(
      (total, day) => ({
        callsMade: total.callsMade + day.callsMade,
        demosBooked: total.demosBooked + day.demosBooked,
        demosGiven: total.demosGiven + day.demosGiven,
      }),
      { callsMade: 0, demosBooked: 0, demosGiven: 0 },
    );

    return {
      viewer: mapUser(viewer),
      subject: mapUser(subject),
      canViewAllUsers: viewer.profileKey === "admin",
      range: {
        dateFrom: args.dateFrom,
        dateTo: args.dateTo,
        timeZone,
        today: dateKeyInTimeZone(new Date(), timeZone),
      },
      totals,
      recordTotals,
      days,
    };
  },
});

export const getMetricReport = query({
  args: {
    metric: activityReportMetricValidator,
    dateFrom: v.string(),
    dateTo: v.string(),
    userId: v.optional(v.id("users")),
    cursor: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    validateRange(args.dateFrom, args.dateTo);
    const subjectUserId = args.userId ?? viewer._id;
    requireActivitySubjectAccess(viewer, subjectUserId);
    const subject = await ctx.db.get(subjectUserId);
    if (!subject) throw new ConvexError("Activity user not found.");
    const timeZone = await getWorkspaceTimeZone(ctx);
    const { startAt, endAtExclusive } = activityUtcRange(args.dateFrom, args.dateTo, timeZone);

    if (args.metric === "meetings_booked" || args.metric === "meetings_completed") {
      const completedView = args.metric === "meetings_completed";
      const completedList = completedView
        ? await loadMeetingsCompleted(ctx, subject._id, startAt, endAtExclusive, timeZone)
        : [];
      const completedById = new Map(completedList.map((meeting) => [String(meeting._id), meeting]));
      const meetings = completedView
        ? completedList
        : await loadMeetingsBooked(ctx, subject._id, startAt, endAtExclusive);
      const nowMs = Date.now();
      const when = new Intl.DateTimeFormat("en-ZA", {
        timeZone,
        dateStyle: "medium",
        timeStyle: "short",
        hourCycle: "h23",
      });
      const providerLabel = (provider?: string) =>
        provider === "google_meet" ? "Google Meet" : provider === "zoom" ? "Zoom" : undefined;
      const recorderIds = Array.from(
        new Set(
          meetings
            .filter((meeting) => meeting.recordedHeldAt && meeting.createdByUserId !== meeting.ownerUserId)
            .map((meeting) => meeting.createdByUserId),
        ),
      );
      const recorderNames = new Map(
        (await Promise.all(recorderIds.map((userId) => ctx.db.get(userId))))
          .filter((user) => user !== null)
          .map((user) => [String(user._id), user.fullName]),
      );
      const breakdown = new Map<string, number>();
      const records = meetings.map((meeting) => {
        const completion = completedById.get(String(meeting._id));
        const kind = completion
          ? completion.completedBy === "logged"
            ? "Logged"
            : "Held"
          : meeting.blockScope === "team"
            ? "Team meeting"
            : meeting.locationMode;
        breakdown.set(kind, (breakdown.get(kind) ?? 0) + 1);
        // Booked: the day it was booked (recorded meetings: the day they took place). Completed: the
        // day it was held (its start) or, for logged meetings, recordedHeldAt.
        const bookedAt = completion
          ? new Date(completion.completedAtMs).toISOString()
          : meeting.recordedHeldAt || meeting.createdAt;
        // Wall-time and UTC end times both read correctly (calendarTimeMs), not new Date(endAt).
        const held = Boolean(meeting.recordedHeldAt) || meetingEndMs(meeting, timeZone) <= nowMs;
        return {
          id: `meeting:${meeting._id}`,
          recordType: "meeting" as const,
          activityDate: dateKeyInTimeZone(new Date(bookedAt), timeZone),
          occurredAt: bookedAt,
          primaryLabel: meeting.title || "Meeting",
          secondaryLabel: meeting.attendeeLabel || "No attendees",
          // Recorded meetings linked to a lead open that lead's notes, like other lead rows.
          ...(meeting.relatedRecordType === "lead" && meeting.relatedRecordId
            ? { leadId: meeting.relatedRecordId }
            : {}),
          count: 1,
          status: completion?.completedBy === "logged" ? "Logged" : held ? "Held" : "Upcoming",
          detail: [
            `Meeting ${when.format(
              new Date(
                completion
                  ? completion.completedAtMs
                  : meeting.recordedHeldAt
                    ? Date.parse(meeting.recordedHeldAt)
                    : calendarTimeMs(meeting.startAt, timeZone),
              ),
            )}`,
            providerLabel(meeting.conferenceProvider) ?? meeting.locationMode,
            meeting.blockScope === "team" ? "Team meeting" : "",
            meeting.recordedHeldAt ? "Recorded afterwards" : "",
            meeting.recordedHeldAt && meeting.createdByUserId !== meeting.ownerUserId
              ? `Recorded by ${recorderNames.get(String(meeting.createdByUserId)) ?? "another user"}`
              : "",
            meeting.relatedRecordType && meeting.relatedRecordType !== "lead"
              ? `Logged on ${meeting.relatedRecordType}`
              : "",
          ]
            .filter(Boolean)
            .join(" · "),
        };
      });
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: records.length,
          identifiedTotal: records.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: null,
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "system_sourced_demos" || args.metric === "rep_sourced_demos") {
      const wanted = args.metric === "system_sourced_demos" ? "system" : "rep";
      const demos = (await loadSourcedDemos(ctx, subject._id, args.dateFrom, args.dateTo)).filter(
        (item) => item.sourceClass === wanted,
      );
      const organizations = await Promise.all(demos.map(({ demo }) => ctx.db.get(demo.organizationId)));
      const breakdown = new Map<string, number>();
      const records = demos.map(({ demo, lead, leadSource }, index) => {
        breakdown.set(leadSource, (breakdown.get(leadSource) ?? 0) + 1);
        const organization = organizations[index];
        const label = lead
          ? {
              ...leadLabel(lead),
              secondaryLabel: organization?.name || lead.company || "Lead",
            }
          : organizationLabel(organization, null);
        return {
          id: `demo:${demo._id}`,
          recordType: lead ? ("lead" as const) : ("organization" as const),
          activityDate: demo.completedDate!,
          occurredAt: demo.completedAt ?? demo.updatedAt,
          ...label,
          count: 1,
          status: demo.status,
          detail: [leadSource, demo.productLabel, demo.outcome].filter(Boolean).join(" · "),
        };
      });
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: records.length,
          identifiedTotal: records.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: null,
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "bulk_whatsapp_sent" || args.metric === "whatsapp_sent") {
      const dayKey = (iso: string) => dateKeyInTimeZone(new Date(iso), timeZone);
      const breakdown = new Map<string, number>();
      const count = (label: string) => breakdown.set(label, (breakdown.get(label) ?? 0) + 1);
      const records =
        args.metric === "bulk_whatsapp_sent"
          ? (await loadBulkWhatsAppsSent(ctx, subject._id, startAt, endAtExclusive)).map((message) => {
              const status = WHATSAPP_STATUS_LABELS[message.status] ?? message.status;
              count(status);
              const sentAt = bulkWhatsAppSentAt(message);
              return {
                id: String(message._id),
                recordType: "whatsapp" as const,
                activityDate: dayKey(sentAt),
                occurredAt: sentAt,
                primaryLabel: message.recipientName || `+${message.phone}`,
                secondaryLabel: [message.company, `+${message.phone}`].filter(Boolean).join(" · "),
                ...(message.targetType === "lead" ? { leadId: message.targetId } : {}),
                count: 1,
                status,
                detail: `Template ${message.templateName}`,
              };
            })
          : (await loadWhatsAppsSent(ctx, subject._id, startAt, endAtExclusive)).map((message) => {
              const kind = message.kind === "template" ? "Template" : "Reply";
              count(kind);
              return {
                id: String(message._id),
                recordType: "whatsapp" as const,
                activityDate: dayKey(message.sentAt),
                occurredAt: message.sentAt,
                primaryLabel: message.recipientName || `+${message.phone}`,
                secondaryLabel: [message.company, `+${message.phone}`].filter(Boolean).join(" · "),
                ...(message.targetType === "lead" && message.targetId ? { leadId: message.targetId } : {}),
                count: 1,
                status: message.templateName ? `Template ${message.templateName}` : kind,
                detail: message.preview,
              };
            });
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: records.length,
          identifiedTotal: records.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: null,
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "quotes_created") {
      const quotes = await ctx.db
        .query("crm_quotes")
        .withIndex("by_creator_createdAt", (index) =>
          index
            .eq("createdByUserId", subject._id)
            .gte("createdAt", startAt)
            .lt("createdAt", endAtExclusive),
        )
        .order("desc")
        .collect();
      const breakdown = new Map<string, number>();
      for (const quote of quotes) {
        const label = quote.reviewStatus
          ? `${quote.status} · ${quote.reviewStatus.replaceAll("_", " ")}`
          : quote.status;
        breakdown.set(label, (breakdown.get(label) ?? 0) + 1);
      }
      const records = quotes.map((quote) => ({
        id: String(quote._id),
        recordType: "quote" as const,
        activityDate: dateKeyInTimeZone(new Date(quote.createdAt), timeZone),
        occurredAt: quote.createdAt,
        primaryLabel: quote.quoteNumber || quote.legacyQuoteNumber || "Quote",
        secondaryLabel: quote.organizationName,
        count: 1,
        status: quote.status,
        detail: quote.reviewStatus?.replaceAll("_", " ") ?? "",
        valueZar: quote.totalZar,
      }));
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: quotes.length,
          identifiedTotal: quotes.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: quotes.reduce((sum, quote) => sum + quote.totalZar, 0),
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "quotes_approved") {
      const quotes = await loadApprovedQuotes(ctx, subject._id, startAt, endAtExclusive);
      const reviewerIds = [...new Set(quotes.map((quote) => quote.reviewedByUserId).filter((id) => !!id))];
      const reviewers = new Map(
        (await Promise.all(reviewerIds.map((id) => ctx.db.get(id!)))).flatMap((user) =>
          user ? [[String(user._id), user.fullName] as const] : [],
        ),
      );
      const breakdown = new Map<string, number>();
      for (const quote of quotes) breakdown.set(quote.status, (breakdown.get(quote.status) ?? 0) + 1);
      const records = quotes.map((quote) => {
        const reviewer = quote.reviewedByUserId ? reviewers.get(String(quote.reviewedByUserId)) : undefined;
        return {
          id: String(quote._id),
          recordType: "quote" as const,
          activityDate: dateKeyInTimeZone(new Date(quote.reviewedAt!), timeZone),
          occurredAt: quote.reviewedAt!,
          primaryLabel: quote.quoteNumber || quote.legacyQuoteNumber || "Quote",
          secondaryLabel: quote.organizationName,
          count: 1,
          status: quote.status,
          detail: reviewer ? `Approved by ${reviewer}` : "Approved",
          valueZar: quote.totalZar,
        };
      });
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: quotes.length,
          identifiedTotal: quotes.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: quotes.reduce((sum, quote) => sum + quote.totalZar, 0),
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "deals_created") {
      const deals = await ctx.db
        .query("crm_deals")
        .withIndex("by_creator_createdAt", (index) =>
          index
            .eq("createdByUserId", subject._id)
            .gte("createdAt", startAt)
            .lt("createdAt", endAtExclusive),
        )
        .order("desc")
        .collect();
      const breakdown = new Map<string, number>();
      for (const deal of deals) breakdown.set(deal.stage, (breakdown.get(deal.stage) ?? 0) + 1);
      const records = deals.map((deal) => ({
        id: String(deal._id),
        recordType: "deal" as const,
        activityDate: dateKeyInTimeZone(new Date(deal.createdAt), timeZone),
        occurredAt: deal.createdAt,
        primaryLabel: deal.name,
        secondaryLabel: [deal.account, deal.contactName].filter(Boolean).join(" · "),
        count: 1,
        status: deal.status,
        stage: deal.stage,
        detail: `${deal.probability}% probability`,
        valueZar: deal.value,
      }));
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: deals.length,
          identifiedTotal: deals.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: deals.reduce((sum, deal) => sum + deal.value, 0),
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    if (args.metric === "emails_sent" || args.metric === "bulk_emails_sent") {
      const split = splitCustomerEmails(
        await loadCustomerEmailsSent(ctx, subject._id, args.dateFrom, args.dateTo),
      );
      const emails = (args.metric === "bulk_emails_sent" ? split.bulk : split.individual).sort(
        (left, right) => right.attemptedAt.localeCompare(left.attemptedAt),
      );
      const breakdown = new Map<string, number>();
      for (const email of emails) {
        const label = EMAIL_KIND_LABELS[email.kind] ?? email.kind;
        breakdown.set(label, (breakdown.get(label) ?? 0) + 1);
      }
      const records = emails.map((email) => ({
        id: String(email._id),
        recordType: "email" as const,
        activityDate: email.dayKey,
        occurredAt: email.attemptedAt,
        primaryLabel: email.recipientName || email.recipientEmail,
        secondaryLabel: email.recipientName ? email.recipientEmail : (email.targetLabel ?? ""),
        count: 1,
        status: EMAIL_KIND_LABELS[email.kind] ?? email.kind,
        detail: email.subject ?? "",
      }));
      return {
        metric: args.metric,
        subject: mapUser(subject),
        range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
        summary: {
          recordedTotal: emails.length,
          identifiedTotal: emails.length,
          unspecifiedTotal: 0,
          identifiedOverage: 0,
          totalValueZar: null,
          breakdown: Array.from(breakdown, ([name, value]) => ({ name, value })),
        },
        page: paginateActivityReport(records, args.cursor),
      };
    }

    const [logs, leadEntries, organizationEntries, dealEntries, contactEntries] = await Promise.all([
      ctx.db
        .query("crm_activity_logs")
        .withIndex("by_user_date", (index) =>
          index
            .eq("userId", subject._id)
            .gte("activityDate", args.dateFrom)
            .lte("activityDate", args.dateTo),
        )
        .collect(),
      ctx.db
        .query("crm_lead_activity_entries")
        .withIndex("by_user_activityDate", (index) =>
          index
            .eq("userId", subject._id)
            .gte("activityDate", args.dateFrom)
            .lte("activityDate", args.dateTo),
        )
        .collect(),
      ctx.db
        .query("crm_organization_activity_entries")
        .withIndex("by_user_activityDate", (index) =>
          index
            .eq("userId", subject._id)
            .gte("activityDate", args.dateFrom)
            .lte("activityDate", args.dateTo),
        )
        .collect(),
      ctx.db
        .query("crm_deal_activity_entries")
        .withIndex("by_user_activityDate", (index) =>
          index
            .eq("userId", subject._id)
            .gte("activityDate", args.dateFrom)
            .lte("activityDate", args.dateTo),
        )
        .collect(),
      ctx.db
        .query("crm_contact_activity_entries")
        .withIndex("by_user_activityDate", (index) =>
          index
            .eq("userId", subject._id)
            .gte("activityDate", args.dateFrom)
            .lte("activityDate", args.dateTo),
        )
        .collect(),
    ]);

    const relevantLeadEntries = leadEntries.filter((entry) => metricEntryCount(args.metric, entry));
    const relevantOrganizationEntries = organizationEntries.filter((entry) =>
      metricEntryCount(args.metric, entry),
    );
    const relevantDealEntries = dealEntries.filter((entry) => metricEntryCount(args.metric, entry));
    const relevantContactEntries = contactEntries.filter((entry) => metricEntryCount(args.metric, entry));
    const entryContacts = await Promise.all(
      relevantContactEntries.map((entry) => ctx.db.get(entry.contactId)),
    );
    const entryContactOrganizations = await Promise.all(
      entryContacts.map((contact) => (contact?.organizationId ? ctx.db.get(contact.organizationId) : Promise.resolve(null))),
    );
    const [leads, organizations, contacts, deals] = await Promise.all([
      Promise.all(relevantLeadEntries.map((entry) => ctx.db.get(entry.leadId))),
      Promise.all(relevantOrganizationEntries.map((entry) => ctx.db.get(entry.organizationId))),
      Promise.all(
        relevantOrganizationEntries.map((entry) =>
          entry.contactId ? ctx.db.get(entry.contactId) : Promise.resolve(null),
        ),
      ),
      Promise.all(relevantDealEntries.map((entry) => ctx.db.get(entry.dealId))),
    ]);

    const linkedRows: Array<{
      id: string;
      recordType: "lead" | "organization" | "deal" | "contact";
      activityDate: string;
      occurredAt: string;
      primaryLabel: string;
      secondaryLabel: string;
      leadId?: string;
      count: number;
      detail: string;
      status?: string;
    }> = [
      ...relevantLeadEntries.map((entry, index) => ({
        id: `lead:${entry._id}`,
        recordType: "lead" as const,
        activityDate: entry.activityDate,
        occurredAt: entry.createdAt,
        ...leadLabel(leads[index]),
        count: metricEntryCount(args.metric, entry),
        detail:
          args.metric === "demos_booked" && entry.demoScheduledDate
            ? `${entry.demoScheduledDate}${entry.demoScheduledTime ? ` at ${entry.demoScheduledTime}` : ""}`
            : entry.note,
      })),
      ...relevantOrganizationEntries.map((entry, index) => ({
        id: `organization:${entry._id}`,
        recordType: "organization" as const,
        activityDate: entry.activityDate,
        occurredAt: entry.createdAt,
        ...organizationLabel(organizations[index], contacts[index]),
        count: metricEntryCount(args.metric, entry),
        detail:
          args.metric === "demos_booked" && entry.demoScheduledDate
            ? `${entry.demoScheduledDate}${entry.demoScheduledTime ? ` at ${entry.demoScheduledTime}` : ""}`
            : entry.note,
      })),
      ...relevantDealEntries.map((entry, index) => ({
        id: `deal:${entry._id}`,
        recordType: "deal" as const,
        activityDate: entry.activityDate,
        occurredAt: entry.createdAt,
        ...dealLabel(deals[index]),
        count: metricEntryCount(args.metric, entry),
        detail:
          args.metric === "demos_booked" && entry.demoScheduledDate
            ? `${entry.demoScheduledDate}${entry.demoScheduledTime ? ` at ${entry.demoScheduledTime}` : ""}`
            : entry.note,
      })),
      ...relevantContactEntries.map((entry, index) => ({
        id: `contact:${entry._id}`,
        recordType: "contact" as const,
        activityDate: entry.activityDate,
        occurredAt: entry.createdAt,
        ...contactLabel(entryContacts[index], entryContactOrganizations[index]),
        count: metricEntryCount(args.metric, entry),
        detail:
          args.metric === "demos_booked" && entry.demoScheduledDate
            ? `${entry.demoScheduledDate}${entry.demoScheduledTime ? ` at ${entry.demoScheduledTime}` : ""}`
            : entry.note,
      })),
    ];
    if (args.metric === "demos_booked") {
      const listedDemoIds = new Set(
        [...relevantLeadEntries, ...relevantOrganizationEntries, ...relevantDealEntries, ...relevantContactEntries]
          .map((entry) => entry.scheduledDemoId)
          .filter(Boolean)
          .map(String),
      );
      const candidates = (await ctx.db.query("crm_demos").collect()).filter((demo) => {
        if (listedDemoIds.has(String(demo._id))) return false;
        if (demo.salespersonUserId !== subject._id && demo.createdByUserId !== subject._id) return false;
        const bookedOn = dateKeyInTimeZone(new Date(demo.createdAt), timeZone);
        return bookedOn >= args.dateFrom && bookedOn <= args.dateTo;
      });
      for (const demo of candidates) {
        const audit = (
          await ctx.db
            .query("audit_events")
            .withIndex("by_aggregate", (index) =>
              index.eq("aggregateType", "demo").eq("aggregateId", String(demo._id)),
            )
            .collect()
        ).find((event) => event.eventType === "demo.scheduled");
        const source = String((audit?.metadata as { source?: unknown } | undefined)?.source ?? "");
        const how = ENTRYLESS_BOOKING_SOURCES[source];
        if (!how) continue;
        // The counter went to the demo's salesperson, or to whoever booked it when none was set.
        const creditedUserId = demo.salespersonUserId ?? audit?.actorUserId ?? demo.createdByUserId;
        if (creditedUserId !== subject._id) continue;
        const [lead, organization] = await Promise.all([
          demo.sourceLeadId ? ctx.db.get(demo.sourceLeadId) : Promise.resolve(null),
          ctx.db.get(demo.organizationId),
        ]);
        linkedRows.push({
          id: `demo:${demo._id}`,
          recordType: lead ? ("lead" as const) : ("organization" as const),
          activityDate: dateKeyInTimeZone(new Date(demo.createdAt), timeZone),
          occurredAt: demo.createdAt,
          ...(lead ? leadLabel(lead) : organizationLabel(organization, null)),
          count: 1,
          detail: `${demoTimeLabel(demo)} · ${how}`,
          status: demo.status,
        });
      }
    }
    // Demos completed are counted from completed crm_demos (on the day the demo took place).
    if (args.metric === "demos_given") {
      const completedDemos = (await ctx.db.query("crm_demos").collect()).filter(
        (demo) =>
          demo.status === "Completed" &&
          demo.salespersonUserId === subject._id &&
          Boolean(demo.completedDate) &&
          demo.completedDate! >= args.dateFrom &&
          demo.completedDate! <= args.dateTo,
      );
      const demoOrganizations = await Promise.all(completedDemos.map((demo) => ctx.db.get(demo.organizationId)));
      completedDemos.forEach((demo, index) => {
        linkedRows.push({
          id: `demo:${demo._id}`,
          recordType: "organization" as const,
          activityDate: demo.completedDate!,
          occurredAt: demo.completedAt ?? demo.updatedAt,
          ...organizationLabel(demoOrganizations[index], null),
          count: 1,
          detail: [demo.productLabel, demo.outcome].filter(Boolean).join(" · "),
        });
      });
    }
    const linkedByDate = new Map<string, number>();
    for (const row of linkedRows) {
      linkedByDate.set(row.activityDate, (linkedByDate.get(row.activityDate) ?? 0) + row.count);
    }
    let recordedTotal = 0;
    const manualRows = logs.flatMap((log) => {
      const total = metricEntryCount(args.metric, log);
      recordedTotal += total;
      const unspecified = Math.max(0, total - (linkedByDate.get(log.activityDate) ?? 0));
      return unspecified
        ? [
            {
              id: `manual:${log._id}:${args.metric}`,
              recordType: "manual" as const,
              activityDate: log.activityDate,
              occurredAt: log.updatedAt,
              primaryLabel: "Unspecified manual activity",
              secondaryLabel: "Typed into the daily log, or the record was deleted",
              count: unspecified,
              detail: log.notes,
            },
          ]
        : [];
    });
    const identifiedTotal = linkedRows.reduce((sum, row) => sum + row.count, 0);
    const records = [...linkedRows, ...manualRows].sort(
      (left, right) =>
        right.activityDate.localeCompare(left.activityDate) ||
        right.occurredAt.localeCompare(left.occurredAt),
    );
    const reconciliation = reconcileActivityCounts(recordedTotal, identifiedTotal);

    return {
      metric: args.metric,
      subject: mapUser(subject),
      range: { dateFrom: args.dateFrom, dateTo: args.dateTo, timeZone },
      summary: {
        ...reconciliation,
        totalValueZar: null,
        breakdown: [
          { name: "Identified", value: identifiedTotal },
          { name: "Unspecified", value: reconciliation.unspecifiedTotal },
        ],
      },
      page: paginateActivityReport(records, args.cursor),
    };
  },
});
