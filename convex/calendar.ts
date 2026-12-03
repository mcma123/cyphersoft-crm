import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import { getWorkspaceTimeZone, localDateTimeToUtc, tryGetDemoTiming } from "./demoScheduling";
import { requirePastOrTodayDate } from "./activityCounters";
import { recordedMeetingNote, recordedMeetingWallTimes } from "./recordedMeetings.lib";
import { logMeetingOnRecord, meetingRecordKindValidator, resolveMeetingRecord } from "./recordedMeetings";
import { resolveOwnerSelection } from "./ownerSelection.lib";
import { internal } from "./_generated/api";
import {
  MAX_MEETING_ATTENDEES,
  canManageMeetingAttendees,
  diffAttendees,
  mapGoogleAttendees,
  nextAttendeeLabel,
  splitTeamEmails,
  normalizeEmail,
  sameSet,
} from "./meetingAttendees.lib";
import { getAuthUserId } from "@convex-dev/auth/server";
import { meetingInviteUid, zonedTimeToUtc } from "./bookingSlots.lib";
import {
  canAccessOrganizationManagementModule,
  requireCalendarDeleter,
  requireCalendarEditor,
  requireCalendarViewer,
  requireDemoViewer,
  requireOrganizationManagementAccess,
} from "./organizationManagementAccess";
import { itemEnd, overlappingItems } from "./scheduleConflicts.lib";
import { loadBusyItemsForUser } from "./calendarBusy";
import { calendarInstant } from "./calendarBusy.lib";
import { calendarBlockScopeValidator, calendarConferenceProviderValidator } from "./organizationManagementValidators";
import {
  meetingSenderEmail,
  canAccessMeetingLink,
  isBookingReadyConnection,
  canOpenMeetAccess,
  normalizeAttendeeEmails,
  toWorkspaceWallTime,
  normalizeMeetingDuration,
  normalizeOptionalAttendeeEmail,
} from "./calendarIntegration.lib";
import { externalDisplayName, normalizeOwnerName } from "./ownerMatching.lib";
import { calendarInvitationAttempt, safeWriteEmailAttempt } from "./emailLog";
import { canAttachDemoMeeting, shouldProjectDemo } from "./demoBooking.lib";
import { selectUpcomingMeetings, type ReminderDemo } from "./meetingReminders.lib";
import { buildEmailFrom } from "./emailSenderSettings.lib";
import { loadCompanyProfile } from "./companyProfile";

const sourceTypes = ["meeting", "demo", "task_reminder", "follow_up", "blocked_time"] as const;
const locationModes = ["Video", "Onsite", "Phone", "Unspecified"] as const;
type SourceType = (typeof sourceTypes)[number];
type LocationMode = (typeof locationModes)[number];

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

function normalizeSourceType(value: string | undefined): SourceType {
  if (!value) {
    return "meeting";
  }

  if (!sourceTypes.includes(value as (typeof sourceTypes)[number])) {
    throw new ConvexError("Calendar source type is invalid.");
  }

  return value as SourceType;
}

function normalizeLocationMode(value: string | undefined): LocationMode {
  return locationModes.includes((value ?? "") as LocationMode)
    ? (value as LocationMode)
    : "Unspecified";
}

export function toDemoCalendarEvent(
  document: Doc<"crm_demos">,
  organizationMap: Map<string, Doc<"crm_organizations">>,
) {
  const organizationName = organizationMap.get(document.organizationId)?.name ?? "Unknown organization";
  return {
    id: `demo:${document._id}`,
    title: `${organizationName} demo`,
    startAt: document.scheduledAt ?? `${document.scheduledDate}T${document.scheduledTime}`,
    endAt: null,
    ownerUserId: document.salespersonUserId ?? null,
    ownerName: document.salespersonName,
    attendeeLabel: document.attendees.join(", ") || null,
    sourceType: "demo",
    sourceId: document._id,
    locationMode:
      document.type === "Onsite" ? "Onsite" : document.type === "Phone" ? "Phone" : "Video",
    notes: document.productLabel || null,
    conferenceProvider: null,
    attendeeEmails: [],
    attendeeUserIds: [],
    durationMinutes: null,
    joinUrl: null,
    providerManageUrl: null,
    linkStatus: "none",
    eventStatus: "scheduled",
    invitationStatus: "not_applicable",
    sendInvitations: false,
    canJoin: false,
    canManageInvitations: false,
    blockScope: null,
    recorded: false,
  } as const;
}

export function toTaskCalendarEvent(document: Doc<"crm_tasks">) {
  const sourceType = document.type === "Follow-up" ? "follow_up" : "task_reminder";
  // A due time is already workspace wall time (YYYY-MM-DDTHH:mm, like toWorkspaceWallTime), so the
  // task shows at its due time; older tasks keep the reminder or 09:00 on the due day.
  const startAt =
    document.dueDate && document.dueTime
      ? `${document.dueDate}T${document.dueTime}`
      : document.reminderAt || (document.dueDate ? `${document.dueDate}T09:00:00.000Z` : "");
  if (!startAt) {
    return null;
  }

  return {
    id: `task:${document._id}`,
    title: document.title,
    startAt,
    endAt: null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    attendeeLabel: null,
    sourceType,
    sourceId: document._id,
    locationMode: "Unspecified",
    notes: document.linkedEntityLabel || null,
    conferenceProvider: null,
    attendeeEmails: [],
    attendeeUserIds: [],
    durationMinutes: null,
    joinUrl: null,
    providerManageUrl: null,
    linkStatus: "none",
    eventStatus: "scheduled",
    invitationStatus: "not_applicable",
    sendInvitations: false,
    canJoin: false,
    canManageInvitations: false,
    blockScope: null,
    recorded: false,
  } as const;
}

export function isCalendarProjection<T>(value: T | null): value is T {
  return value !== null;
}

export function toCalendarEvent(document: Doc<"crm_calendar_events">, viewer: Doc<"users">) {
  const isOrganizer = document.createdByUserId === viewer._id;
  const isAdministrator = viewer.profileKey === "admin";
  const canJoin = canAccessMeetingLink({
    hasConferenceProvider: Boolean(document.conferenceProvider),
    viewerUserId: String(viewer._id),
    viewerEmail: viewer.email,
    viewerIsAdministrator: isAdministrator,
    createdByUserId: String(document.createdByUserId),
    attendeeUserIds: (document.attendeeUserIds ?? []).map(String),
    attendeeEmails: document.attendeeEmails,
  });
  const canManageInvitations = isOrganizer;
  return {
    id: document._id,
    title: document.title,
    startAt: document.startAt,
    endAt: document.endAt || null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    attendeeLabel: document.attendeeLabel || null,
    sourceType: document.sourceType,
    sourceId: document.sourceId || null,
    locationMode: document.locationMode,
    notes: document.notes || null,
    conferenceProvider: document.conferenceProvider ?? null,
    attendeeEmails: canJoin ? (document.attendeeEmails ?? []) : [],
    attendeeUserIds: canJoin ? (document.attendeeUserIds ?? []) : [],
    durationMinutes: document.durationMinutes ?? null,
    joinUrl: canJoin ? (document.joinUrl ?? null) : null,
    providerManageUrl: isOrganizer || isAdministrator ? (document.providerManageUrl ?? null) : null,
    linkStatus: document.linkStatus ?? "none",
    eventStatus: document.eventStatus ?? "scheduled",
    invitationStatus: document.invitationStatus ?? "not_applicable",
    sendInvitations: document.sendInvitations ?? true,
    canJoin,
    canManageInvitations,
    blockScope: document.blockScope ?? null,
    // Entered after it happened (recordPastMeeting); no invitations were sent.
    recorded: Boolean(document.recordedHeldAt),
    relatedRecordType: document.relatedRecordType ?? null,
    relatedRecordId: document.relatedRecordId ?? null,
    // On Google Calendar: a Meet meeting, or a meeting without a video link copied there.
    onGoogleCalendar: Boolean(
      (document.conferenceProvider === "google_meet" && document.providerEventId) || document.googleEventId,
    ),
    // Why a meeting without a video link could not be added to Google Calendar (organizer only).
    googleSyncError:
      isOrganizer && document.googleSyncStatus === "failed" ? (document.googleSyncError ?? "Unknown error") : null,
  };
}

async function resolveOwnerUserIdByName(ctx: MutationCtx, ownerName: string) {
  const normalizedName = ownerName.trim().toLowerCase();
  if (!normalizedName) {
    return null;
  }

  const users = await ctx.db
    .query("users")
    .withIndex("by_status", (builder) => builder.eq("status", "active"))
    .collect();

  const match = users.find((user) => user.fullName.trim().toLowerCase() === normalizedName);
  return match?._id ?? null;
}

async function appendCalendarAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    calendarEventId: Id<"crm_calendar_events">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "calendar",
    aggregateId: input.calendarEventId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "calendar" },
  });
}

async function requireCalendarActorById(
  ctx: QueryCtx | MutationCtx,
  actorUserId: Id<"users">,
  action: "view" | "edit" | "delete",
) {
  const actor = await ctx.db.get(actorUserId);
  if (!actor || actor.status !== "active") {
    throw new ConvexError("Authenticated user is not active.");
  }
  if (!canAccessOrganizationManagementModule(actor.profileKey, "calendar", action)) {
    throw new ConvexError(`You do not have permission to ${action} calendar.`);
  }
  return actor;
}

/** The organizer's Google connection when it is connected, else null. */
async function connectedGoogle(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const connection = await ctx.db
    .query("calendar_provider_connections")
    .withIndex("by_user_provider", (q) => q.eq("userId", userId).eq("provider", "google_meet"))
    .unique();
  return connection?.status === "connected" ? connection : null;
}

/**
 * The organizer's connection behind a meeting: its video provider's, or Google's for a meeting
 * without a video link that was copied to Google Calendar (googleEventId).
 */
async function organizerConnection(ctx: QueryCtx | MutationCtx, event: Doc<"crm_calendar_events">) {
  const provider = event.conferenceProvider ?? (event.googleEventId ? "google_meet" : null);
  if (!provider) return null;
  return await ctx.db
    .query("calendar_provider_connections")
    .withIndex("by_user_provider", (q) => q.eq("userId", event.createdByUserId).eq("provider", provider))
    .unique();
}

export const getCalendarIntegrationStatus = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireOrganizationManagementAccess(ctx, "calendar", "edit");
    const connections = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) => builder.eq("userId", actor._id))
      .collect();

    return ["google_meet", "zoom"].map((provider) => {
      const connection = connections.find((item) => item.provider === provider);
      return {
        provider,
        status: connection?.status ?? "disconnected",
        providerEmail: connection?.providerEmail ?? null,
        connectedAt: connection?.connectedAt ?? null,
        // Google only: booking links need the free/busy permission granted on (re)connect.
        bookingReady: isBookingReadyConnection(connection),
        // Google only: Meet links can be set to Open (no "let in") once this permission is granted.
        meetAccessReady: canOpenMeetAccess(connection),
      };
    });
  },
});

export const searchMeetingAttendees = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationManagementAccess(ctx, "calendar", "edit");
    const search = args.query.trim().toLowerCase();
    if (search.length < 2) return [];

    const [users, contacts, leads] = await Promise.all([
      ctx.db
        .query("users")
        .withIndex("by_status", (builder) => builder.eq("status", "active"))
        .collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_leads").collect(),
    ]);
    const results = [
      ...users
        .filter((user) => user._id !== actor._id)
        .map((user) => ({
          id: String(user._id),
          userId: user._id,
          kind: "user" as const,
          label: user.fullName,
          detail: "Internal team member",
          email: normalizeOptionalAttendeeEmail(user.email),
        })),
      ...contacts.map((contact) => ({
        id: String(contact._id),
        userId: null,
        kind: "contact" as const,
        label: contact.fullName,
        detail: contact.title || contact.department || "Contact",
        email: normalizeOptionalAttendeeEmail(contact.email),
      })),
      ...leads.map((lead) => ({
        id: String(lead._id),
        userId: null,
        kind: "lead" as const,
        label: lead.name,
        detail: lead.company || "Lead",
        email: normalizeOptionalAttendeeEmail(lead.email),
      })),
    ].filter((item) =>
      [item.label, item.detail, item.email ?? ""].join(" ").toLowerCase().includes(search),
    );

    const seen = new Set<string>();
    return results
      .filter((item) => {
        const key = item.kind === "user" ? "user:" + item.id : "email:" + item.email;
        if (!item.email && item.kind !== "user") return false;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 20);
  },
});

