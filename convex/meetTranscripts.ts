// Google Meet transcripts connector. Every 10 minutes (crons.ts) `enrollAndDispatch` finds CRM-booked
// Google Meets that have ended and queues a transcript look-up for each (meetTranscriptActions.ts).
// When Google has the transcript, it becomes a Conversation (conversations.createConversation) linked
// to the lead, contact or demo the meeting was booked for, and gets the AI summary and playbook score.
//
// Only meetings whose Meet link the CRM created itself (meetAccess "open") can be read: the CRM's Google
// permission (meetings.space.created) covers spaces it made, not links Google Calendar made.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, query, type MutationCtx } from "./_generated/server";
import { canAutoTranscribeMeet, canOpenMeetAccess } from "./calendarIntegration.lib";
import { createConversation, leadLabel } from "./conversations";
import { transcriptSegmentValidator } from "./conversationValidators";
import {
  FIRST_CHECK_AFTER_END_MS,
  STOP_LOOKING_AFTER_MS,
  meetingCodeFromJoinUrl,
  nextCheckDelayMs,
} from "./meetTranscripts.lib";
import { isRecordArchived } from "./recordArchive.lib";

const LEASE_MS = 30 * 60 * 1000;
const DISPATCH_PER_RUN = 10;

export const enrollAndDispatch = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    // Meetings that started in the look-up window (a little wider than it, for long meetings).
    const events = await ctx.db
      .query("crm_calendar_events")
      .withIndex("by_startAt", (q) =>
        q
          .gte("startAt", new Date(now - STOP_LOOKING_AFTER_MS - 24 * 60 * 60 * 1000).toISOString())
          .lte("startAt", new Date(now).toISOString()),
      )
      .take(500);
    for (const event of events) {
      if (event.conferenceProvider !== "google_meet" || event.eventStatus === "cancelled") continue;
      if (!event.ownerUserId || event.meetAccess !== "open") continue;
      const meetingCode = meetingCodeFromJoinUrl(event.joinUrl);
      const endMs = Date.parse(event.endAt);
      if (!meetingCode || !Number.isFinite(endMs) || endMs + FIRST_CHECK_AFTER_END_MS > now) continue;
      if (endMs + STOP_LOOKING_AFTER_MS < now) continue;
      const existing = await ctx.db
        .query("meet_transcript_checks")
        .withIndex("by_calendarEventId", (q) => q.eq("calendarEventId", event._id))
        .first();
      if (existing) continue;
      const stamp = new Date(now).toISOString();
      await ctx.db.insert("meet_transcript_checks", {
        calendarEventId: event._id,
        ownerUserId: event.ownerUserId,
        meetingCode,
        status: "waiting",
        attempts: 0,
        nextCheckAt: now,
        giveUpAt: endMs + STOP_LOOKING_AFTER_MS,
        createdAt: stamp,
        updatedAt: stamp,
      });
    }

    const due = await ctx.db
      .query("meet_transcript_checks")
      .withIndex("by_status_and_nextCheckAt", (q) => q.eq("status", "waiting").lte("nextCheckAt", now))
      .take(DISPATCH_PER_RUN);
    for (const check of due) {
      // Leased so the next cron run doesn't start a second look-up while this one runs.
      await ctx.db.patch(check._id, { nextCheckAt: now + LEASE_MS });
      await ctx.scheduler.runAfter(0, internal.meetTranscriptActions.checkMeetTranscript, { checkId: check._id });
    }
    return null;
  },
});

export const getCheckContext = internalQuery({
  args: { checkId: v.id("meet_transcript_checks") },
  handler: async (ctx, args) => {
    const check = await ctx.db.get(args.checkId);
    if (!check || check.status !== "waiting") return null;
    const event = await ctx.db.get(check.calendarEventId);
    if (!event || event.eventStatus === "cancelled") return { check, event: null, connection: null };
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (q) => q.eq("userId", check.ownerUserId).eq("provider", "google_meet"))
      .first();
    return {
      check,
      event: { title: event.title, endAt: event.endAt },
      connection: connection
        ? {
            _id: connection._id,
            provider: connection.provider,
            encryptedAccessToken: connection.encryptedAccessToken,
            encryptedRefreshToken: connection.encryptedRefreshToken,
            accessTokenExpiresAt: connection.accessTokenExpiresAt,
            providerEmail: connection.providerEmail,
            status: connection.status,
            scopes: connection.scopes,
          }
        : null,
    };
  },
});

/** Records a look-up that found nothing to import yet (wait), nothing at all (none) or no access. */
export const saveCheckOutcome = internalMutation({
  args: {
    checkId: v.id("meet_transcript_checks"),
    outcome: v.union(v.literal("wait"), v.literal("none"), v.literal("unavailable")),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const check = await ctx.db.get(args.checkId);
    if (!check || check.status !== "waiting") return null;
    const now = Date.now();
    const updatedAt = new Date(now).toISOString();
    const message = args.message.slice(0, 300);
    if (args.outcome === "wait") {
      const attempts = check.attempts + 1;
      const nextCheckAt = now + nextCheckDelayMs(attempts);
      if (nextCheckAt > check.giveUpAt) {
        await ctx.db.patch(check._id, {
          status: "no_transcript",
          attempts,
          lastMessage: `Stopped looking: ${message}`,
          updatedAt,
        });
      } else {
        await ctx.db.patch(check._id, { attempts, nextCheckAt, lastMessage: message, updatedAt });
      }
      return null;
    }
    await ctx.db.patch(check._id, {
      status: args.outcome === "none" ? "no_transcript" : "unavailable",
      attempts: check.attempts + 1,
      lastMessage: message,
      updatedAt,
    });
    return null;
  },
});