export const storeOAuthState = internalMutation({
  args: {
    actorUserId: v.id("users"),
    provider: calendarConferenceProviderValidator,
    stateHash: v.string(),
    expiresAt: v.string(),
  },
  handler: async (ctx, args) => {
    await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const existing = await ctx.db
      .query("calendar_oauth_states")
      .withIndex("by_expiresAt", (builder) => builder.lt("expiresAt", new Date().toISOString()))
      .collect();
    for (const state of existing) await ctx.db.delete(state._id);
    return ctx.db.insert("calendar_oauth_states", {
      userId: args.actorUserId,
      provider: args.provider,
      stateHash: args.stateHash,
      expiresAt: args.expiresAt,
      createdAt: new Date().toISOString(),
    });
  },
});

export const consumeOAuthState = internalMutation({
  args: { stateHash: v.string(), provider: calendarConferenceProviderValidator },
  handler: async (ctx, args) => {
    const state = await ctx.db
      .query("calendar_oauth_states")
      .withIndex("by_stateHash", (builder) => builder.eq("stateHash", args.stateHash))
      .unique();
    if (!state || state.provider !== args.provider) return null;
    await ctx.db.delete(state._id);
    if (state.expiresAt <= new Date().toISOString()) return null;
    return { userId: state.userId };
  },
});

export const upsertProviderConnection = internalMutation({
  args: {
    actorUserId: v.id("users"),
    provider: calendarConferenceProviderValidator,
    providerAccountId: v.string(),
    providerEmail: v.string(),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const now = new Date().toISOString();
    const accountConnections = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_provider_account", (builder) =>
        builder.eq("provider", args.provider).eq("providerAccountId", args.providerAccountId),
      )
      .collect();
    if (accountConnections.some((connection) => connection.userId !== actor._id)) {
      throw new ConvexError("This provider account is already connected to another CRM user.");
    }
    const existing = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", actor._id).eq("provider", args.provider),
      )
      .unique();
    const values = {
      providerAccountId: args.providerAccountId,
      providerEmail: args.providerEmail,
      encryptedAccessToken: args.encryptedAccessToken,
      encryptedRefreshToken: args.encryptedRefreshToken,
      accessTokenExpiresAt: args.accessTokenExpiresAt,
      scopes: args.scopes,
      status: "connected" as const,
      updatedAt: now,
    };
    const id = existing
      ? (await ctx.db.patch(existing._id, values), existing._id)
      : await ctx.db.insert("calendar_provider_connections", {
          userId: actor._id,
          provider: args.provider,
          connectedAt: now,
          ...values,
        });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.provider_connected",
      aggregateType: "calendar",
      aggregateId: String(id),
      detail: `${actor.fullName} connected ${args.provider === "zoom" ? "Zoom" : "Google Calendar"}.`,
      data: { provider: args.provider, providerEmail: args.providerEmail },
      metadata: null,
    });
    return { id };
  },
});

// A provider meeting linked to a demo needs Demo edit permission and an upcoming demo
// without an active meeting.
async function requireDemoAcceptingMeeting(
  ctx: QueryCtx | MutationCtx,
  actor: Doc<"users">,
  demoId: Id<"crm_demos">,
) {
  if (!canAccessOrganizationManagementModule(actor.profileKey, "demos", "edit")) {
    throw new ConvexError("You do not have permission to edit demos.");
  }
  const demo = await ctx.db.get(demoId);
  if (!demo) throw new ConvexError("Demo not found.");
  const linkedEvent = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
  const check = canAttachDemoMeeting(demo, linkedEvent);
  if (!check.ok) throw new ConvexError(check.error);
  return demo;
}

export const getProviderConnectionForAction = internalQuery({
  args: {
    actorUserId: v.id("users"),
    provider: calendarConferenceProviderValidator,
    requestKey: v.optional(v.string()),
    attendeeUserIds: v.optional(v.array(v.id("users"))),
    demoId: v.optional(v.id("crm_demos")),
    // Team meeting: invite every active user.
    wholeTeam: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const teamUserIds = args.wholeTeam
      ? (
          await ctx.db
            .query("users")
            .withIndex("by_status", (q) => q.eq("status", "active"))
            .collect()
        ).map((user) => user._id)
      : [];
    const uniqueAttendeeUserIds = Array.from(new Set([...(args.attendeeUserIds ?? []), ...teamUserIds])).filter(
      (userId) => userId !== actor._id,
    );
    if (uniqueAttendeeUserIds.length > 50) {
      throw new ConvexError("A meeting can have at most 50 internal attendees.");
    }
    const internalAttendees: Array<{
      userId: Id<"users">;
      fullName: string;
      email: string | null;
    }> = [];
    for (const userId of uniqueAttendeeUserIds) {
      const user = await ctx.db.get(userId);
      if (!user || user.status !== "active") {
        throw new ConvexError("One or more selected team members are no longer active.");
      }
      // Invite them at their Emails > Settings address; login emails aren't always real addresses.
      const settings = await ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (q) => q.eq("userId", user._id))
        .unique();
      internalAttendees.push({
        userId: user._id,
        fullName: externalDisplayName(user),
        email:
          normalizeOptionalAttendeeEmail(settings?.emailAddress) ??
          normalizeOptionalAttendeeEmail(user.email),
      });
    }
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", actor._id).eq("provider", args.provider),
      )
      .unique();
    const existingEvent = args.requestKey
      ? await ctx.db
          .query("crm_calendar_events")
          .withIndex("by_creator_requestKey", (builder) =>
            builder.eq("createdByUserId", actor._id).eq("requestKey", args.requestKey),
          )
          .unique()
      : null;
    // Retries of an already-stored meeting return it unchanged; new demo meetings are checked
    // before anything is created at the provider.
    if (args.demoId && !existingEvent) await requireDemoAcceptingMeeting(ctx, actor, args.demoId);
    return {
      actor,
      connection,
      existingEvent,
      internalAttendees,
      timeZone: await getWorkspaceTimeZone(ctx),
    };
  },
});

export const updateProviderTokens = internalMutation({
  args: {
    connectionId: v.id("calendar_provider_connections"),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.optional(v.string()),
    accessTokenExpiresAt: v.string(),
  },
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) throw new ConvexError("Calendar provider connection was not found.");
    await ctx.db.patch(args.connectionId, {
      encryptedAccessToken: args.encryptedAccessToken,
      ...(args.encryptedRefreshToken ? { encryptedRefreshToken: args.encryptedRefreshToken } : {}),
      accessTokenExpiresAt: args.accessTokenExpiresAt,
      status: "connected",
      updatedAt: new Date().toISOString(),
    });
  },
});

export const markProviderReauthorizationRequired = internalMutation({
  args: { connectionId: v.id("calendar_provider_connections") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.connectionId)) {
      await ctx.db.patch(args.connectionId, {
        status: "reauthorization_required",
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

export const removeProviderConnection = internalMutation({
  args: {
    actorUserId: v.id("users"),
    provider: calendarConferenceProviderValidator,
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", actor._id).eq("provider", args.provider),
      )
      .unique();
    if (!connection) return { disconnected: false };
    await ctx.db.delete(connection._id);
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.provider_disconnected",
      aggregateType: "calendar",
      aggregateId: String(connection._id),
      detail: `${actor.fullName} disconnected ${args.provider === "zoom" ? "Zoom" : "Google Calendar"}.`,
      data: { provider: args.provider },
      metadata: null,
    });
    return { disconnected: true };
  },
});

export const removeZoomConnectionByProviderAccount = internalMutation({
  args: { providerAccountId: v.string() },
  handler: async (ctx, args) => {
    const connections = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_provider_account", (builder) =>
        builder.eq("provider", "zoom").eq("providerAccountId", args.providerAccountId),
      )
      .collect();
    for (const connection of connections) {
      const actor = await ctx.db.get(connection.userId);
      await ctx.db.delete(connection._id);
      await appendAdminAuditEvent(ctx, {
        occurredAt: new Date().toISOString(),
        actorUserId: connection.userId,
        actorDisplayName: actor?.fullName ?? connection.providerEmail,
        eventType: "calendar.provider_disconnected",
        aggregateType: "calendar",
        aggregateId: String(connection._id),
        detail: "Zoom deauthorized the connected calendar integration.",
        data: { provider: "zoom", reason: "provider_deauthorization" },
        metadata: null,
      });
    }
    return { disconnected: connections.length };
  },
});

export const persistMeetingFromAction = internalMutation({
  args: {
    actorUserId: v.id("users"),
    requestKey: v.string(),
    title: v.string(),
    startAt: v.string(),
    endAt: v.string(),
    attendeeLabel: v.string(),
    attendeeEmails: v.array(v.string()),
    attendeeUserIds: v.array(v.id("users")),
    durationMinutes: v.number(),
    locationMode: v.string(),
    notes: v.string(),
    conferenceProvider: v.optional(calendarConferenceProviderValidator),
    providerMeetingId: v.optional(v.string()),
    providerCalendarId: v.optional(v.string()),
    providerEventId: v.optional(v.string()),
    joinUrl: v.optional(v.string()),
    providerManageUrl: v.optional(v.string()),
    blockScope: v.optional(calendarBlockScopeValidator),
    linkStatus: v.union(
      v.literal("none"),
      v.literal("provisioning"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    invitationStatus: v.union(
      v.literal("not_applicable"),
      v.literal("provider_managed"),
      v.literal("pending"),
      v.literal("sent"),
      v.literal("partial"),
      v.literal("failed"),
    ),
    sendInvitations: v.boolean(),
    demoId: v.optional(v.id("crm_demos")),
    // Google Meet only: whether the link was created Open (createOpenMeetSpace) and why not.
    meetAccess: v.optional(v.union(v.literal("open"), v.literal("failed"))),
    meetAccessError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const existing = await ctx.db
      .query("crm_calendar_events")
      .withIndex("by_creator_requestKey", (builder) =>
        builder.eq("createdByUserId", actor._id).eq("requestKey", args.requestKey),
      )
      .unique();
    if (existing) {
      return {
        calendarEventId: existing._id,
        joinUrl: existing.joinUrl ?? null,
        alreadyCreated: true,
      };
    }

    if (args.demoId) await requireDemoAcceptingMeeting(ctx, actor, args.demoId);
    const now = new Date().toISOString();
    const id = await ctx.db.insert("crm_calendar_events", {
      title: args.title,
      startAt: args.startAt,
      endAt: args.endAt,
      ownerUserId: actor._id,
      ownerName: actor.fullName,
      attendeeLabel: args.attendeeLabel,
      // A demo's online meeting is the demo's calendar entry (see listCalendarEvents).
      sourceType: args.demoId ? "demo" : "meeting",
      sourceId: args.demoId ?? "",
      ...(args.blockScope ? { blockScope: args.blockScope } : {}),
      locationMode: normalizeLocationMode(args.locationMode),
      notes: args.notes,
      conferenceProvider: args.conferenceProvider,
      attendeeEmails: args.attendeeEmails,
      attendeeUserIds: args.attendeeUserIds,
      durationMinutes: args.durationMinutes,
      providerMeetingId: args.providerMeetingId,
      providerCalendarId: args.providerCalendarId,
      providerEventId: args.providerEventId,
      joinUrl: args.joinUrl,
      providerManageUrl: args.providerManageUrl,
      linkStatus: args.linkStatus,
      ...(args.meetAccess ? { meetAccess: args.meetAccess } : {}),
      ...(args.meetAccessError ? { meetAccessError: args.meetAccessError.slice(0, 300) } : {}),
      eventStatus: "scheduled",
      invitationStatus: args.invitationStatus,
      sendInvitations: args.sendInvitations,
      requestKey: args.requestKey,
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_created",
      calendarEventId: id,
      detail: `Created calendar event ${args.title}.`,
      data: {
        sourceType: args.demoId ? "demo" : "meeting",
        demoId: args.demoId ?? null,
        ownerName: actor.fullName,
        conferenceProvider: args.conferenceProvider ?? null,
      },
    });
    if (args.demoId) {
      await ctx.db.patch(args.demoId, { calendarEventId: id, updatedAt: now, updatedByUserId: actor._id });
    }
    return { calendarEventId: id, joinUrl: args.joinUrl ?? null, alreadyCreated: false };
  },
});

export const prepareMeetingCancellation = internalQuery({
  args: { actorUserId: v.id("users"), calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor || actor.status !== "active")
      throw new ConvexError("Authenticated user is not active.");
    const event = await ctx.db.get(args.calendarEventId);
    if (!event) throw new ConvexError("Calendar event not found.");
    const ownsMeeting = event.createdByUserId === actor._id;
    const canDelete = canAccessOrganizationManagementModule(actor.profileKey, "calendar", "delete");
    const canEdit = canAccessOrganizationManagementModule(actor.profileKey, "calendar", "edit");
    if ((!ownsMeeting || !canEdit) && !canDelete) {
      throw new ConvexError("You may only cancel meetings you created.");
    }
    const connection = await organizerConnection(ctx, event);
    return { actor, event, connection, timeZone: await getWorkspaceTimeZone(ctx) };
  },
});

export const prepareMeetingInvitationDelivery = internalQuery({
  args: { actorUserId: v.id("users"), calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.createdByUserId !== actor._id || !event.conferenceProvider) {
      throw new ConvexError("Provider meeting was not found or is not owned by you.");
    }
    if (event.eventStatus === "cancelled") {
      throw new ConvexError("Invitations cannot be sent for a cancelled meeting.");
    }
    if (!(event.attendeeEmails ?? []).length) {
      throw new ConvexError("Add an attendee with an email address before sending invitations.");
    }
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", event.createdByUserId).eq("provider", event.conferenceProvider!),
      )
      .unique();
    return { actor, event, connection, timeZone: await getWorkspaceTimeZone(ctx) };
  },
});

export const markMeetingCancelled = internalMutation({
  args: { actorUserId: v.id("users"), calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const prepared = await (async () => {
      const actor = await ctx.db.get(args.actorUserId);
      const event = await ctx.db.get(args.calendarEventId);
      if (!actor || actor.status !== "active" || !event) {
        throw new ConvexError("Calendar meeting was not found.");
      }
      const ownsMeeting = event.createdByUserId === actor._id;
      const allowed =
        (ownsMeeting && canAccessOrganizationManagementModule(actor.profileKey, "calendar", "edit")) ||
        canAccessOrganizationManagementModule(actor.profileKey, "calendar", "delete");
      if (!allowed) throw new ConvexError("You do not have permission to cancel this meeting.");
      return { actor, event };
    })();
    if (prepared.event.eventStatus === "cancelled") return { cancelled: false };
    const now = new Date().toISOString();
    await ctx.db.patch(args.calendarEventId, {
      eventStatus: "cancelled",
      cancelledAt: now,
      updatedAt: now,
      updatedByUserId: prepared.actor._id,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: prepared.actor._id,
      actorDisplayName: prepared.actor.fullName,
      eventType: "calendar.event_cancelled",
      calendarEventId: args.calendarEventId,
      detail: `Cancelled calendar event ${prepared.event.title}.`,
      data: { conferenceProvider: prepared.event.conferenceProvider ?? null },
    });
    return { cancelled: true };
  },
});

// Demo-linked meetings are cancelled when their demo is cancelled, rescheduled, or deleted.
// The demo mutation has already authorized the change, so these use the meeting owner's
// provider connection without re-checking calendar ownership.
export const prepareDemoMeetingCancellation = internalQuery({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.sourceType !== "demo") return null;
    const connection = event.conferenceProvider
      ? await ctx.db
          .query("calendar_provider_connections")
          .withIndex("by_user_provider", (builder) =>
            builder.eq("userId", event.createdByUserId).eq("provider", event.conferenceProvider!),
          )
          .unique()
      : null;
    return { event, connection, timeZone: await getWorkspaceTimeZone(ctx) };
  },
});

export const markDemoMeetingCancelled = internalMutation({
  args: { calendarEventId: v.id("crm_calendar_events"), actorUserId: v.id("users") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    const actor = await ctx.db.get(args.actorUserId);
    if (!event || event.sourceType !== "demo" || event.eventStatus === "cancelled") {
      return { cancelled: false };
    }
    const now = new Date().toISOString();
    await ctx.db.patch(args.calendarEventId, {
      eventStatus: "cancelled",
      cancelledAt: now,
      updatedAt: now,
      updatedByUserId: args.actorUserId,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: args.actorUserId,
      actorDisplayName: actor?.fullName ?? "CRM user",
      eventType: "calendar.event_cancelled",
      calendarEventId: args.calendarEventId,
      detail: `Cancelled demo meeting ${event.title}.`,
      data: { conferenceProvider: event.conferenceProvider ?? null, demoId: event.sourceId },
    });
    return { cancelled: true };
  },
});

// The calendar UID a meeting's invite.ics uses (Google's own UID for Google Meet meetings).
export const getMeetingInviteUid = internalQuery({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args): Promise<string> => {
    const event = await ctx.db.get(args.calendarEventId);
    return meetingInviteUid(
      {
        calendarEventId: String(args.calendarEventId),
        conferenceProvider: event?.conferenceProvider,
        providerEventId: event?.providerEventId,
      },
      (await loadCompanyProfile(ctx)).emailSenderDomain,
    );
  },
});

// Sender for a meeting's emails: the meeting creator's own address on the company email domain.
export const getMeetingEmailSender = internalQuery({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event) return null;
    const creator = await ctx.db.get(event.createdByUserId);
    if (!creator) return null;
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (index) => index.eq("userId", creator._id))
      .unique();
    const connection = event.conferenceProvider
      ? await ctx.db
          .query("calendar_provider_connections")
          .withIndex("by_user_provider", (builder) =>
            builder.eq("userId", creator._id).eq("provider", event.conferenceProvider!),
          )
          .unique()
      : null;
    const profile = await loadCompanyProfile(ctx);
    const email = meetingSenderEmail(
      {
        settingsEmail: settings?.emailAddress,
        providerEmail: connection?.providerEmail,
        loginEmail: creator.email,
      },
      profile.emailSenderDomain,
    );
    if (!email) return null;
    return { email, from: buildEmailFrom(externalDisplayName(creator), email, profile.companyName) };
  },
});

export const recordMeetingInvitationAttempt = internalMutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    recipientEmail: v.string(),
    kind: v.union(v.literal("invitation"), v.literal("cancellation")),
    status: v.union(v.literal("accepted"), v.literal("failed")),
    providerMessageId: v.optional(v.string()),
    lastError: v.string(),
    // Email log details: the From address, subject, and Resend error code/status of this attempt.
    senderEmail: v.optional(v.string()),
    subject: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorStatus: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("calendar_meeting_invitations")
      .withIndex("by_event_recipient_kind", (builder) =>
        builder
          .eq("calendarEventId", args.calendarEventId)
          .eq("recipientEmail", args.recipientEmail)
          .eq("kind", args.kind),
      )
      .unique();
    const values = {
      status: args.status,
      providerMessageId: args.providerMessageId,
      lastError: args.lastError.slice(0, 1_000),
      attemptCount: (existing?.attemptCount ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    let invitationId = existing?._id;
    if (existing) await ctx.db.patch(existing._id, values);
    else {
      invitationId = await ctx.db.insert("calendar_meeting_invitations", {
        calendarEventId: args.calendarEventId,
        recipientEmail: args.recipientEmail,
        kind: args.kind,
        ...values,
      });
    }
    const invitation = invitationId ? await ctx.db.get(invitationId) : null;
    if (invitation) {
      await safeWriteEmailAttempt(
        ctx,
        () => calendarInvitationAttempt(ctx, invitation, {
          senderEmail: args.senderEmail,
          subject: args.subject,
          errorCode: args.errorCode,
          errorStatus: args.errorStatus,
        }),
      );
    }
  },
});

export const setMeetingInvitationStatus = internalMutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    invitationStatus: v.union(
      v.literal("not_applicable"),
      v.literal("provider_managed"),
      v.literal("pending"),
      v.literal("sent"),
      v.literal("partial"),
      v.literal("failed"),
    ),
  },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.calendarEventId)) {
      await ctx.db.patch(args.calendarEventId, {
        invitationStatus: args.invitationStatus,
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

export const getFailedMeetingInvitations = internalQuery({
  args: { actorUserId: v.id("users"), calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.createdByUserId !== actor._id || !event.conferenceProvider) {
      throw new ConvexError("Provider meeting was not found or is not owned by you.");
    }
    if (event.eventStatus === "cancelled") {
      throw new ConvexError("Invitations cannot be retried for a cancelled meeting.");
    }
    const attempts = await ctx.db
      .query("calendar_meeting_invitations")
      .withIndex("by_event_kind", (builder) =>
        builder.eq("calendarEventId", event._id).eq("kind", "invitation"),
      )
      .collect();
    const failed = new Set(
      attempts
        .filter((attempt) => attempt.status === "failed")
        .map((attempt) => attempt.recipientEmail),
    );
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", event.createdByUserId).eq("provider", event.conferenceProvider!),
      )
      .unique();
    return {
      actor,
      event,
      connection,
      recipientEmails: event.attendeeEmails?.filter((email) => failed.has(email)) ?? [],
      timeZone: await getWorkspaceTimeZone(ctx),
    };
  },
});

export const getMeetingForLinkRefresh = internalQuery({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.conferenceProvider !== "google_meet") return null;
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (builder) =>
        builder.eq("userId", event.createdByUserId).eq("provider", "google_meet"),
      )
      .unique();
    return { event, connection };
  },
});