type RecordLink = { leadId?: Id<"crm_leads">; contactId?: Id<"crm_contacts">; linkedLabel: string };

/** The lead or contact a CRM meeting was booked for: its related record, or the demo's lead/contact. */
async function linkForEvent(ctx: MutationCtx, event: Doc<"crm_calendar_events">): Promise<RecordLink | null> {
  const fromLead = async (id: Id<"crm_leads"> | undefined | null) => {
    const lead = id ? await ctx.db.get(id) : null;
    return lead && !isRecordArchived(lead) ? { leadId: lead._id, linkedLabel: leadLabel(lead) } : null;
  };
  const fromContact = async (id: Id<"crm_contacts"> | undefined | null) => {
    const contact = id ? await ctx.db.get(id) : null;
    return contact && !isRecordArchived(contact) ? { contactId: contact._id, linkedLabel: contact.fullName } : null;
  };
  if (event.relatedRecordType && event.relatedRecordId) {
    if (event.relatedRecordType === "lead") return await fromLead(ctx.db.normalizeId("crm_leads", event.relatedRecordId));
    if (event.relatedRecordType === "contact") {
      return await fromContact(ctx.db.normalizeId("crm_contacts", event.relatedRecordId));
    }
    const dealId = ctx.db.normalizeId("crm_deals", event.relatedRecordId);
    const deal = dealId ? await ctx.db.get(dealId) : null;
    const viaDeal = await fromLead(deal?.sourceLeadId);
    if (viaDeal) return viaDeal;
  }
  if (event.sourceType === "demo") {
    const demoId = ctx.db.normalizeId("crm_demos", event.sourceId);
    const demo = demoId ? await ctx.db.get(demoId) : null;
    return (await fromLead(demo?.sourceLeadId)) ?? (await fromContact(demo?.contactId));
  }
  return null;
}

/** Stores the meeting's transcript (all its sessions, in order) as one Conversation. */
export const importMeetTranscript = internalMutation({
  args: {
    checkId: v.id("meet_transcript_checks"),
    startedAt: v.number(),
    durationSec: v.optional(v.number()),
    segments: v.array(transcriptSegmentValidator),
  },
  handler: async (ctx, args) => {
    const check = await ctx.db.get(args.checkId);
    if (!check || check.status !== "waiting") return null;
    const event = await ctx.db.get(check.calendarEventId);
    const owner = await ctx.db.get(check.ownerUserId);
    if (!event || !owner || owner.status !== "active") {
      await ctx.db.patch(check._id, {
        status: "unavailable",
        lastMessage: "The meeting or its organizer no longer exists.",
        updatedAt: new Date().toISOString(),
      });
      return null;
    }
    const conversationId = await createConversation(ctx, {
      source: "google_meet",
      externalId: `calendar-event:${event._id}`,
      owner,
      title: event.title,
      startedAt: args.startedAt,
      durationSec: args.durationSec,
      meetingUrl: event.joinUrl,
      participants: (event.attendeeEmails ?? []).map((email) => ({ email: email.toLowerCase() })),
      segments: args.segments,
      link: await linkForEvent(ctx, event),
    });
    await ctx.db.patch(check._id, {
      status: "imported",
      attempts: check.attempts + 1,
      lastMessage: undefined,
      conversationIds: [conversationId],
      updatedAt: new Date().toISOString(),
    });
    return conversationId;
  },
});

/** Settings > Conversations: whether this user's Google connection can read Meet transcripts. */
export const getMeetTranscriptOverview = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("You must be signed in.");
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
    const connection = await ctx.db
      .query("calendar_provider_connections")
      .withIndex("by_user_provider", (q) => q.eq("userId", user._id).eq("provider", "google_meet"))
      .first();
    const shape = connection ? { provider: connection.provider, status: connection.status, scopes: connection.scopes } : null;
    const checks = await ctx.db
      .query("meet_transcript_checks")
      .withIndex("by_ownerUserId_and_createdAt", (q) => q.eq("ownerUserId", user._id))
      .order("desc")
      .take(8);
    const recent = await Promise.all(
      checks.map(async (check) => {
        const event = await ctx.db.get(check.calendarEventId);
        return {
          _id: check._id,
          title: event?.title ?? "Meeting",
          startAt: event?.startAt ?? check.createdAt,
          status: check.status,
          lastMessage: check.lastMessage ?? null,
          conversationId: check.conversationIds?.[0] ?? null,
        };
      }),
    );
    return {
      googleConnected: connection?.status === "connected",
      needsReconnect: connection?.status === "reauthorization_required",
      canReadTranscripts: canOpenMeetAccess(shape),
      autoTranscribe: canAutoTranscribeMeet(shape),
      autoTranscribeOffered: process.env.GOOGLE_MEET_AUTO_TRANSCRIPTS === "true",
      recent,
    };
  },
});