export const updateMeetingLink = internalMutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    joinUrl: v.string(),
    linkStatus: v.union(v.literal("ready"), v.literal("failed")),
  },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.calendarEventId)) {
      await ctx.db.patch(args.calendarEventId, {
        joinUrl: args.joinUrl || undefined,
        linkStatus: args.linkStatus,
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

function isUpcomingDemo(demo: Doc<"crm_demos">) {
  return demo.status === "Scheduled" || demo.status === "Rescheduled";
}

function matchesViewerName(viewer: Doc<"users">, name: string | undefined) {
  const normalized = normalizeOwnerName(name);
  if (!normalized) return false;
  return [viewer.fullName, viewer.fullName.trim().split(/\s+/)[0], viewer.username].some(
    (candidate) => normalizeOwnerName(candidate) === normalized,
  );
}

/**
 * The Calendar person filter: what the person owns plus the meetings and demos they were added to.
 * Without a name every item matches.
 */
export async function personFilter(ctx: QueryCtx, ownerName: string | undefined) {
  const activeUsers = await ctx.db
    .query("users")
    .withIndex("by_status", (builder) => builder.eq("status", "active"))
    .collect();
  const personIds = new Set<string>();
  if (ownerName) {
    for (const user of activeUsers) if (user.fullName === ownerName) personIds.add(String(user._id));
  }
  const involvesPerson = (itemOwnerName: string, attendeeUserIds?: readonly string[]) =>
    !ownerName ||
    itemOwnerName === ownerName ||
    (attendeeUserIds ?? []).some((userId) => personIds.has(String(userId)));
  return { activeUsers, involvesPerson };
}

/**
 * Meetings and demos still to come, earliest first: the Home dashboard's Upcoming Meetings count
 * and the Calendar's Upcoming list. Administrators and sales managers see everyone's; other users
 * see meetings they own, organise, or attend and their own demos. Task reminders are not meetings.
 */
export async function loadUpcomingMeetings(
  ctx: QueryCtx,
  viewer: Doc<"users">,
  ownerName?: string,
) {
  const { involvesPerson } = await personFilter(ctx, ownerName);
  const [calendarEvents, demos, organizations] = await Promise.all([
    ctx.db.query("crm_calendar_events").collect(),
    ctx.db.query("crm_demos").collect(),
    ctx.db.query("crm_organizations").collect(),
  ]);
  const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
  const timeZone = await getWorkspaceTimeZone(ctx);
  const nowLocal = toWorkspaceWallTime(new Date().toISOString(), timeZone);
  const seesEveryone = viewer.profileKey === "admin" || viewer.profileKey === "sales_manager";
  const activeEvents = calendarEvents.filter((event) => event.eventStatus !== "cancelled");
  const activeEventIds = new Set(activeEvents.map((event) => String(event._id)));

  const meetings = activeEvents
    .filter(
      (event) =>
        event.sourceType === "meeting" || event.sourceType === "demo" || event.sourceType === "blocked_time",
    )
    .filter(
      (event) =>
        seesEveryone ||
        event.blockScope === "team" ||
        event.ownerUserId === viewer._id ||
        event.createdByUserId === viewer._id ||
        (event.attendeeUserIds ?? []).includes(viewer._id),
    )
    .filter((event) => event.blockScope === "team" || involvesPerson(event.ownerName, event.attendeeUserIds))
    .map((event) => toCalendarEvent(event, viewer));
  const demoMeetings = demos
    .filter((demo) => isUpcomingDemo(demo) && shouldProjectDemo(demo, activeEventIds))
    .filter(
      (demo) =>
        seesEveryone ||
        (demo.attendeeUserIds ?? []).includes(viewer._id) ||
        (demo.salespersonUserId
          ? demo.salespersonUserId === viewer._id
          : matchesViewerName(viewer, demo.salespersonName)),
    )
    .filter((demo) => involvesPerson(demo.salespersonName, demo.attendeeUserIds))
    .map((demo) => toDemoCalendarEvent(demo, organizationMap));

  return [...meetings, ...demoMeetings]
    .map((event) => ({
      ...event,
      startAt: toWorkspaceWallTime(event.startAt, timeZone),
      endAt: event.endAt ? toWorkspaceWallTime(event.endAt, timeZone) : null,
    }))
    .filter((event) => event.startAt >= nowLocal)
    .sort((left, right) => left.startAt.localeCompare(right.startAt));
}

export const listUpcomingMeetings = query({
  // `ownerName` applies the Calendar's person filter (My calendar or a chosen person).
  args: { ownerName: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await requireCalendarViewer(ctx);
    return loadUpcomingMeetings(ctx, actor, args.ownerName || undefined);
  },
});

type EventLeadDetails = {
  leadId: Id<"crm_leads"> | null;
  name: string;
  company: string;
  email: string;
  phone: string;
  mobile: string;
};

function leadDetails(lead: Doc<"crm_leads">): EventLeadDetails {
  return {
    leadId: lead._id,
    name: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name,
    company: lead.company,
    email: lead.email,
    phone: lead.phone,
    mobile: lead.mobile ?? "",
  };
}

/** The lead (or, without one, the deal contact) a demo is booked for. */
async function demoLeadDetails(ctx: QueryCtx, demo: Doc<"crm_demos">): Promise<EventLeadDetails | null> {
  const deal = demo.sourceDealId ? await ctx.db.get(demo.sourceDealId) : null;
  const leadId = demo.sourceLeadId ?? deal?.sourceLeadId;
  const lead = leadId ? await ctx.db.get(leadId) : null;
  if (lead) return leadDetails(lead);
  const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
  if (deal && (deal.contactEmail || deal.contactName)) {
    return {
      leadId: null,
      name: deal.contactName || contact?.fullName || "",
      company: deal.account,
      email: deal.contactEmail || contact?.email || "",
      phone: contact?.phone ?? "",
      mobile: contact?.mobile ?? "",
    };
  }
  if (contact) {
    const organization = await ctx.db.get(demo.organizationId);
    return {
      leadId: null,
      name: contact.fullName,
      company: organization?.name ?? "",
      email: contact.email,
      phone: contact.phone ?? "",
      mobile: contact.mobile ?? "",
    };
  }
  return null;
}

/**
 * Calendar "View details": who the meeting is with, so the salesperson does not have to open
 * Leads. Demos (and their online meetings) use the demo's lead or deal contact; other meetings use
 * a guest email that belongs to exactly one lead.
 */
export const getEventLeadDetails = query({
  args: { eventId: v.string() },
  handler: async (ctx, args): Promise<EventLeadDetails | null> => {
    await requireCalendarViewer(ctx);
    if (args.eventId.startsWith("task:")) return null;
    if (args.eventId.startsWith("demo:")) {
      const demoId = ctx.db.normalizeId("crm_demos", args.eventId.slice(5));
      const demo = demoId ? await ctx.db.get(demoId) : null;
      return demo ? demoLeadDetails(ctx, demo) : null;
    }
    const eventId = ctx.db.normalizeId("crm_calendar_events", args.eventId);
    const event = eventId ? await ctx.db.get(eventId) : null;
    if (!event) return null;
    if (event.sourceType === "demo" && event.sourceId) {
      const demoId = ctx.db.normalizeId("crm_demos", event.sourceId);
      const demo = demoId ? await ctx.db.get(demoId) : null;
      if (demo) return demoLeadDetails(ctx, demo);
    }
    const guests = new Set(
      (event.attendeeEmails ?? []).map((email) => email.trim().toLowerCase()).filter(Boolean),
    );
    if (!guests.size) return null;
    const leads = (await ctx.db.query("crm_leads").collect()).filter((lead) =>
      guests.has(lead.email.trim().toLowerCase()),
    );
    return leads.length === 1 ? leadDetails(leads[0]) : null;
  },
});

export const listCalendarEvents = query({
  args: {
    ownerName: v.optional(v.string()),
    sourceType: v.optional(v.string()),
    dateFrom: v.optional(v.string()),
    dateTo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarViewer(ctx);
    const [calendarEvents, demos, tasks, organizations] = await Promise.all([
      ctx.db.query("crm_calendar_events").collect(),
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_organizations").collect(),
    ]);

    const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
    // Meetings and demos are UTC instants; show them in the workspace time zone (tasks unchanged).
    const timeZone = await getWorkspaceTimeZone(ctx);
    const local = <T extends { startAt: string; endAt: string | null }>(event: T): T => ({
      ...event,
      startAt: toWorkspaceWallTime(event.startAt, timeZone),
      endAt: event.endAt ? toWorkspaceWallTime(event.endAt, timeZone) : null,
    });
    const activeEventIds = new Set(
      calendarEvents
        .filter((event) => event.eventStatus !== "cancelled")
        .map((event) => String(event._id)),
    );
    // The person filter shows what they own plus the meetings and demos they were added to.
    const { activeUsers, involvesPerson } = await personFilter(ctx, args.ownerName);
    const items = [
      ...calendarEvents
        // Team blocks and team meetings are on everyone's calendar.
        .filter((event) => event.blockScope === "team" || involvesPerson(event.ownerName, event.attendeeUserIds))
        .map((event) => local(toCalendarEvent(event, actor))),
      ...demos
        .filter((demo) => shouldProjectDemo(demo, activeEventIds))
        .filter((demo) => involvesPerson(demo.salespersonName, demo.attendeeUserIds))
        .map((demo) => local(toDemoCalendarEvent(demo, organizationMap))),
      ...tasks
        .filter((task) => task.status !== "Done")
        .map(toTaskCalendarEvent)
        .filter(isCalendarProjection)
        .filter((event) => involvesPerson(event.ownerName)),
    ]
      .filter((event) => event.eventStatus !== "cancelled")
      .filter((event) => (args.sourceType ? event.sourceType === args.sourceType : true))
      .filter((event) => (args.dateFrom ? event.startAt >= args.dateFrom : true))
      .filter((event) => (args.dateTo ? event.startAt <= `${args.dateTo}T23:59:59.999Z` : true))
      .sort((left, right) => left.startAt.localeCompare(right.startAt));

    return {
      events: items,
      summary: {
        totalEvents: items.length,
        meetings: items.filter((event) => event.sourceType === "meeting").length,
        demos: items.filter((event) => event.sourceType === "demo").length,
        reminders: items.filter(
          (event) =>
            event.sourceType !== "meeting" && event.sourceType !== "demo" && event.sourceType !== "blocked_time",
        ).length,
      },
      filters: {
        // Every active person, not only this month's owners, so attendees can be picked too.
        owners: Array.from(
          new Set([...items.map((event) => event.ownerName), ...activeUsers.map((user) => user.fullName)].filter(Boolean)),
        ).sort((a, b) => a.localeCompare(b)),
        sourceTypes,
      },
    };
  },
});

/** Team attendees without the organizer, each still an active user (at most 50). */
async function requireActiveTeamAttendees(
  ctx: MutationCtx,
  actorUserId: Id<"users">,
  userIds: Id<"users">[] | undefined,
) {
  const attendeeUserIds = Array.from(new Set(userIds ?? [])).filter((userId) => userId !== actorUserId);
  if (attendeeUserIds.length > 50) {
    throw new ConvexError("A meeting can have at most 50 internal attendees.");
  }
  for (const userId of attendeeUserIds) {
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") {
      throw new ConvexError("One or more selected team members are no longer active.");
    }
  }
  return attendeeUserIds;
}

/**
 * Records a meeting that already happened (e.g. a short-notice client meeting yesterday) so it shows
 * on the calendar on that day. Never contacts Google/Zoom and never sends invitations or emails.
 * Meetings Booked credits it on the day it took place (recordedHeldAt).
 */
export const recordPastMeeting = mutation({
  args: {
    title: v.string(),
    date: v.string(),
    time: v.string(),
    durationMinutes: v.number(),
    locationMode: v.optional(v.string()),
    // The lead, deal or contact the meeting was with; the meeting is logged on its activity.
    related: v.object({ kind: meetingRecordKindValidator, id: v.string() }),
    // Who held it (Meetings Booked credits them); blank means the person recording it.
    salespersonUserId: v.optional(v.id("users")),
    attendeeUserIds: v.optional(v.array(v.id("users"))),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarEditor(ctx);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const title = normalizeRequiredText(args.title, "Title");
    const date = requirePastOrTodayDate(args.date, timeZone, "Meeting date");
    const time = args.time.trim();
    const heldAt = localDateTimeToUtc(date, time, timeZone);
    if (heldAt > Date.now()) {
      throw new ConvexError("A recorded meeting must have already started. Use New meeting for future meetings.");
    }
    const durationMinutes = normalizeMeetingDuration(args.durationMinutes);
    const { startAt, endAt } = recordedMeetingWallTimes(date, time, durationMinutes);
    const record = await resolveMeetingRecord(ctx, actor, args.related);
    const salesperson = await resolveOwnerSelection(ctx, { ownerUserId: args.salespersonUserId, actor });
    const salespersonUserId = salesperson.ownerUserId ?? actor._id;
    const attendeeUserIds = (await requireActiveTeamAttendees(ctx, actor._id, args.attendeeUserIds)).filter(
      (userId) => userId !== salespersonUserId,
    );
    const locationMode = normalizeLocationMode(args.locationMode);
    const notes = normalizeOptionalText(args.notes);
    const recordedHeldAt = new Date(heldAt).toISOString();
    const now = new Date().toISOString();
    const id = await ctx.db.insert("crm_calendar_events", {
      title,
      startAt,
      endAt,
      ownerUserId: salespersonUserId,
      ownerName: salesperson.ownerName,
      attendeeLabel: record.label,
      attendeeEmails: [],
      attendeeUserIds,
      durationMinutes,
      sourceType: "meeting",
      sourceId: "",
      locationMode,
      notes,
      linkStatus: "none",
      eventStatus: "scheduled",
      invitationStatus: "not_applicable",
      sendInvitations: false,
      recordedHeldAt,
      relatedRecordType: record.kind,
      relatedRecordId: String(record.id),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    // Note text stays out of the audit.
    const auditEventId = await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_created",
      aggregateType: "calendar",
      aggregateId: id,
      detail: `Recorded past meeting ${title} on ${date} ${time} with ${record.label}.`,
      data: {
        sourceType: "meeting",
        ownerName: salesperson.ownerName,
        salespersonUserId,
        recorded: true,
        relatedRecordType: record.kind,
        relatedRecordId: String(record.id),
      },
      metadata: { source: "calendar" },
    });
    await logMeetingOnRecord(ctx, record, {
      salesperson: { userId: salespersonUserId, name: salesperson.ownerName },
      activityDate: date,
      note: recordedMeetingNote({ date, time, locationMode, title, notes }),
      occurredAt: recordedHeldAt,
      timeZone,
      auditEventId,
    });

    return { calendarEventId: id };
  },
});

export const createCalendarEvent = mutation({
  args: {
    title: v.string(),
    startAt: v.string(),
    endAt: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    attendeeLabel: v.optional(v.string()),
    attendeeEmails: v.optional(v.array(v.string())),
    attendeeUserIds: v.optional(v.array(v.id("users"))),
    durationMinutes: v.optional(v.number()),
    sourceType: v.optional(v.string()),
    sourceId: v.optional(v.string()),
    locationMode: v.optional(v.string()),
    notes: v.optional(v.string()),
    // Meetings without a video link: email the guests Google's invitation when the meeting is
    // copied to the organizer's Google Calendar (mirrorMeetingToGoogle).
    sendInvitations: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarEditor(ctx);
    const attendeeUserIds = await requireActiveTeamAttendees(ctx, actor._id, args.attendeeUserIds);
    const now = new Date().toISOString();
    const ownerName = normalizeOptionalText(args.ownerName) || actor.fullName;
    const ownerUserId = await resolveOwnerUserIdByName(ctx, ownerName);
    const id = await ctx.db.insert("crm_calendar_events", {
      title: normalizeRequiredText(args.title, "Title"),
      startAt: normalizeRequiredText(args.startAt, "Start time"),
      endAt: normalizeOptionalText(args.endAt),
      ownerUserId: ownerUserId ?? undefined,
      ownerName,
      attendeeLabel: normalizeOptionalText(args.attendeeLabel),
      attendeeEmails: normalizeAttendeeEmails(args.attendeeEmails ?? []),
      attendeeUserIds,
      durationMinutes:
        args.durationMinutes === undefined
          ? undefined
          : normalizeMeetingDuration(args.durationMinutes),
      sourceType: normalizeSourceType(args.sourceType),
      sourceId: normalizeOptionalText(args.sourceId),
      locationMode: normalizeLocationMode(args.locationMode),
      notes: normalizeOptionalText(args.notes),
      linkStatus: "none",
      eventStatus: "scheduled",
      invitationStatus: "not_applicable",
      sendInvitations: Boolean(args.sendInvitations),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_created",
      calendarEventId: id,
      detail: `Created calendar event ${args.title.trim()}.`,
      data: {
        sourceType: normalizeSourceType(args.sourceType),
        ownerName,
      },
    });

    // Put the meeting in the organizer's Google Calendar too when they have Google connected.
    const mirrored =
      normalizeSourceType(args.sourceType) === "meeting" && (await connectedGoogle(ctx, actor._id));
    if (mirrored) {
      await ctx.scheduler.runAfter(0, internal.calendarIntegrations.mirrorMeetingToGoogle, {
        calendarEventId: id,
        sendUpdates: args.sendInvitations ? "all" : "none",
      });
    }

    // Team members on the new meeting get the "You've been added" notice with an invite.ics, so
    // it reaches their own calendar (desktop Outlook included), not only Google's invitation.
    const notifyUserIds = attendeeUserIds.filter((userId) => userId !== actor._id);
    if (notifyUserIds.length) {
      await ctx.scheduler.runAfter(0, internal.meetingAttendeeEmails.sendAdded, {
        meetingId: String(id),
        userIds: notifyUserIds,
        emails: [],
        addedByName: actor.fullName,
        googleInvite: Boolean(mirrored && args.sendInvitations),
        changeKey: now,
      });
    }

    return { calendarEventId: id };
  },
});

export const deleteCalendarEvent = mutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarDeleter(ctx);
    const existing = await ctx.db.get(args.calendarEventId);
    if (!existing) {
      throw new ConvexError("Calendar event not found.");
    }
    if (existing.conferenceProvider) {
      throw new ConvexError(
        "Provider meetings must be cancelled so the external meeting is removed too.",
      );
    }

    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_deleted",
      calendarEventId: args.calendarEventId,
      detail: `Deleted calendar event ${existing.title}.`,
      data: {
        sourceType: existing.sourceType,
        ownerName: existing.ownerName,
      },
    });

    await ctx.db.delete(args.calendarEventId);
    if (existing.googleEventId) {
      await ctx.scheduler.runAfter(0, internal.calendarIntegrations.deleteGoogleMirror, {
        organizerUserId: existing.createdByUserId,
        googleEventId: existing.googleEventId,
      });
    }
    return { deleted: true };
  },
});


/**
 * A user's meetings starting in [now, until]: the pop-up reminders (30 and 15 minutes before) and
 * the salesperson reminder emails (meetingReminderEmails.ts) share it. Rules live in
 * `selectUpcomingMeetings`: cancelled events never show, a demo's meeting shows only while that demo
 * is still upcoming and linked to it, and demos without an active meeting show themselves.
 */
export async function loadUpcomingMeetingsForUser(
  ctx: QueryCtx,
  user: Doc<"users">,
  now: number,
  until: number,
  timeZone: string,
) {
  const hour = 60 * 60 * 1000;
  // Both stored formats start with the date, so a date-prefix range covers them.
  const fromKey = new Date(now - 24 * hour).toISOString().slice(0, 10);
  const toKey = new Date(until + 24 * hour).toISOString().slice(0, 10);
  const eventDocs = await ctx.db
    .query("crm_calendar_events")
    .withIndex("by_startAt", (index) => index.gte("startAt", fromKey).lte("startAt", `${toKey}T99`))
    .collect();
  const myDemos = await ctx.db
    .query("crm_demos")
    .withIndex("by_salesperson_scheduledAt", (index) =>
      index.eq("salespersonUserId", user._id).gte("scheduledAt", new Date(now).toISOString()).lte("scheduledAt", new Date(until).toISOString()),
    )
    .collect();

  // Other salespeople's demos (without an online meeting) this user was added to.
  const attendingDemos = (
    await ctx.db
      .query("crm_demos")
      .withIndex("by_scheduledDate", (index) => index.gte("scheduledDate", fromKey).lte("scheduledDate", toKey))
      .collect()
  ).filter((demo) => (demo.attendeeUserIds ?? []).includes(user._id));

  // Demos the events point to (another salesperson's demo may invite this user), and the linked
  // meetings of the user's demos even when they fall outside the read range.
  const demoDocs = new Map([...myDemos, ...attendingDemos].map((demo) => [String(demo._id), demo]));
  for (const event of eventDocs) {
    if (event.sourceType !== "demo" || demoDocs.has(event.sourceId)) continue;
    const demoId = ctx.db.normalizeId("crm_demos", event.sourceId);
    const demo = demoId ? await ctx.db.get(demoId) : null;
    if (demo) demoDocs.set(String(demo._id), demo);
  }
  const events = new Map(eventDocs.map((event) => [String(event._id), event]));
  for (const demo of demoDocs.values()) {
    if (!demo.calendarEventId || events.has(String(demo.calendarEventId))) continue;
    const linked = await ctx.db.get(demo.calendarEventId);
    if (linked) events.set(String(linked._id), linked);
  }

  const demos: ReminderDemo[] = [];
  for (const demo of demoDocs.values()) {
    const organization = await ctx.db.get(demo.organizationId);
    demos.push({
      id: String(demo._id),
      title: `${organization?.name ?? "Organization"} demo`,
      status: demo.status,
      scheduledAt: demo.scheduledAt,
      salespersonUserId: demo.salespersonUserId ? String(demo.salespersonUserId) : undefined,
      calendarEventId: demo.calendarEventId ? String(demo.calendarEventId) : undefined,
      attendeeUserIds: (demo.attendeeUserIds ?? []).map(String),
    });
  }
  const inviteDomain = (await loadCompanyProfile(ctx)).emailSenderDomain;
  return selectUpcomingMeetings({
    userId: String(user._id),
    now,
    until,
    demos,
    // Busy blocks are not meetings: no pop-ups or reminder emails (team meetings still remind).
    events: [...events.values()].filter((event) => event.sourceType !== "blocked_time").map((event) => ({
      id: String(event._id),
      title: event.title,
      start: calendarInstant(event.startAt, timeZone),
      joinUrl: event.joinUrl ?? null,
      cancelled: event.eventStatus === "cancelled",
      createdByUserId: event.createdByUserId ? String(event.createdByUserId) : undefined,
      ownerUserId: event.ownerUserId ? String(event.ownerUserId) : undefined,
      attendeeUserIds: (event.attendeeUserIds ?? []).map(String),
      demoId: event.sourceType === "demo" ? event.sourceId : undefined,
      durationMinutes: event.durationMinutes,
      inviteUid: meetingInviteUid(
        {
          calendarEventId: String(event._id),
          conferenceProvider: event.conferenceProvider,
          providerEventId: event.providerEventId,
        },
        inviteDomain,
      ),
    })),
  });
}

/**
 * The signed-in user's meetings in the next 24 hours, for the 30- and 15-minute pop-up reminders.
 * `from` (ms, rounded by the client) moves the window: Convex caches query results until data
 * changes, so a server-side `Date.now()` alone would freeze it in long-open tabs.
 */
/**
 * Moving a demo: the salesperson's other demos and meetings that overlap the new slot, so the
 * Change date dialogs can warn about a double booking before saving. The demo's own length is its
 * meeting's duration (default 60 minutes); the demo itself and its own meeting are left out.
 */
export const findScheduleConflicts = query({
  args: { demoId: v.id("crm_demos"), scheduledDate: v.string(), scheduledTime: v.string() },
  handler: async (ctx, args) => {
    await requireDemoViewer(ctx);
    const demo = await ctx.db.get(args.demoId);
    if (!demo?.salespersonUserId) return [];
    const salesperson = await ctx.db.get(demo.salespersonUserId);
    if (!salesperson || salesperson.status !== "active") return [];
    const timeZone = await getWorkspaceTimeZone(ctx);
    const timing = tryGetDemoTiming(args.scheduledDate, args.scheduledTime, timeZone);
    if (!timing?.scheduledAt) return [];
    const ownMeeting = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
    const start = Date.parse(timing.scheduledAt);
    const end = itemEnd(start, undefined, ownMeeting?.durationMinutes);

    // Demos, meetings, and personal or team busy blocks (the same rule as booking links).
    const items = await loadBusyItemsForUser(ctx, salesperson._id, start, end, timeZone);
    const exclude = new Set([`demo:${demo._id}`, ...(demo.calendarEventId ? [String(demo.calendarEventId)] : [])]);
    return overlappingItems({ start, end }, items, exclude).map((item) => ({
      id: item.id,
      title: item.title,
      startAt: toWorkspaceWallTime(new Date(item.start).toISOString(), timeZone),
      endAt: toWorkspaceWallTime(new Date(item.end).toISOString(), timeZone),
      salespersonName: salesperson.fullName,
    }));
  },
});

export const listMyUpcomingMeetings = query({
  args: { from: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const viewer = userId ? await ctx.db.get(userId) : null;
    if (!viewer || viewer.status !== "active") return [];
    const timeZone = await getWorkspaceTimeZone(ctx);
    const hour = 60 * 60 * 1000;
    // The client filters by the real current time, so read a little either side of the window.
    const now = args.from === undefined ? Date.now() : args.from - hour;
    const until = (args.from ?? now) + 25 * hour;
    return loadUpcomingMeetingsForUser(ctx, viewer, now, until, timeZone);
  },
});

// ---------------------------------------------------------------------------------------------
// People on an existing meeting or demo (Options > Add people). `meetingId` is a calendar event id
// or "demo:<demoId>". A demo with an active online meeting keeps its people on that meeting;
// a demo without one keeps them on the demo itself (crm_demos.attendeeUserIds).

type AttendeeTarget = {
  event: Doc<"crm_calendar_events"> | null;
  demo: Doc<"crm_demos"> | null;
};

async function resolveAttendeeTarget(
  ctx: QueryCtx | MutationCtx,
  meetingId: string,
): Promise<AttendeeTarget> {
  if (meetingId.startsWith("demo:")) {
    const demoId = ctx.db.normalizeId("crm_demos", meetingId.slice(5));
    const demo = demoId ? await ctx.db.get(demoId) : null;
    if (!demo) throw new ConvexError("Demo not found.");
    const event = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
    return { demo, event: event && event.eventStatus !== "cancelled" ? event : null };
  }
  const eventId = ctx.db.normalizeId("crm_calendar_events", meetingId);
  const event = eventId ? await ctx.db.get(eventId) : null;
  if (!event) throw new ConvexError("Meeting not found.");
  const demoId =
    event.sourceType === "demo" ? ctx.db.normalizeId("crm_demos", event.sourceId) : null;
  return { event, demo: demoId ? await ctx.db.get(demoId) : null };
}

function canManageTarget(viewer: Doc<"users">, target: AttendeeTarget) {
  if (!canAccessOrganizationManagementModule(viewer.profileKey, "calendar", "edit")) return false;
  const createdBy = target.event?.createdByUserId ?? target.demo?.createdByUserId;
  return canManageMeetingAttendees({
    viewerUserId: String(viewer._id),
    viewerProfileKey: viewer.profileKey,
    createdByUserId: createdBy ? String(createdBy) : null,
    ownerUserId: target.event?.ownerUserId ? String(target.event.ownerUserId) : null,
    demoSalespersonUserId: target.demo?.salespersonUserId
      ? String(target.demo.salespersonUserId)
      : null,
  });
}

/** Why the people on this meeting can no longer change, or null when they can. */
function attendeeChangeBlocker(target: AttendeeTarget, timeZone: string, now = Date.now()) {
  if (target.event) {
    if (target.event.eventStatus === "cancelled") return "This meeting was cancelled.";
    const start = calendarInstant(target.event.startAt, timeZone);
    const end = target.event.endAt
      ? calendarInstant(target.event.endAt, timeZone)
      : start + 60 * 60_000;
    if (Number.isFinite(end) && end < now) return "This meeting has already taken place.";
    return null;
  }
  const status = target.demo?.status;
  if (status !== "Scheduled" && status !== "Rescheduled") {
    return "Only upcoming demos can have people added.";
  }
  return null;
}

function currentAttendees(target: AttendeeTarget) {
  if (target.event) {
    return {
      userIds: (target.event.attendeeUserIds ?? []).map(String),
      emails: target.event.attendeeEmails ?? [],
    };
  }
  return {
    userIds: (target.demo?.attendeeUserIds ?? []).map(String),
    emails: target.demo?.attendeeEmails ?? [],
  };
}

/** Every address an active team member is known by (login and sending email) -> their user id. */
async function activeUsersByEmail(ctx: QueryCtx | MutationCtx) {
  const users = await ctx.db
    .query("users")
    .withIndex("by_status", (q) => q.eq("status", "active"))
    .collect();
  const map = new Map<string, string>();
  for (const user of users) {
    const login = normalizeEmail(user.email);
    if (login) map.set(login, String(user._id));
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    const sending = normalizeEmail(settings?.emailAddress);
    if (sending && !map.has(sending)) map.set(sending, String(user._id));
  }
  return map;
}

/** The people dialog: who is on the meeting now and whether the viewer may change them. */
export const getMeetingAttendees = query({
  args: { meetingId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireCalendarViewer(ctx);
    const target = await resolveAttendeeTarget(ctx, args.meetingId);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const canManage = canManageTarget(viewer, target);
    const current = currentAttendees(target);
    const people: Array<{ userId: Id<"users">; name: string; email: string | null }> = [];
    const teamEmails = new Set<string>();
    for (const userId of current.userIds) {
      const user = await ctx.db.get(userId as Id<"users">);
      if (!user) continue;
      const email = normalizeOptionalAttendeeEmail(user.email);
      if (email) teamEmails.add(email);
      people.push({ userId: user._id, name: user.fullName, email });
    }
    const isAttending = people.some((person) => person.userId === viewer._id);
    const knownTeamEmails = target.event ? new Map<string, string>() : await activeUsersByEmail(ctx);
    return {
      title: target.event?.title ?? "Demo",
      canManage,
      blocker: attendeeChangeBlocker(target, timeZone),
      conferenceProvider: target.event?.conferenceProvider ?? null,
      hasMeeting: Boolean(target.event),
      people,
      // Outside people; team members' own addresses are shown by name instead.
      externalEmails:
        canManage || isAttending
          ? current.emails.filter((email) => !teamEmails.has(email.toLowerCase()))
          : [],
      // Free-text names already on a demo without an online meeting (e.g. the organization's contact),
      // leaving out the people listed above.
      otherLabel: target.event
        ? null
        : (target.demo?.attendees ?? [])
            .filter((name) => {
              const key = name.trim().toLowerCase();
              return (
                !current.emails.some((email) => email.toLowerCase() === key) &&
                !current.userIds.includes(knownTeamEmails.get(key) ?? "") &&
                !people.some((person) => person.name.trim().toLowerCase() === key)
              );
            })
            .join(", ") || null,
    };
  },
});

/** Checks and resolves an Add people change before Google / Zoom is updated. */
export const prepareAttendeeChange = internalQuery({
  args: {
    actorUserId: v.id("users"),
    meetingId: v.string(),
    attendeeUserIds: v.array(v.id("users")),
    externalEmails: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const target = await resolveAttendeeTarget(ctx, args.meetingId);
    if (!canManageTarget(actor, target)) {
      throw new ConvexError(
        "Only the organizer, the salesperson, or a Sales Manager can change who is invited.",
      );
    }
    const timeZone = await getWorkspaceTimeZone(ctx);
    const blocker = attendeeChangeBlocker(target, timeZone);
    if (blocker) throw new ConvexError(blocker);

    const organizerUserId = target.event?.createdByUserId ?? null;
    // A team member's address typed as an email is treated as that team member.
    const split = splitTeamEmails(
      normalizeAttendeeEmails(args.externalEmails),
      await activeUsersByEmail(ctx),
      args.attendeeUserIds.map(String),
    );
    const uniqueUserIds = (split.userIds as Id<"users">[]).filter((id) => id !== organizerUserId);
    const externalEmails = split.emails;
    if (uniqueUserIds.length + externalEmails.length > MAX_MEETING_ATTENDEES) {
      throw new ConvexError(`A meeting can have at most ${MAX_MEETING_ATTENDEES} people.`);
    }
    const previous = currentAttendees(target);
    const people: Array<{ userId: Id<"users">; fullName: string; email: string | null }> = [];
    for (const userId of uniqueUserIds) {
      const user = await ctx.db.get(userId);
      // People already on the meeting stay even if their account was since disabled.
      if (!user || (user.status !== "active" && !previous.userIds.includes(String(userId)))) {
        throw new ConvexError("One or more selected team members are no longer active.");
      }
      people.push({
        userId: user._id,
        fullName: user.fullName,
        email: normalizeOptionalAttendeeEmail(user.email),
      });
    }
    const event = target.event;
    const connection = event ? await organizerConnection(ctx, event) : null;
    const organizer = organizerUserId ? await ctx.db.get(organizerUserId) : null;
    return {
      actor: { _id: actor._id, fullName: actor.fullName, email: actor.email },
      event,
      organizerName: organizer ? externalDisplayName(organizer) : externalDisplayName(actor),
      connection,
      people,
      externalEmails,
      previous,
      timeZone,
    };
  },
});

/** Saves an Add people change (after Google / Zoom accepted it) and emails the newly added team. */
export const applyAttendeeChange = internalMutation({
  args: {
    actorUserId: v.id("users"),
    meetingId: v.string(),
    attendeeUserIds: v.array(v.id("users")),
    attendeeEmails: v.array(v.string()),
    googleInvite: v.boolean(),
    /** Email newly added outside guests the CRM notice (no Google / Zoom invitation reaches them). */
    notifyOutside: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const target = await resolveAttendeeTarget(ctx, args.meetingId);
    if (!canManageTarget(actor, target)) {
      throw new ConvexError("You may not change who is invited to this meeting.");
    }
    return await saveAttendees(ctx, {
      target,
      actorUserId: actor._id,
      actorName: actor.fullName,
      attendeeUserIds: args.attendeeUserIds,
      attendeeEmails: args.attendeeEmails,
      googleInvite: args.googleInvite,
      notifyOutside: args.notifyOutside ?? false,
      source: "crm",
    });
  },
});

async function saveAttendees(
  ctx: MutationCtx,
  input: {
    target: AttendeeTarget;
    actorUserId: Id<"users">;
    actorName: string;
    attendeeUserIds: Id<"users">[];
    /** Every invited address (team and outside); outside emails only for a demo without a meeting. */
    attendeeEmails: string[];
    googleInvite: boolean;
    notifyOutside?: boolean;
    source: "crm" | "google";
  },
) {
  const { target } = input;
  const previous = currentAttendees(target);
  const diff = diffAttendees(previous, {
    userIds: input.attendeeUserIds.map(String),
    emails: input.attendeeEmails,
  });
  if (
    !diff.addedUserIds.length &&
    !diff.removedUserIds.length &&
    !diff.addedEmails.length &&
    !diff.removedEmails.length
  ) {
    return diff;
  }
  const nameOf = async (userId: string) => (await ctx.db.get(userId as Id<"users">))?.fullName ?? "";
  // Team members are listed by name; only outside people are listed by email.
  const teamEmails = new Set<string>();
  for (const userId of [...input.attendeeUserIds.map(String), ...diff.removedUserIds]) {
    const email = normalizeOptionalAttendeeEmail((await ctx.db.get(userId as Id<"users">))?.email);
    if (email) teamEmails.add(email);
  }
  const addedNames = [
    ...(await Promise.all(diff.addedUserIds.map(nameOf))),
    ...diff.addedEmails.filter((email) => !teamEmails.has(email)),
  ];
  const outsideAdded = diff.addedEmails.filter((email) => !teamEmails.has(email));
  const removedNames = [
    ...(await Promise.all(diff.removedUserIds.map(nameOf))),
    ...diff.removedEmails,
  ];
  // A team member once typed as an email is now listed by name instead.
  for (const userId of diff.addedUserIds) {
    const id = userId as Id<"users">;
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (q) => q.eq("userId", id))
      .unique();
    for (const address of [(await ctx.db.get(id))?.email, settings?.emailAddress]) {
      const email = normalizeOptionalAttendeeEmail(address);
      if (email) removedNames.push(email);
    }
  }
  const now = new Date().toISOString();

  if (target.event) {
    await ctx.db.patch(target.event._id, {
      attendeeUserIds: input.attendeeUserIds,
      attendeeEmails: input.attendeeEmails,
      attendeeLabel: nextAttendeeLabel(target.event.attendeeLabel, addedNames, removedNames),
      updatedAt: now,
      updatedByUserId: input.actorUserId,
    });
  }
  if (target.demo) {
    const label = nextAttendeeLabel(target.demo.attendees.join(", "), addedNames, removedNames);
    await ctx.db.patch(target.demo._id, {
      ...(target.event
        ? {}
        : {
            attendeeUserIds: input.attendeeUserIds,
            attendeeEmails: input.attendeeEmails.filter((email) => !teamEmails.has(email)),
          }),
      attendees: label ? label.split(", ") : [],
      updatedAt: now,
      updatedByUserId: input.actorUserId,
    });
  }
  const meetingId = target.event ? String(target.event._id) : `demo:${target.demo!._id}`;
  const title = target.event?.title ?? "a demo";
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorName,
    eventType: "calendar.attendees_updated",
    aggregateType: target.event ? "calendar" : "demo",
    aggregateId: target.event ? target.event._id : target.demo!._id,
    detail:
      input.source === "google"
        ? `Google Calendar changed who is invited to ${title}.`
        : `${input.actorName} changed who is invited to ${title}.`,
    data: { ...diff, source: input.source },
    metadata: { source: input.source === "google" ? "google-calendar-sync" : "calendar" },
  });
  const notify = diff.addedUserIds.filter((userId) => userId !== String(input.actorUserId));
  const notifyEmails = input.notifyOutside ? outsideAdded : [];
  if (notify.length || notifyEmails.length) {
    await ctx.scheduler.runAfter(0, internal.meetingAttendeeEmails.sendAdded, {
      meetingId,
      userIds: notify as Id<"users">[],
      emails: notifyEmails,
      addedByName: input.actorName,
      googleInvite: input.googleInvite,
      changeKey: now,
    });
  }
  return diff;
}

/**
 * One-off tidy-up (npx convex run calendar:cleanDemoAttendeeEmails): drops a team member's email
 * from a demo's free-text attendee names when that team member is already on the demo by name
 * (left behind by addresses typed before typed team emails were recognised).
 */
export const cleanDemoAttendeeEmails = internalMutation({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const demo = await ctx.db.get(args.demoId);
    if (!demo) throw new ConvexError("Demo not found.");
    const onDemo = new Set((demo.attendeeUserIds ?? []).map(String));
    const usersByEmail = await activeUsersByEmail(ctx);
    const attendees = demo.attendees.filter(
      (name) => !onDemo.has(usersByEmail.get(name.trim().toLowerCase()) ?? ""),
    );
    if (attendees.length !== demo.attendees.length) {
      await ctx.db.patch(demo._id, { attendees, updatedAt: new Date().toISOString() });
    }
    return { before: demo.attendees, after: attendees };
  },
});

/** Content for the "You've been added" notices sent by meetingAttendeeEmails.sendAdded. */
export const getAttendeeNoticeContext = internalQuery({
  args: {
    meetingId: v.string(),
    userIds: v.array(v.id("users")),
    emails: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const target = await resolveAttendeeTarget(ctx, args.meetingId);
    const timeZone = await getWorkspaceTimeZone(ctx);
    let title = target.event?.title ?? "Demo";
    if (!target.event && target.demo) {
      const organization = await ctx.db.get(target.demo.organizationId);
      title = `${organization?.name ?? "Organization"} demo`;
    }
    const startMs = target.event
      ? calendarInstant(target.event.startAt, timeZone)
      : Date.parse(target.demo?.scheduledAt ?? "");
    const recipients: Array<{ userId: Id<"users"> | null; name: string; email: string | null }> = [];
    for (const userId of args.userIds) {
      const user = await ctx.db.get(userId);
      if (!user || user.status !== "active") continue;
      const settings = await ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (q) => q.eq("userId", userId))
        .unique();
      recipients.push({
        userId,
        name: user.fullName,
        email:
          normalizeOptionalAttendeeEmail(settings?.emailAddress) ??
          normalizeOptionalAttendeeEmail(user.email),
      });
    }
    // Outside guests: no CRM account, so no CRM link (sendAdded leaves it out).
    for (const email of args.emails ?? []) {
      const normalized = normalizeOptionalAttendeeEmail(email);
      if (normalized) recipients.push({ userId: null, name: "", email: normalized });
    }
    const endMs = target.event?.endAt
      ? calendarInstant(target.event.endAt, timeZone)
      : startMs + 60 * 60_000;
    return {
      title,
      startAt: Number.isFinite(startMs) ? new Date(startMs).toISOString() : null,
      endAt: Number.isFinite(endMs) && endMs > startMs ? new Date(endMs).toISOString() : null,
      joinUrl: target.event?.joinUrl ?? null,
      eventId: target.event?._id ?? null,
      demoId: target.demo?._id ?? null,
      inviteUid: meetingInviteUid(
        {
          calendarEventId: target.event ? String(target.event._id) : null,
          demoId: target.demo ? String(target.demo._id) : null,
          conferenceProvider: target.event?.conferenceProvider,
          providerEventId: target.event?.providerEventId,
        },
        (await loadCompanyProfile(ctx)).emailSenderDomain,
      ),
      timeZone,
      recipients,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Google Calendar -> CRM sync (calendarSync.ts, every 5 minutes). Only meetings the CRM created
// are updated: people added or removed, a moved time, or a cancellation made in Google.

export const listGoogleSyncTargets = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const fromKey = new Date(args.now - 24 * 60 * 60_000).toISOString().slice(0, 10);
    const events = await ctx.db
      .query("crm_calendar_events")
      .withIndex("by_startAt", (q) => q.gte("startAt", fromKey))
      .collect();
    const byCreator = new Map<
      Id<"users">,
      Array<{ eventId: Id<"crm_calendar_events">; providerEventId: string }>
    >();
    for (const event of events) {
      if (
        event.conferenceProvider !== "google_meet" ||
        !event.providerEventId ||
        event.eventStatus === "cancelled"
      ) {
        continue;
      }
      const list = byCreator.get(event.createdByUserId) ?? [];
      list.push({ eventId: event._id, providerEventId: event.providerEventId });
      byCreator.set(event.createdByUserId, list);
    }
    const targets = [];
    for (const [userId, list] of byCreator) {
      const connection = await ctx.db
        .query("calendar_provider_connections")
        .withIndex("by_user_provider", (q) => q.eq("userId", userId).eq("provider", "google_meet"))
        .unique();
      if (!connection || connection.status !== "connected") continue;
      targets.push({ connection, events: list });
    }
    return targets;
  },
});

export const setEventsSyncedAt = internalMutation({
  args: { connectionId: v.id("calendar_provider_connections"), syncedAt: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.connectionId, { eventsSyncedAt: args.syncedAt });
  },
});

const googleAttendeeValidator = v.object({
  email: v.optional(v.string()),
  self: v.optional(v.boolean()),
  organizer: v.optional(v.boolean()),
  resource: v.optional(v.boolean()),
});

export const applyGoogleEventUpdate = internalMutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    googleUpdated: v.string(),
    cancelled: v.boolean(),
    attendees: v.array(googleAttendeeValidator),
    startAt: v.union(v.string(), v.null()),
    endAt: v.union(v.string(), v.null()),
    organizerEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.eventStatus === "cancelled") return { changed: false };
    if (event.providerUpdatedAt && event.providerUpdatedAt >= args.googleUpdated) {
      return { changed: false };
    }
    const organizer = await ctx.db.get(event.createdByUserId);
    const actorName = `${organizer?.fullName ?? "Organizer"} (Google Calendar)`;
    const now = new Date().toISOString();
    await ctx.db.patch(event._id, { providerUpdatedAt: args.googleUpdated });
    const demoId =
      event.sourceType === "demo" ? ctx.db.normalizeId("crm_demos", event.sourceId) : null;
    const demo = demoId ? await ctx.db.get(demoId) : null;

    if (args.cancelled) {
      await ctx.db.patch(event._id, { eventStatus: "cancelled", cancelledAt: now, updatedAt: now });
      await appendCalendarAudit(ctx, {
        actorUserId: event.createdByUserId,
        actorDisplayName: actorName,
        eventType: "calendar.event_synced",
        calendarEventId: event._id,
        detail: `${event.title} was cancelled in Google Calendar.`,
        data: { cancelled: true },
      });
      return { changed: true };
    }

    let changed = false;
    const timeZone = await getWorkspaceTimeZone(ctx);
    if (args.startAt && Date.parse(args.startAt) !== calendarInstant(event.startAt, timeZone)) {
      const startMs = Date.parse(args.startAt);
      const endAt =
        args.endAt ?? new Date(startMs + (event.durationMinutes ?? 60) * 60_000).toISOString();
      await ctx.db.patch(event._id, {
        startAt: args.startAt,
        endAt,
        durationMinutes: Math.max(1, Math.round((Date.parse(endAt) - startMs) / 60_000)),
        updatedAt: now,
      });
      if (demo && (demo.status === "Scheduled" || demo.status === "Rescheduled")) {
        const wall = toWorkspaceWallTime(args.startAt, timeZone);
        const scheduledDate = wall.slice(0, 10);
        const scheduledTime = wall.slice(11, 16);
        const timing = tryGetDemoTiming(scheduledDate, scheduledTime, timeZone);
        await ctx.db.patch(demo._id, {
          scheduledDate,
          scheduledTime,
          scheduledAt: timing?.scheduledAt ?? args.startAt,
          ...(timing ? { reminderAt: timing.reminderAt } : {}),
          reminderAcknowledgedAt: "",
          updatedAt: now,
        });
      }
      await appendCalendarAudit(ctx, {
        actorUserId: event.createdByUserId,
        actorDisplayName: actorName,
        eventType: "calendar.event_synced",
        calendarEventId: event._id,
        detail: `${event.title} was moved in Google Calendar.`,
        data: { previousStartAt: event.startAt, nextStartAt: args.startAt },
      });
      changed = true;
    }

    const mapped = mapGoogleAttendees(
      args.attendees,
      await activeUsersByEmail(ctx),
      args.organizerEmail,
    );
    const refreshed = (await ctx.db.get(event._id))!;
    if (
      !sameSet(mapped.userIds, (refreshed.attendeeUserIds ?? []).map(String)) ||
      !sameSet(mapped.emails, refreshed.attendeeEmails ?? [])
    ) {
      await saveAttendees(ctx, {
        target: { event: refreshed, demo },
        actorUserId: event.createdByUserId,
        actorName,
        attendeeUserIds: mapped.userIds as Id<"users">[],
        attendeeEmails: mapped.emails,
        googleInvite: true,
        source: "google",
      });
      changed = true;
    }
    return { changed };
  },
});

// ---------------------------------------------------------------------------------------------
// Busy blocks: time someone blocks out on the Calendar, for themselves or for the whole team.
// They show on everyone's calendar, hide those times on client booking links (calendarBusy.ts),
// and trigger the Change date double-booking warning. Team blocks email everyone.

const BLOCK_MANAGER_PROFILES = new Set(["admin", "sales_manager"]);

function parseBlockClock(value: string, field: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new ConvexError(`${field} must be a time like 09:30.`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export const createBlockedTime = mutation({
  args: {
    date: v.string(),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    allDay: v.optional(v.boolean()),
    title: v.optional(v.string()),
    scope: calendarBlockScopeValidator,
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarEditor(ctx);
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(args.date.trim());
    if (!dateMatch) throw new ConvexError("Choose a valid date.");
    const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])];
    const startMinutes = args.allDay ? 0 : parseBlockClock(args.startTime ?? "", "From");
    const endMinutes = args.allDay ? 24 * 60 : parseBlockClock(args.endTime ?? "", "To");
    if (endMinutes <= startMinutes) throw new ConvexError("The end time must be after the start time.");
    const timeZone = await getWorkspaceTimeZone(ctx);
    const start = zonedTimeToUtc(year, month, day, startMinutes, timeZone);
    const end = zonedTimeToUtc(year, month, day, endMinutes, timeZone);
    if (end <= Date.now()) throw new ConvexError("Choose a time that hasn't passed yet.");
    const title = (args.title ?? "").trim().slice(0, 120) || (args.allDay ? "Unavailable all day" : "Busy");
    const now = new Date().toISOString();
    const id = await ctx.db.insert("crm_calendar_events", {
      title,
      startAt: new Date(start).toISOString(),
      endAt: new Date(end).toISOString(),
      ownerUserId: actor._id,
      ownerName: actor.fullName,
      attendeeLabel: args.scope === "team" ? "Whole team" : actor.fullName,
      sourceType: "blocked_time",
      sourceId: "",
      locationMode: "Unspecified",
      notes: "",
      durationMinutes: endMinutes - startMinutes,
      linkStatus: "none",
      eventStatus: "scheduled",
      invitationStatus: "not_applicable",
      sendInvitations: false,
      blockScope: args.scope,
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_created",
      calendarEventId: id,
      detail: `Blocked ${args.scope === "team" ? "time for the whole team" : "own time"}: ${title}.`,
      data: { sourceType: "blocked_time", blockScope: args.scope, startAt: new Date(start).toISOString() },
    });
    if (args.scope === "team") {
      await ctx.scheduler.runAfter(0, internal.teamBlockEmails.sendTeamBlock, {
        eventId: id,
        kind: "blocked",
        actorUserId: actor._id,
      });
    }
    return { calendarEventId: id };
  },
});

export const removeBlockedTime = mutation({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actor = await requireCalendarEditor(ctx);
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.sourceType !== "blocked_time") throw new ConvexError("Busy block not found.");
    if (event.createdByUserId !== actor._id && !BLOCK_MANAGER_PROFILES.has(actor.profileKey ?? "")) {
      throw new ConvexError("Only the person who blocked this time, a Sales Manager or an Admin can remove it.");
    }
    if (event.eventStatus === "cancelled") return { removed: true };
    const now = new Date().toISOString();
    await ctx.db.patch(event._id, {
      eventStatus: "cancelled",
      cancelledAt: now,
      updatedAt: now,
      updatedByUserId: actor._id,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_cancelled",
      calendarEventId: event._id,
      detail: `Removed busy block ${event.title}.`,
      data: { sourceType: "blocked_time", blockScope: event.blockScope ?? "personal" },
    });
    if (event.blockScope === "team") {
      await ctx.scheduler.runAfter(0, internal.teamBlockEmails.sendTeamBlock, {
        eventId: event._id,
        kind: "removed",
        actorUserId: actor._id,
      });
    }
    return { removed: true };
  },
});

/** Content and recipients (every active user except the actor) for teamBlockEmails.sendTeamBlock. */
export const getTeamBlockNoticeContext = internalQuery({
  args: { eventId: v.id("crm_calendar_events"), actorUserId: v.id("users") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event || event.blockScope !== "team") return null;
    const actor = await ctx.db.get(args.actorUserId);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const start = calendarInstant(event.startAt, timeZone);
    const end = event.endAt ? calendarInstant(event.endAt, timeZone) : start + 60 * 60_000;
    if (!Number.isFinite(start)) return null;
    const dayLabel = (ms: number) =>
      new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full" }).format(new Date(ms));
    const clock = (ms: number) =>
      new Intl.DateTimeFormat("en-ZA", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
        new Date(ms),
      );
    const allDay = end - start >= 24 * 60 * 60_000 - 60_000 && clock(start) === "00:00";
    const when = allDay ? `${dayLabel(start)} (all day)` : `${dayLabel(start)}, ${clock(start)}–${clock(end)}`;
    const users = await ctx.db
      .query("users")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    const recipients: Array<{ userId: Id<"users">; name: string; email: string | null }> = [];
    let replyTo: string | null = null;
    for (const user of users) {
      const settings = await ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (q) => q.eq("userId", user._id))
        .unique();
      const email =
        normalizeOptionalAttendeeEmail(settings?.emailAddress) ?? normalizeOptionalAttendeeEmail(user.email);
      if (user._id === args.actorUserId) {
        replyTo = email;
        continue;
      }
      recipients.push({ userId: user._id, name: user.fullName, email });
    }
    return {
      title: event.title,
      blockedByName: actor?.fullName ?? event.ownerName,
      startAt: new Date(start).toISOString(),
      endAt: new Date(end).toISOString(),
      when,
      timeZone,
      joinUrl: event.joinUrl ?? null,
      inviteUid: meetingInviteUid(
        {
          calendarEventId: String(event._id),
          conferenceProvider: event.conferenceProvider,
          providerEventId: event.providerEventId,
        },
        (await loadCompanyProfile(ctx)).emailSenderDomain,
      ),
      replyTo,
      recipients,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Meetings without a video link on Google Calendar (calendarIntegrations.mirrorMeetingToGoogle),
// and Change date & time for meetings (calendarIntegrations.rescheduleMeeting).

/** What mirrorMeetingToGoogle needs: the meeting, its guests' addresses and the organizer's Google. */
export const getGoogleMirrorContext = internalQuery({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event || event.eventStatus === "cancelled" || event.conferenceProvider || event.googleEventId) {
      return null;
    }
    const connection = await connectedGoogle(ctx, event.createdByUserId);
    if (!connection) return null;
    const teamEmails: string[] = [];
    for (const userId of event.attendeeUserIds ?? []) {
      const email = normalizeOptionalAttendeeEmail((await ctx.db.get(userId))?.email);
      if (email) teamEmails.push(email);
    }
    return {
      event,
      connection,
      guestEmails: [...(event.attendeeEmails ?? []), ...teamEmails],
      timeZone: await getWorkspaceTimeZone(ctx),
    };
  },
});

export const setGoogleMirror = internalMutation({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    googleEventId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.calendarEventId);
    if (!event) return { stored: false };
    if (args.googleEventId) {
      await ctx.db.patch(event._id, {
        googleEventId: args.googleEventId,
        googleSyncStatus: "synced",
        googleSyncError: undefined,
      });
    } else {
      await ctx.db.patch(event._id, {
        googleSyncStatus: "failed",
        googleSyncError: (args.error ?? "Google Calendar did not accept the meeting.").slice(0, 300),
      });
    }
    return { stored: true };
  },
});

/** Upcoming meetings without a video link that are not on their organizer's Google Calendar yet. */
export const listGoogleMirrorBackfillTargets = internalQuery({
  args: {},
  handler: async (ctx) => {
    const timeZone = await getWorkspaceTimeZone(ctx);
    const now = Date.now();
    const fromKey = new Date(now - 24 * 60 * 60_000).toISOString().slice(0, 10);
    const events = await ctx.db
      .query("crm_calendar_events")
      .withIndex("by_startAt", (q) => q.gte("startAt", fromKey))
      .collect();
    const connected = new Map<string, boolean>();
    const targets: Array<{ calendarEventId: Id<"crm_calendar_events">; title: string; startAt: string; organizer: string }> = [];
    for (const event of events) {
      if (
        event.sourceType !== "meeting" ||
        event.conferenceProvider ||
        event.googleEventId ||
        event.recordedHeldAt ||
        event.blockScope ||
        event.eventStatus === "cancelled" ||
        !(calendarInstant(event.startAt, timeZone) > now)
      ) {
        continue;
      }
      const key = String(event.createdByUserId);
      if (!connected.has(key)) connected.set(key, Boolean(await connectedGoogle(ctx, event.createdByUserId)));
      if (!connected.get(key)) continue;
      targets.push({ calendarEventId: event._id, title: event.title, startAt: event.startAt, organizer: event.ownerName });
    }
    return targets;
  },
});

/**
 * Checks a Change date & time request: who may move it (organizer, owner, Sales Manager, Admin),
 * that it is an upcoming meeting (demos move through Demos, group sessions through their booking
 * link), and the new start/end instants.
 */
export const prepareMeetingReschedule = internalQuery({
  args: {
    actorUserId: v.id("users"),
    calendarEventId: v.id("crm_calendar_events"),
    date: v.string(),
    time: v.string(),
    durationMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const event = await ctx.db.get(args.calendarEventId);
    if (!event) throw new ConvexError("Meeting not found.");
    if (!canManageTarget(actor, { event, demo: null })) {
      throw new ConvexError("Only the organizer, the owner, or a Sales Manager can change this meeting's time.");
    }
    if (event.sourceType === "demo") throw new ConvexError("Use Change date on the demo to move it.");
    if (event.sourceType !== "meeting" || event.blockScope || event.recordedHeldAt) {
      throw new ConvexError("Only upcoming meetings can be moved.");
    }
    const timeZone = await getWorkspaceTimeZone(ctx);
    const blocker = attendeeChangeBlocker({ event, demo: null }, timeZone);
    if (blocker) throw new ConvexError(blocker);
    const groupSession = (
      await ctx.db
        .query("crm_time_booking_links")
        .withIndex("by_user_expiresAt", (q) => q.eq("userId", event.createdByUserId))
        .collect()
    ).some((link) => link.calendarEventId === event._id);
    if (groupSession) {
      throw new ConvexError("This meeting belongs to a group session booking link and can't be moved here.");
    }

    const date = args.date.trim();
    const time = args.time.trim();
    const startMs = localDateTimeToUtc(date, time, timeZone);
    if (!(startMs > Date.now())) throw new ConvexError("Choose a date and time in the future.");
    const durationMinutes = normalizeMeetingDuration(args.durationMinutes);
    const endMs = startMs + durationMinutes * 60_000;
    const organizer = await ctx.db.get(event.createdByUserId);
    return {
      event,
      connection: await organizerConnection(ctx, event),
      organizerName: organizer ? externalDisplayName(organizer) : externalDisplayName(actor),
      timeZone,
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      durationMinutes,
      wallStartAt: `${date}T${time}`,
      wallEndAt: toWorkspaceWallTime(new Date(endMs).toISOString(), timeZone),
    };
  },
});

/** Saves a moved meeting after Google / Zoom accepted the new time. */
export const applyMeetingReschedule = internalMutation({
  args: {
    actorUserId: v.id("users"),
    calendarEventId: v.id("crm_calendar_events"),
    startAt: v.string(),
    endAt: v.string(),
    durationMinutes: v.number(),
    providerUpdatedAt: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireCalendarActorById(ctx, args.actorUserId, "edit");
    const event = await ctx.db.get(args.calendarEventId);
    if (!event) throw new ConvexError("Meeting not found.");
    const now = new Date().toISOString();
    await ctx.db.patch(event._id, {
      startAt: args.startAt,
      endAt: args.endAt,
      durationMinutes: args.durationMinutes,
      ...(args.providerUpdatedAt ? { providerUpdatedAt: args.providerUpdatedAt } : {}),
      updatedAt: now,
      updatedByUserId: actor._id,
    });
    await appendCalendarAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "calendar.event_rescheduled",
      calendarEventId: event._id,
      detail: `Moved ${event.title} from ${event.startAt} to ${args.startAt}.`,
      data: { previousStartAt: event.startAt, nextStartAt: args.startAt, durationMinutes: args.durationMinutes },
    });
    return { rescheduled: true };
  },
});

/** The user's connected Google account (removing a meeting's Google Calendar copy). */
export const getConnectedGoogleForUser = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => await connectedGoogle(ctx, args.userId),
});
