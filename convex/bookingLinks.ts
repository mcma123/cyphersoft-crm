// Public booking links ({{booking_link}}) and the automatic booking email for new Google Ads form
// leads. A link belongs to one salesperson; the recipient picks an open time (Google Calendar
// free/busy + CRM demos) on /book/<token>, which creates a Google Meet on that salesperson's calendar,
// a Scheduled Online demo, and a lead note. Node work (tokens, Google, email) lives in
// bookingLinkActions.ts; this file holds the data rules. Only SHA-256 token hashes are stored.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { incrementDailyActivity, dateKeyInTimeZone } from "./activityCounters";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { usesBookingLink } from "./bulkEmail.lib";
import { ensureOption } from "./dropdownOptions";
import { isBookingReadyConnection } from "./calendarIntegration.lib";
import { recordLeadActivity, recordDealActivity } from "./crmActivity.lib";
import { getDemoTiming, getWorkspaceTimeZone } from "./demoScheduling";
import { loadBusyItemsForUser } from "./calendarBusy";
import { resolveOrganizationForDealDemo } from "./deals";
import { canonicalizeLeadInput, reassignLeadOwner, resolveOrganizationForLeadDemo } from "./leads";
import { isAssignableLeadOwner } from "./leadOwnership.lib";
import { normalizeEmail, normalizePhone } from "./importDeduplication.lib";
import {
  ensurePrimaryLeadOpportunity,
  reclassifyDealOpportunity,
  reclassifyLeadOpportunity,
} from "./leadOpportunity.lib";
import { activeOpportunityLeadStatuses } from "./leadOpportunityRules.lib";
import { isRecordArchived } from "./recordArchive.lib";
import { notifyAssignment } from "./notificationEmails";
import { getUserEmailSender } from "./emailSenderSettingsData";
import { loadCompanyProfile } from "./companyProfile";
import { REMINDER_LEAD_MS, dueReminderStage } from "./bookingReminders.lib";
import {
  BOOKING_LINK_TTL_DAYS,
  DEFAULT_BOOKING_CONFIRMATION_MESSAGE,
  MAX_BOOKING_CONFIRMATION_LENGTH,
  bookingRulesError,
  bookingRulesFromSettings,
  localDateKey,
  meetingInviteUid,
  nextRoundRobin,
  overlaps,
  MAX_GROUP_ATTENDEES,
  timeWindowEndsAt,
  timeWindowError,
  timeWindowRules,
  timeWindowStartsAt,
  type BookingRules,
  type Interval,
  type TimeWindow,
} from "./bookingSlots.lib";

const DAY_MS = 24 * 60 * 60 * 1000;
// A claim that never finished (closed tab, provider error) stops blocking the slot after this.
const STALE_CLAIM_MS = 5 * 60 * 1000;
const BOOKING_PRODUCT_LABEL = "Booked meeting";
const SETTINGS_MANAGER_PROFILES = new Set(["admin", "sales_manager"]);

async function loadSettings(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("booking_automation_settings").take(1))[0] ?? null;
}

function rulesFrom(settings: Doc<"booking_automation_settings"> | null): BookingRules {
  return bookingRulesFromSettings(settings);
}

function confirmationMessageFrom(settings: Doc<"booking_automation_settings"> | null) {
  return settings?.confirmationMessage?.trim() || DEFAULT_BOOKING_CONFIRMATION_MESSAGE;
}

/** Booking-link bookings per workspace-local day for a salesperson (booked or being booked). */
async function bookingsPerDay(ctx: QueryCtx | MutationCtx, userId: Id<"users">, from: number, to: number, timeZone: string, exceptLinkId?: Id<"crm_booking_links">) {
  const counts: Record<string, number> = {};
  const now = Date.now();
  const links = await ctx.db
    .query("crm_booking_links")
    .withIndex("by_salesUser_slot", (index) =>
      index.eq("salesUserId", userId).gte("slotStartAt", new Date(from - DAY_MS).toISOString()).lte("slotStartAt", new Date(to + DAY_MS).toISOString()),
    )
    .collect();
  for (const link of links) {
    if (link._id === exceptLinkId || !link.slotStartAt || link.groupSession) continue;
    const active = link.status === "booked" || (link.status === "booking" && link.claimedAt && now - Date.parse(link.claimedAt) < STALE_CLAIM_MS);
    if (!active) continue;
    const key = localDateKey(Date.parse(link.slotStartAt), timeZone);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function googleConnection(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return ctx.db
    .query("calendar_provider_connections")
    .withIndex("by_user_provider", (index) => index.eq("userId", userId).eq("provider", "google_meet"))
    .unique();
}

/**
 * Whether the signed-in user can send {{booking_link}} emails right now. The email composer uses it
 * to warn before Send, since a send without booking permission is refused before any email goes out.
 */
export const getMyBookingLinkReadiness = query({
  args: {},
  returns: v.union(v.null(), v.object({ googleReady: v.boolean() })),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return { googleReady: isBookingReadyConnection(await googleConnection(ctx, userId)) };
  },
});

async function hasSender(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return Boolean(
    await ctx.db.query("user_email_settings").withIndex("by_userId", (index) => index.eq("userId", userId)).unique(),
  );
}

/** What a salesperson still needs before booking links (and the automation) can use them. */
async function bookingReadiness(ctx: QueryCtx | MutationCtx, user: Doc<"users">) {
  const missing: string[] = [];
  if (!isAssignableLeadOwner(user)) missing.push("an active sales account");
  if (!isBookingReadyConnection(await googleConnection(ctx, user._id)))
    missing.push("Google Calendar connected with booking permission (Calendar → Integrations)");
  if (!(await hasSender(ctx, user._id))) missing.push("a personal sender address (Settings → Email)");
  return missing;
}

function linkIsBookable(link: Doc<"crm_booking_links">, now: number) {
  if (link.status === "booked") return "booked" as const;
  if (link.status === "cancelled") return "cancelled" as const;
  if (Date.parse(link.expiresAt) <= now) return "expired" as const;
  if (link.status === "booking" && link.claimedAt && now - Date.parse(link.claimedAt) < STALE_CLAIM_MS) return "busy" as const;
  return "open" as const;
}

async function linkByHash(ctx: QueryCtx | MutationCtx, tokenHash: string) {
  return ctx.db.query("crm_booking_links").withIndex("by_tokenHash", (index) => index.eq("tokenHash", tokenHash)).unique();
}

/**
 * Busy time the CRM knows about for a salesperson: their demos, CRM meetings (including Zoom and
 * manual meetings that aren't in Google), personal and team busy blocks (calendarBusy.ts), and other
 * links' claimed slots. claimSlot re-reads it inside its mutation, so a client can't double-book.
 */
async function crmBusy(ctx: QueryCtx | MutationCtx, userId: Id<"users">, from: number, to: number, exceptLinkId?: Id<"crm_booking_links">) {
  const timeZone = await getWorkspaceTimeZone(ctx);
  const busy: Interval[] = (await loadBusyItemsForUser(ctx, userId, from - DAY_MS, to, timeZone)).map(
    (item) => ({ start: item.start, end: item.end }),
  );
  const now = Date.now();
  const links = await ctx.db
    .query("crm_booking_links")
    .withIndex("by_salesUser_slot", (index) =>
      index.eq("salesUserId", userId).gte("slotStartAt", new Date(from - DAY_MS).toISOString()).lte("slotStartAt", new Date(to).toISOString()),
    )
    .collect();
  for (const link of links) {
    if (link._id === exceptLinkId || !link.slotStartAt || !link.slotEndAt) continue;
    const active = link.status === "booked" || (link.status === "booking" && link.claimedAt && now - Date.parse(link.claimedAt) < STALE_CLAIM_MS);
    if (active) busy.push({ start: Date.parse(link.slotStartAt), end: Date.parse(link.slotEndAt) });
  }
  return busy;
}

function salespersonDisplayName(salesperson: Doc<"users"> | null) {
  return salesperson?.emailDisplayName?.trim() || salesperson?.fullName || "our team";
}

function windowOf(link: Doc<"crm_time_booking_links">): TimeWindow {
  return { date: link.date, startMinutes: link.startMinutes, endMinutes: link.endMinutes, meetingMinutes: link.meetingMinutes };
}

/**
 * Availability inputs for a salesperson's booking page, or null when their Google Calendar cannot be
 * used. With `window` (a booking link for a specific time) only that day and those hours are offered.
 */
async function openBookingContext(
  ctx: QueryCtx,
  salesperson: Doc<"users"> | null,
  exceptLinkId?: Id<"crm_booking_links">,
  window?: TimeWindow,
) {
  const connection = salesperson && salesperson.status === "active" ? await googleConnection(ctx, salesperson._id) : null;
  if (!salesperson || !connection || !isBookingReadyConnection(connection)) return null;
  const settings = await loadSettings(ctx);
  const timeZone = await getWorkspaceTimeZone(ctx);
  const rules = window ? timeWindowRules(rulesFrom(settings), window, Date.now(), timeZone) : rulesFrom(settings);
  const from = Date.now();
  const to = from + (rules.horizonDays + 1) * DAY_MS;
  return {
    salesUserId: salesperson._id,
    connection,
    rules,
    windowStart: new Date(from).toISOString(),
    windowEnd: new Date(to).toISOString(),
    crmBusy: await crmBusy(ctx, salesperson._id, from, to, exceptLinkId),
    bookedPerDay: window ? {} : await bookingsPerDay(ctx, salesperson._id, from, to, timeZone, exceptLinkId),
    confirmationMessage: confirmationMessageFrom(settings),
    // Only this day may be booked (time links); null for ordinary links.
    onlyDate: window?.date ?? null,
  };
}

// ---- Links ----

const linkInputValidator = v.object({
  tokenHash: v.string(),
  leadId: v.optional(v.id("crm_leads")),
  dealId: v.optional(v.id("crm_deals")),
  recipientEmail: v.string(),
  recipientName: v.string(),
  company: v.string(),
});

/** Stores links issued by a send. The salesperson must be booking-ready. */
export const storeLinks = internalMutation({
  args: {
    salesUserId: v.id("users"),
    source: v.union(v.literal("automation"), v.literal("manual")),
    links: v.array(linkInputValidator),
  },
  handler: async (ctx, args) => {
    const salesperson = await ctx.db.get(args.salesUserId);
    if (!salesperson) throw new ConvexError("Salesperson not found.");
    if (!isBookingReadyConnection(await googleConnection(ctx, salesperson._id))) {
      throw new ConvexError(
        "Booking links need your Google Calendar connected with booking permission. Open Calendar → Integrations and connect (or reconnect) Google.",
      );
    }
    if (args.links.length > 500) throw new ConvexError("Too many booking links in one send.");
    const now = new Date();
    for (const link of args.links) {
      await ctx.db.insert("crm_booking_links", {
        ...link,
        salesUserId: salesperson._id,
        status: "open",
        source: args.source,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + BOOKING_LINK_TTL_DAYS * DAY_MS).toISOString(),
      });
    }
    return { stored: args.links.length };
  },
});

/** Everything the public booking page needs, or why the link cannot be used. */
export const getLinkContext = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (!link) return { state: "invalid" as const };
    const salesperson = await ctx.db.get(link.salesUserId);
    const timeZone = await getWorkspaceTimeZone(ctx);
    const base = {
      salespersonName: salespersonDisplayName(salesperson),
      recipientName: link.recipientName,
      timeZone,
    };
    const state = linkIsBookable(link, Date.now());
    if (state === "booked") {
      return {
        ...base,
        state,
        slotStartAt: link.slotStartAt ?? null,
        joinUrl: link.joinUrl ?? null,
        recipientEmail: link.recipientEmail,
        confirmationMessage: confirmationMessageFrom(await loadSettings(ctx)),
      };
    }
    if (state !== "open" && state !== "busy") return { ...base, state };
    let window: TimeWindow | undefined;
    if (link.timeLinkId) {
      const timeLink = await ctx.db.get(link.timeLinkId);
      if (!timeLink || timeLink.disabledAt) return { ...base, state: "cancelled" as const };
      window = windowOf(timeLink);
    }
    const open = await openBookingContext(ctx, salesperson, link._id, window);
    if (!open) return { ...base, state: "unavailable" as const };
    return {
      ...base,
      ...open,
      state: "open" as const,
      linkId: link._id,
      recipientEmail: link.recipientEmail,
      recipientPhone: await bookerPhone(ctx, link),
      company: link.company,
      leadId: link.leadId ?? null,
    };
  },
});

/** The booker's phone: typed on the booking form, else the linked lead's phone or mobile. */
async function bookerPhone(ctx: QueryCtx, link: Doc<"crm_booking_links">) {
  if (link.recipientPhone?.trim()) return link.recipientPhone.trim();
  const lead = link.leadId ? await ctx.db.get(link.leadId) : null;
  return lead?.phone?.trim() || lead?.mobile?.trim() || null;
}

/** Reserves a slot on the link so two people cannot book the same time. */
export const claimSlot = internalMutation({
  args: { tokenHash: v.string(), startAt: v.string(), endAt: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (!link) throw new ConvexError("This booking link is not valid.");
    const state = linkIsBookable(link, Date.now());
    if (state === "booked") throw new ConvexError("This meeting has already been booked.");
    if (state === "busy") throw new ConvexError("A booking for this link is already in progress. Please wait a moment.");
    if (state !== "open") throw new ConvexError("This booking link has expired.");
    const slot = { start: Date.parse(args.startAt), end: Date.parse(args.endAt) };
    const rules = rulesFrom(await loadSettings(ctx));
    const timeZone = await getWorkspaceTimeZone(ctx);
    // A time link's window was chosen by the salesperson, so only real overlaps block it.
    const buffer = link.timeLinkId ? 0 : rules.bufferMinutes * 60_000;
    const guarded = { start: slot.start - buffer, end: slot.end + buffer };
    const busy = await crmBusy(ctx, link.salesUserId, slot.start - DAY_MS, slot.end + DAY_MS, link._id);
    if (busy.some((interval) => overlaps(guarded, interval))) {
      throw new ConvexError("That time was just taken. Please choose another time.");
    }
    // Re-checked here so two people cannot push a day past the cap at the same moment. A link for a
    // specific time is the salesperson's own choice, so the daily cap does not apply to it.
    const dayKey = localDateKey(slot.start, timeZone);
    const perDay: Record<string, number> = link.timeLinkId
      ? {}
      : await bookingsPerDay(ctx, link.salesUserId, slot.start, slot.end, timeZone, link._id);
    if ((perDay[dayKey] ?? 0) >= rules.maxPerDay) {
      throw new ConvexError("That day is now fully booked. Please choose another day.");
    }
    await ctx.db.patch(link._id, {
      status: "booking",
      slotStartAt: args.startAt,
      slotEndAt: args.endAt,
      claimedAt: new Date().toISOString(),
    });
    return { linkId: link._id };
  },
});

export const releaseClaim = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (link && link.status === "booking") {
      await ctx.db.patch(link._id, { status: "open", slotStartAt: undefined, slotEndAt: undefined, claimedAt: undefined });
    }
  },
});

/** After the Google Meet exists: demo, counters, note, activity, audit; marks the link booked. */
export const finalizeBooking = internalMutation({
  args: {
    tokenHash: v.string(),
    calendarEventId: v.id("crm_calendar_events"),
    joinUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (!link || link.status !== "booking" || !link.slotStartAt) throw new ConvexError("This booking could not be completed.");
    const salesperson = await ctx.db.get(link.salesUserId);
    if (!salesperson) throw new ConvexError("Salesperson not found.");
    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const startLocal = new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(link.slotStartAt));
    const part = (type: string) => startLocal.find((item) => item.type === type)?.value ?? "";
    const scheduledDate = `${part("year")}-${part("month")}-${part("day")}`;
    const scheduledTime = `${part("hour")}:${part("minute")}`;
    const label = new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(link.slotStartAt));

    const lead = link.leadId
      ? await ctx.db.get(link.leadId)
      : link.source === "personal"
        ? await leadForPersonalBooking(ctx, link, salesperson, nowIso)
        : null;
    const deal = !lead && link.dealId ? await ctx.db.get(link.dealId) : null;
    let demoId: Id<"crm_demos"> | undefined;
    if (lead || deal) {
      const organization = lead
        ? await resolveOrganizationForLeadDemo(ctx, lead, salesperson, nowIso, false)
        : await resolveOrganizationForDealDemo(ctx, deal!, salesperson, nowIso, false);
      const timing = getDemoTiming(scheduledDate, scheduledTime, timeZone);
      demoId = await ctx.db.insert("crm_demos", {
        organizationId: organization._id,
        sourceLeadId: lead?._id,
        sourceDealId: deal?._id,
        calendarEventId: args.calendarEventId,
        salespersonUserId: salesperson._id,
        salespersonName: salesperson.fullName,
        ...timing,
        type: "Online",
        productLabel: BOOKING_PRODUCT_LABEL,
        attendees: link.recipientName ? [link.recipientName] : [],
        status: "Scheduled",
        outcome: "",
        notes: "Booked by the lead through a booking link.",
        nextAction: "",
        followUpDate: "",
        createdAt: nowIso,
        updatedAt: nowIso,
        createdByUserId: salesperson._id,
        updatedByUserId: salesperson._id,
      });
      // The Meet becomes this demo's calendar entry (replaces the demo's own projection).
      await ctx.db.patch(args.calendarEventId, { sourceType: "demo", sourceId: demoId });
      await incrementDailyActivity(ctx, salesperson._id, dateKeyInTimeZone(now, timeZone), { demosBooked: 1 });
      await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: salesperson._id,
        actorDisplayName: salesperson.fullName,
        eventType: "demo.scheduled",
        aggregateType: "demo",
        aggregateId: demoId,
        detail: `${link.recipientName || link.company || "A lead"} booked a meeting for ${label} through a booking link.`,
        data: { calendarEventId: args.calendarEventId, leadId: lead?._id ?? null, dealId: deal?._id ?? null },
        metadata: { source: "booking-link" },
      });
    }
    if (lead) {
      await ctx.db.patch(lead._id, {
        notes: [
          ...lead.notes,
          {
            date: scheduledDate,
            text: `Booked a meeting via booking link for ${label}${args.joinUrl ? ` (Google Meet: ${args.joinUrl})` : ""}.`,
            authorUserId: salesperson._id,
            authorName: "Booking link",
            createdAt: nowIso,
          },
        ],
        updatedAt: nowIso,
      });
      // Booking is contact: Last Contact Date is set, so an uncontacted lead becomes Contacted (10%).
      if (activeOpportunityLeadStatuses.has(lead.status)) {
        await reclassifyLeadOpportunity(ctx, lead, salesperson, "booking-link-booked", { contacted: true }, nowIso, {
          contactOnly: true,
        });
      }
      await recordLeadActivity(ctx, lead._id, nowIso, true);
    } else if (deal) {
      await recordDealActivity(ctx, deal._id, nowIso, true);
      await reclassifyDealOpportunity(ctx, deal._id, salesperson, "booking-link-booked", { contacted: true }, nowIso, {
        contactOnly: true,
      });
    }
    await ctx.db.patch(link._id, {
      status: "booked",
      bookedAt: nowIso,
      leadId: lead?._id ?? link.leadId,
      demoId,
      calendarEventId: args.calendarEventId,
      joinUrl: args.joinUrl,
    });
    return { slotStartAt: link.slotStartAt, joinUrl: args.joinUrl ?? null, recipientEmail: link.recipientEmail, label };
  },
});

// ---- Personal links (/meet/<token>) ----

const PERSONAL_BOOKING_DATA_SOURCE = "Personal booking link";

async function personalLinkByToken(ctx: QueryCtx | MutationCtx, token: string) {
  return ctx.db.query("crm_personal_booking_links").withIndex("by_token", (index) => index.eq("token", token)).unique();
}

/** The signed-in user's personal booking link (token only; the page builds the URL) and what it still needs. */
export const getMyPersonalBookingLink = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    const link = await ctx.db
      .query("crm_personal_booking_links")
      .withIndex("by_userId", (index) => index.eq("userId", userId))
      .unique();
    return {
      token: link?.token ?? null,
      canHaveLink: isAssignableLeadOwner(user),
      missing: await bookingReadiness(ctx, user),
      // Default meeting length for a booking link for a specific time.
      meetingMinutes: rulesFrom(await loadSettings(ctx)).meetingMinutes,
    };
  },
});

/** Replaces the user's personal link with `token` (made in bookingLinkActions); the old link stops working. */
export const replacePersonalLink = internalMutation({
  args: { userId: v.id("users"), token: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !isAssignableLeadOwner(user)) throw new ConvexError("Only active sales accounts can have a booking link.");
    const existing = await ctx.db
      .query("crm_personal_booking_links")
      .withIndex("by_userId", (index) => index.eq("userId", user._id))
      .collect();
    for (const link of existing) await ctx.db.delete(link._id);
    await ctx.db.insert("crm_personal_booking_links", { userId: user._id, token: args.token, createdAt: new Date().toISOString() });
    return null;
  },
});

async function timeLinkByToken(ctx: QueryCtx | MutationCtx, token: string) {
  return ctx.db.query("crm_time_booking_links").withIndex("by_token", (index) => index.eq("token", token)).unique();
}

/**
 * Bookings made (or being made) through a time link. A one-time link is taken once one is booked,
 * and blocked while a fresh one is in progress, so two visitors cannot both book it.
 */
async function timeLinkUse(ctx: QueryCtx | MutationCtx, timeLinkId: Id<"crm_time_booking_links">) {
  const now = Date.now();
  const rows = await ctx.db
    .query("crm_booking_links")
    .withIndex("by_timeLink", (index) => index.eq("timeLinkId", timeLinkId))
    .collect();
  return {
    booked: rows.filter((row) => row.status === "booked").length,
    inProgress: rows.some(
      (row) => (row.status === "open" || row.status === "booking") && now - Date.parse(row.createdAt) < STALE_CLAIM_MS,
    ),
  };
}

/** The /meet/<token> owner: a personal link, or a booking link for a specific time. */
async function meetLinkByToken(ctx: QueryCtx | MutationCtx, token: string) {
  const personal = await personalLinkByToken(ctx, token);
  if (personal) return { userId: personal.userId, timeLink: null };
  const timeLink = await timeLinkByToken(ctx, token);
  return timeLink ? { userId: timeLink.userId, timeLink } : null;
}

/** Everything the public personal booking page needs, or why it cannot be used. */
export const getPersonalLinkContext = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await meetLinkByToken(ctx, args.token);
    if (!link) return { state: "invalid" as const };
    const salesperson = await ctx.db.get(link.userId);
    const base = { salespersonName: salespersonDisplayName(salesperson), timeZone: await getWorkspaceTimeZone(ctx) };
    if (link.timeLink) {
      if (link.timeLink.disabledAt) return { ...base, state: "cancelled" as const };
      if (Date.parse(link.timeLink.expiresAt) <= Date.now()) return { ...base, state: "expired" as const };
      if (link.timeLink.group) {
        const event = link.timeLink.calendarEventId ? await ctx.db.get(link.timeLink.calendarEventId) : null;
        if (!event || event.eventStatus === "cancelled") return { ...base, state: "cancelled" as const };
        const max = link.timeLink.maxAttendees;
        return {
          ...base,
          state: "group" as const,
          title: link.timeLink.title || "Online session",
          startAt: new Date(timeWindowStartsAt(windowOf(link.timeLink), base.timeZone)).toISOString(),
          endAt: link.timeLink.expiresAt,
          full: max !== undefined && (await timeLinkUse(ctx, link.timeLink._id)).booked >= max,
        };
      }
      if (link.timeLink.singleUse && (await timeLinkUse(ctx, link.timeLink._id)).booked > 0) {
        return { ...base, state: "taken" as const };
      }
    }
    const open = await openBookingContext(ctx, salesperson, undefined, link.timeLink ? windowOf(link.timeLink) : undefined);
    if (!open) return { ...base, state: "unavailable" as const };
    return { ...base, ...open, state: "open" as const };
  },
});

/** A personal-link booking: a one-time link for this booker (by hash), then booked like an emailed link. */
export const startPersonalBooking = internalMutation({
  args: {
    token: v.string(),
    tokenHash: v.string(),
    recipientEmail: v.string(),
    recipientName: v.string(),
    company: v.string(),
    recipientPhone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const personal = await meetLinkByToken(ctx, args.token);
    if (!personal) throw new ConvexError("This booking link is not valid.");
    const timeLink = personal.timeLink;
    if (timeLink) {
      if (timeLink.disabledAt) throw new ConvexError("This booking link has been turned off.");
      if (timeLink.group) throw new ConvexError("Please register for this session on its page.");
      if (Date.parse(timeLink.expiresAt) <= Date.now()) throw new ConvexError("This booking link has expired.");
      if (timeLink.singleUse) {
        const use = await timeLinkUse(ctx, timeLink._id);
        if (use.booked > 0) throw new ConvexError("This time has already been booked.");
        if (use.inProgress) throw new ConvexError("Someone is booking this time right now. Please try again in a minute.");
      }
    }
    const salesperson = await ctx.db.get(personal.userId);
    if (!salesperson || salesperson.status !== "active" || !isBookingReadyConnection(await googleConnection(ctx, salesperson._id))) {
      throw new ConvexError("Booking is temporarily unavailable. Please try again later.");
    }
    const now = new Date();
    await ctx.db.insert("crm_booking_links", {
      tokenHash: args.tokenHash,
      salesUserId: salesperson._id,
      recipientEmail: args.recipientEmail,
      recipientName: args.recipientName,
      company: args.company,
      recipientPhone: args.recipientPhone,
      status: "open",
      source: "personal",
      ...(timeLink ? { timeLinkId: timeLink._id } : {}),
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + BOOKING_LINK_TTL_DAYS * DAY_MS).toISOString(),
    });
    return null;
  },
});

// ---- Booking links for a specific time (Calendar > "Booking link for a time") ----

/** Stores a time link made by bookingLinkActions.createTimeBookingLink. */
export const storeTimeLink = internalMutation({
  args: {
    userId: v.id("users"),
    token: v.string(),
    date: v.string(),
    startMinutes: v.number(),
    endMinutes: v.number(),
    meetingMinutes: v.number(),
    singleUse: v.boolean(),
    group: v.optional(v.boolean()),
    title: v.optional(v.string()),
    maxAttendees: v.optional(v.number()),
    tag: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || !isAssignableLeadOwner(user)) throw new ConvexError("Only active sales accounts can make booking links.");
    const title = args.title?.trim().replace(/\s+/g, " ") ?? "";
    if (args.group) {
      if (!title) throw new ConvexError("Give the session a title.");
      if (title.length > 120) throw new ConvexError("Keep the title under 120 characters.");
      if (
        args.maxAttendees !== undefined &&
        (!Number.isInteger(args.maxAttendees) || args.maxAttendees < 1 || args.maxAttendees > MAX_GROUP_ATTENDEES)
      ) {
        throw new ConvexError(`Max attendees must be between 1 and ${MAX_GROUP_ATTENDEES}.`);
      }
      if (!isBookingReadyConnection(await googleConnection(ctx, user._id))) {
        throw new ConvexError("Group sessions need your Google Calendar connected (Calendar → Integrations).");
      }
    }
    const window: TimeWindow = {
      date: args.date,
      startMinutes: args.startMinutes,
      endMinutes: args.endMinutes,
      meetingMinutes: args.meetingMinutes,
    };
    const timeZone = await getWorkspaceTimeZone(ctx);
    const problem = timeWindowError(window, Date.now(), timeZone, { group: args.group });
    if (problem) throw new ConvexError(problem);
    // The registrants' Lead Tag joins the shared Tag list (stored with the list's spelling).
    const tag = args.group && args.tag?.trim() ? (await ensureOption(ctx, "tag", args.tag, user._id)).name : undefined;
    const timeLinkId = await ctx.db.insert("crm_time_booking_links", {
      userId: user._id,
      token: args.token,
      ...window,
      singleUse: args.group ? false : args.singleUse,
      ...(args.group
        ? { group: true, title, ...(args.maxAttendees ? { maxAttendees: args.maxAttendees } : {}), ...(tag ? { tag } : {}) }
        : {}),
      expiresAt: new Date(timeWindowEndsAt(window, timeZone)).toISOString(),
      createdAt: new Date().toISOString(),
    });
    return { timeLinkId, missing: await bookingReadiness(ctx, user) };
  },
});

/** The group session's Google Meet, made right after the link (bookingLinkActions.createTimeBookingLink). */
export const attachGroupMeeting = internalMutation({
  args: {
    timeLinkId: v.id("crm_time_booking_links"),
    calendarEventId: v.id("crm_calendar_events"),
    joinUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.timeLinkId, { calendarEventId: args.calendarEventId, ...(args.joinUrl ? { joinUrl: args.joinUrl } : {}) });
    return null;
  },
});

/** A group link whose meeting could not be made is removed so it is never shared half-built. */
export const discardTimeLink = internalMutation({
  args: { timeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.timeLinkId)) await ctx.db.delete(args.timeLinkId);
    return null;
  },
});

/**
 * Registers one person for a group session: their own booked crm_booking_links row (so they get the
 * confirmation and reminder emails) on the shared meeting, and a matched or new lead with a note.
 * Registering twice with the same email does nothing.
 */
export const registerGroupAttendee = internalMutation({
  args: {
    token: v.string(),
    tokenHash: v.string(),
    recipientEmail: v.string(),
    recipientName: v.string(),
    company: v.string(),
    recipientPhone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const timeLink = await timeLinkByToken(ctx, args.token);
    if (!timeLink || !timeLink.group) throw new ConvexError("This link is not valid.");
    if (timeLink.disabledAt) throw new ConvexError("Registration for this session is closed.");
    if (Date.parse(timeLink.expiresAt) <= Date.now()) throw new ConvexError("This session has ended.");
    const event = timeLink.calendarEventId ? await ctx.db.get(timeLink.calendarEventId) : null;
    if (!event || event.eventStatus === "cancelled") throw new ConvexError("This session has been cancelled.");
    const salesperson = await ctx.db.get(timeLink.userId);
    if (!salesperson || salesperson.status !== "active") throw new ConvexError("Registration is temporarily unavailable.");

    const registrations = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", timeLink._id))
      .collect();
    const booked = registrations.filter((row) => row.status === "booked");
    if (booked.some((row) => row.recipientEmail === args.recipientEmail)) return { duplicate: true as const };
    if (timeLink.maxAttendees !== undefined && booked.length >= timeLink.maxAttendees) {
      throw new ConvexError("Sorry, this session is full.");
    }

    const timeZone = await getWorkspaceTimeZone(ctx);
    const now = new Date();
    const nowIso = now.toISOString();
    const startAt = new Date(timeWindowStartsAt(windowOf(timeLink), timeZone)).toISOString();
    const linkId = await ctx.db.insert("crm_booking_links", {
      tokenHash: args.tokenHash,
      salesUserId: salesperson._id,
      recipientEmail: args.recipientEmail,
      recipientName: args.recipientName,
      company: args.company,
      recipientPhone: args.recipientPhone,
      status: "booked",
      slotStartAt: startAt,
      slotEndAt: timeLink.expiresAt,
      source: "personal",
      timeLinkId: timeLink._id,
      groupSession: true,
      calendarEventId: event._id,
      ...(timeLink.joinUrl ?? event.joinUrl ? { joinUrl: timeLink.joinUrl ?? event.joinUrl } : {}),
      createdAt: nowIso,
      expiresAt: timeLink.expiresAt,
      bookedAt: nowIso,
    });
    const row = (await ctx.db.get(linkId))!;
    const lead = await leadForPersonalBooking(ctx, row, salesperson, nowIso);
    await ctx.db.patch(linkId, { leadId: lead._id });
    const label = new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(startAt));
    await ctx.db.patch(lead._id, {
      // The campaign tag, unless the lead already carries a different one (never overwritten).
      ...(timeLink.tag && !lead.tag ? { tag: timeLink.tag } : {}),
      notes: [
        ...lead.notes,
        {
          date: localDateKey(now.getTime(), timeZone),
          text: `Registered for "${timeLink.title || "Online session"}" on ${label} with ${salesperson.fullName}.`,
          authorUserId: salesperson._id,
          authorName: "Booking link",
          createdAt: nowIso,
        },
      ],
      updatedAt: nowIso,
    });
    if (activeOpportunityLeadStatuses.has(lead.status)) {
      await reclassifyLeadOpportunity(ctx, lead, salesperson, "booking-link-booked", { contacted: true }, nowIso, {
        contactOnly: true,
      });
    }
    await recordLeadActivity(ctx, lead._id, nowIso, true);
    // Adds everyone to the Google event (guests hidden from each other), batched so a burst of
    // registrations becomes one update.
    await ctx.scheduler.runAfter(15_000, internal.calendarIntegrations.syncGroupSessionAttendees, { timeLinkId: timeLink._id });
    return { duplicate: false as const };
  },
});

/** What syncGroupSessionAttendees needs: the Google event, the organizer's connection, and every registrant. */
export const getGroupSessionSync = internalQuery({
  args: { timeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const timeLink = await ctx.db.get(args.timeLinkId);
    if (!timeLink?.group || !timeLink.calendarEventId) return null;
    const event = await ctx.db.get(timeLink.calendarEventId);
    if (!event || event.eventStatus === "cancelled" || event.conferenceProvider !== "google_meet" || !event.providerEventId) return null;
    const connection = await googleConnection(ctx, timeLink.userId);
    if (!connection) return null;
    const rows = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", timeLink._id))
      .collect();
    return {
      connection,
      providerEventId: event.providerEventId,
      providerCalendarId: event.providerCalendarId ?? "primary",
      emails: rows.filter((row) => row.status === "booked").map((row) => row.recipientEmail),
    };
  },
});

async function groupAttendees(ctx: QueryCtx, timeLinkId: Id<"crm_time_booking_links">) {
  const rows = await ctx.db
    .query("crm_booking_links")
    .withIndex("by_timeLink", (index) => index.eq("timeLinkId", timeLinkId))
    .collect();
  return rows
    .filter((row) => row.status === "booked")
    .map((row) => ({ name: row.recipientName, email: row.recipientEmail, company: row.company, leadId: row.leadId ?? null }));
}

/** The signed-in user's time links that have not ended yet, soonest first, with their bookings. */
export const listMyTimeBookingLinks = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const links = await ctx.db
      .query("crm_time_booking_links")
      .withIndex("by_user_expiresAt", (index) => index.eq("userId", userId).gt("expiresAt", new Date().toISOString()))
      .take(50);
    const rows = [];
    for (const link of links) {
      if (link.disabledAt) continue;
      const use = await timeLinkUse(ctx, link._id);
      rows.push({
        id: link._id,
        token: link.token,
        date: link.date,
        startMinutes: link.startMinutes,
        endMinutes: link.endMinutes,
        meetingMinutes: link.meetingMinutes,
        singleUse: link.singleUse,
        bookedCount: use.booked,
        group: link.group ?? false,
        title: link.title ?? null,
        maxAttendees: link.maxAttendees ?? null,
        tag: link.tag ?? null,
        attendees: link.group ? await groupAttendees(ctx, link._id) : [],
      });
    }
    return rows.sort((left, right) => left.date.localeCompare(right.date) || left.startMinutes - right.startMinutes);
  },
});

/** Turns a time link off (meetings already booked through it stay booked). */
export const deleteTimeBookingLink = mutation({
  args: { id: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const link = await ctx.db.get(args.id);
    if (!link || link.userId !== userId) throw new ConvexError("Booking link not found.");
    if (!link.disabledAt) await ctx.db.patch(link._id, { disabledAt: new Date().toISOString() });
    return null;
  },
});

/** Admin tool (npx convex run): turns a time link off by token, like deleteTimeBookingLink. */
export const disableTimeBookingLinkByToken = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const link = await timeLinkByToken(ctx, args.token);
    if (!link) throw new ConvexError("Booking link not found.");
    if (!link.disabledAt) await ctx.db.patch(link._id, { disabledAt: new Date().toISOString() });
    return { id: link._id, calendarEventId: link.calendarEventId ?? null };
  },
});

/**
 * Sets (or clears) a group session's Lead Tag and gives it to everyone already registered whose lead
 * has no tag yet. Later registrants get it as they register.
 */
export const setGroupSessionTag = mutation({
  args: { id: v.id("crm_time_booking_links"), tag: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const link = await ctx.db.get(args.id);
    if (!link?.group || link.userId !== userId) throw new ConvexError("Session not found.");
    if (args.tag.trim().length > 80) throw new ConvexError("Keep the tag under 80 characters.");
    const tag = args.tag.trim() ? (await ensureOption(ctx, "tag", args.tag, userId)).name : undefined;
    await ctx.db.patch(link._id, { tag });
    let tagged = 0;
    if (tag) {
      const nowIso = new Date().toISOString();
      const rows = await ctx.db
        .query("crm_booking_links")
        .withIndex("by_timeLink", (index) => index.eq("timeLinkId", link._id))
        .collect();
      for (const row of rows) {
        if (row.status !== "booked" || !row.leadId) continue;
        const lead = await ctx.db.get(row.leadId);
        if (!lead || lead.tag) continue;
        await ctx.db.patch(lead._id, { tag, updatedAt: nowIso, updatedByUserId: userId });
        tagged += 1;
      }
    }
    return { tag: tag ?? null, tagged };
  },
});

/** Group sessions that have ended or were turned off, newest first, with how many registered. */
export const listMyPastGroupSessions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    const now = new Date().toISOString();
    const links = await ctx.db
      .query("crm_time_booking_links")
      .withIndex("by_user_expiresAt", (index) => index.eq("userId", userId))
      .order("desc")
      .take(300);
    const rows = [];
    for (const link of links) {
      if (!link.group || (link.expiresAt > now && !link.disabledAt)) continue;
      rows.push({
        id: link._id,
        title: link.title ?? "Online session",
        date: link.date,
        startMinutes: link.startMinutes,
        endMinutes: link.endMinutes,
        tag: link.tag ?? null,
        turnedOff: Boolean(link.disabledAt) && link.expiresAt > now,
        registeredCount: (await timeLinkUse(ctx, link._id)).booked,
      });
      if (rows.length >= 50) break;
    }
    return rows;
  },
});

/** Everyone registered for a group session, for the CSV export (owner, admins and Sales Managers). */
export const getGroupSessionRegistrations = query({
  args: { timeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const viewer = userId ? await ctx.db.get(userId) : null;
    if (!viewer || viewer.status !== "active") throw new ConvexError("Not authenticated.");
    const link = await ctx.db.get(args.timeLinkId);
    if (!link?.group || (link.userId !== viewer._id && !SETTINGS_MANAGER_PROFILES.has(viewer.profileKey))) {
      throw new ConvexError("Session not found.");
    }
    const rows = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", link._id))
      .collect();
    const registrations = [];
    for (const row of rows) {
      if (row.status !== "booked") continue;
      const lead = row.leadId ? await ctx.db.get(row.leadId) : null;
      registrations.push({
        registeredAt: row.bookedAt ?? row.createdAt,
        name: row.recipientName,
        company: row.company,
        email: row.recipientEmail,
        phone: row.recipientPhone ?? "",
        leadId: row.leadId ?? null,
        leadStatus: lead?.status ?? "",
        leadTag: lead?.tag ?? "",
      });
    }
    registrations.sort((left, right) => left.registeredAt.localeCompare(right.registeredAt));
    return {
      title: link.title ?? "Online session",
      date: link.date,
      startMinutes: link.startMinutes,
      tag: link.tag ?? null,
      registrations,
    };
  },
});

// ---- Moving a group session's registrants to another session (bookingLinkActions.moveGroupSession) ----

/** The booked registrations on `fromTimeLinkId` that still need moving (ids only). */
export const listGroupRegistrationsToMove = internalQuery({
  args: { fromTimeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", args.fromTimeLinkId))
      .collect();
    return rows.filter((row) => row.status === "booked").map((row) => row._id);
  },
});

/**
 * Re-registers everyone booked on one group session for another (same owner): a new booked row on
 * the target with the given token hash, the old row cancelled, a lead note, and the target's tag on
 * leads without one. The old session is turned off. Emails already on the target are skipped.
 */
export const moveGroupRegistrations = internalMutation({
  args: {
    fromTimeLinkId: v.id("crm_time_booking_links"),
    toToken: v.string(),
    newTitle: v.optional(v.string()),
    rows: v.array(v.object({ bookingLinkId: v.id("crm_booking_links"), tokenHash: v.string() })),
  },
  handler: async (ctx, args) => {
    const from = await ctx.db.get(args.fromTimeLinkId);
    const to = await timeLinkByToken(ctx, args.toToken);
    if (!from?.group || !to?.group) throw new ConvexError("Both links must be group sessions.");
    if (from._id === to._id) throw new ConvexError("Choose a different session to move to.");
    if (from.userId !== to.userId) throw new ConvexError("Both sessions must belong to the same person.");
    if (to.disabledAt || Date.parse(to.expiresAt) <= Date.now()) throw new ConvexError("The new session is closed.");
    const event = to.calendarEventId ? await ctx.db.get(to.calendarEventId) : null;
    if (!event || event.eventStatus === "cancelled") throw new ConvexError("The new session's meeting is missing.");
    const salesperson = await ctx.db.get(to.userId);
    if (!salesperson) throw new ConvexError("Session owner not found.");

    const newTitle = args.newTitle?.trim();
    if (newTitle && newTitle !== to.title) await ctx.db.patch(to._id, { title: newTitle });
    const title = newTitle || to.title || "Online session";
    const fromTitle = from.title || "Online session";

    const timeZone = await getWorkspaceTimeZone(ctx);
    const now = new Date();
    const nowIso = now.toISOString();
    const fromStart = new Date(timeWindowStartsAt(windowOf(from), timeZone)).toISOString();
    const toStart = new Date(timeWindowStartsAt(windowOf(to), timeZone)).toISOString();
    const label = (iso: string) =>
      new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
    const joinUrl = to.joinUrl ?? event.joinUrl;

    const existing = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", to._id))
      .collect();
    const bookedEmails = new Set(existing.filter((row) => row.status === "booked").map((row) => row.recipientEmail));

    let moved = 0;
    let alreadyRegistered = 0;
    for (const { bookingLinkId, tokenHash } of args.rows) {
      const row = await ctx.db.get(bookingLinkId);
      if (!row || row.timeLinkId !== from._id || row.status !== "booked") continue;
      await ctx.db.patch(row._id, { status: "cancelled" });
      if (bookedEmails.has(row.recipientEmail)) {
        alreadyRegistered += 1;
        continue;
      }
      bookedEmails.add(row.recipientEmail);
      await ctx.db.insert("crm_booking_links", {
        tokenHash,
        salesUserId: to.userId,
        ...(row.leadId ? { leadId: row.leadId } : {}),
        recipientEmail: row.recipientEmail,
        recipientName: row.recipientName,
        company: row.company,
        recipientPhone: row.recipientPhone,
        status: "booked",
        slotStartAt: toStart,
        slotEndAt: to.expiresAt,
        source: "personal",
        timeLinkId: to._id,
        groupSession: true,
        calendarEventId: event._id,
        ...(joinUrl ? { joinUrl } : {}),
        createdAt: nowIso,
        expiresAt: to.expiresAt,
        bookedAt: nowIso,
      });
      const lead = row.leadId ? await ctx.db.get(row.leadId) : null;
      if (lead) {
        await ctx.db.patch(lead._id, {
          ...(to.tag && !lead.tag ? { tag: to.tag } : {}),
          notes: [
            ...lead.notes,
            {
              date: localDateKey(now.getTime(), timeZone),
              text: `"${fromTitle}" on ${label(fromStart)} was rescheduled; moved to "${title}" on ${label(toStart)} with ${salesperson.fullName}.`,
              authorUserId: salesperson._id,
              authorName: "Booking link",
              createdAt: nowIso,
            },
          ],
          updatedAt: nowIso,
        });
        await recordLeadActivity(ctx, lead._id, nowIso, true);
      }
      moved += 1;
    }
    if (!from.disabledAt) await ctx.db.patch(from._id, { disabledAt: nowIso });
    return {
      moved,
      alreadyRegistered,
      toTimeLinkId: to._id,
      fromCalendarEventId: from.calendarEventId ?? null,
      fromStartAt: fromStart,
      fromTitle,
    };
  },
});

/**
 * Target registrations for people moved from `fromTimeLinkId` (their old row is cancelled), with the
 * token hash used to build their email.
 */
export const listMovedGroupRegistrations = internalQuery({
  args: { fromTimeLinkId: v.id("crm_time_booking_links"), toTimeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const oldRows = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", args.fromTimeLinkId))
      .collect();
    const movedEmails = new Set(oldRows.filter((row) => row.status === "cancelled").map((row) => row.recipientEmail));
    const rows = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_timeLink", (index) => index.eq("timeLinkId", args.toTimeLinkId))
      .collect();
    const result = [];
    for (const row of rows) {
      if (row.status !== "booked" || !movedEmails.has(row.recipientEmail)) continue;
      const sent = await ctx.db
        .query("crm_email_log")
        .withIndex("by_sourceRef", (index) => index.eq("sourceRef", `booking_reschedule:${String(row._id)}`))
        .collect();
      if (sent.some((entry) => entry.status === "sent")) continue;
      result.push(row.tokenHash);
    }
    return result;
  },
});

/** A personal-link booking that failed: its one-time link is closed so it never lingers open. */
export const cancelUnbookedLink = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (link && link.status !== "booked") await ctx.db.patch(link._id, { status: "cancelled" });
    return null;
  },
});

/**
 * The lead a personal-link booking belongs to: an existing (not archived) lead with the booker's
 * email or phone, else a new lead owned by the salesperson whose link it is.
 */
async function leadForPersonalBooking(ctx: MutationCtx, link: Doc<"crm_booking_links">, salesperson: Doc<"users">, nowIso: string) {
  const email = normalizeEmail(link.recipientEmail);
  const phone = normalizePhone(link.recipientPhone);
  for (const lead of await ctx.db.query("crm_leads").collect()) {
    if (isRecordArchived(lead)) continue;
    if (email && normalizeEmail(lead.email) === email) return lead;
    if (phone && [lead.phone, lead.mobile].some((value) => normalizePhone(value) === phone)) return lead;
  }
  const [firstName = "", ...rest] = link.recipientName.trim().split(/\s+/);
  const input = await canonicalizeLeadInput(
    ctx,
    {
      firstName,
      lastName: rest.join(" "),
      company: link.company,
      email: link.recipientEmail,
      phone: link.recipientPhone || undefined,
      leadStatus: "New",
      dataSource: PERSONAL_BOOKING_DATA_SOURCE,
      description: `Booked a meeting with ${salesperson.fullName} through their personal booking link.`,
    },
    salesperson.fullName,
    { requireCompany: false, ownershipMode: "actor" },
  );
  const leadId = await ctx.db.insert("crm_leads", {
    ...input,
    lastContactDate: undefined,
    leadOwner: salesperson.fullName,
    ownerName: salesperson.fullName,
    ownerUserId: salesperson._id,
    notes: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    createdByUserId: salesperson._id,
    updatedByUserId: salesperson._id,
  });
  const created = await ctx.db.get(leadId);
  if (!created) throw new ConvexError("The lead could not be created.");
  if (activeOpportunityLeadStatuses.has(created.status)) {
    await ensurePrimaryLeadOpportunity(ctx, created, salesperson, nowIso);
  }
  await appendAdminAuditEvent(ctx, {
    occurredAt: nowIso,
    actorUserId: salesperson._id,
    actorDisplayName: salesperson.fullName,
    eventType: "lead.created",
    aggregateType: "lead",
    aggregateId: leadId,
    detail: `Lead created by a booking on ${salesperson.fullName}'s personal booking link.`,
    data: { bookingLinkId: link._id },
    metadata: { source: "personal-booking-link" },
  });
  return (await ctx.db.get(leadId)) ?? created;
}

// ---- Settings (Emails → Automations) ----

async function requireSettingsManager(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  const user = userId ? await ctx.db.get(userId) : null;
  if (!user || user.status !== "active") throw new ConvexError("Not authenticated.");
  if (!SETTINGS_MANAGER_PROFILES.has(user.profileKey)) {
    throw new ConvexError("Only administrators and sales managers can change booking automation.");
  }
  return user;
}

export const getBookingSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const viewer = userId ? await ctx.db.get(userId) : null;
    if (!viewer || viewer.status !== "active") return null;
    const canManage = SETTINGS_MANAGER_PROFILES.has(viewer.profileKey);
    const settings = await loadSettings(ctx);
    const users = (await ctx.db.query("users").withIndex("by_status", (index) => index.eq("status", "active")).collect())
      .filter(isAssignableLeadOwner)
      .sort((left, right) => left.fullName.localeCompare(right.fullName));
    const people = [];
    for (const user of users) people.push({ id: user._id, name: user.fullName, missing: await bookingReadiness(ctx, user) });
    const templates = (await ctx.db.query("crm_email_templates").withIndex("by_shared", (index) => index.eq("shared", true)).collect())
      .filter((template) => !template.archivedAt)
      .map((template) => ({ id: template._id, name: template.name, hasBookingLink: usesBookingLink(template.subject, template.body, template.bodyDocument) }));
    return {
      canManage,
      viewerMissing: await bookingReadiness(ctx, viewer),
      enabled: settings?.enabled ?? false,
      templateId: settings?.templateId ?? null,
      teamUserIds: settings?.teamUserIds ?? [],
      rules: rulesFrom(settings),
      confirmationMessage: confirmationMessageFrom(settings),
      lastRunAt: settings?.lastRunAt ?? null,
      lastRunError: settings?.lastRunError ?? null,
      people,
      templates,
    };
  },
});

export const saveBookingSettings = mutation({
  args: {
    enabled: v.boolean(),
    templateId: v.optional(v.id("crm_email_templates")),
    teamUserIds: v.array(v.id("users")),
    weekHours: v.array(v.object({ day: v.number(), startMinutes: v.number(), endMinutes: v.number() })),
    meetingMinutes: v.number(),
    minNoticeMinutes: v.number(),
    horizonDays: v.number(),
    bufferMinutes: v.number(),
    maxPerDay: v.number(),
    confirmationMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireSettingsManager(ctx);
    const rules: BookingRules = {
      weekHours: [...args.weekHours].sort((left, right) => left.day - right.day),
      meetingMinutes: args.meetingMinutes,
      minNoticeMinutes: args.minNoticeMinutes,
      horizonDays: args.horizonDays,
      bufferMinutes: args.bufferMinutes,
      maxPerDay: args.maxPerDay,
    };
    const rulesError = bookingRulesError(rules);
    if (rulesError) throw new ConvexError(rulesError);
    const confirmationMessage = args.confirmationMessage.trim();
    if (!confirmationMessage) throw new ConvexError("Enter the message people see after booking.");
    if (confirmationMessage.length > MAX_BOOKING_CONFIRMATION_LENGTH) {
      throw new ConvexError(`The booking message must be ${MAX_BOOKING_CONFIRMATION_LENGTH} characters or fewer.`);
    }
    const teamUserIds = [...new Set(args.teamUserIds)];
    if (teamUserIds.length > 50) throw new ConvexError("Choose at most 50 team members.");
    for (const id of teamUserIds) {
      const user = await ctx.db.get(id);
      if (!user || !isAssignableLeadOwner(user)) throw new ConvexError("Every team member must be an active sales user.");
    }
    if (args.enabled) {
      const template = args.templateId ? await ctx.db.get(args.templateId) : null;
      if (!template || template.archivedAt || !template.shared) {
        throw new ConvexError("Choose a shared email template for the automatic booking email.");
      }
      if (!usesBookingLink(template.subject, template.body, template.bodyDocument)) {
        throw new ConvexError("The template must include the {{booking_link}} merge field.");
      }
      if (!teamUserIds.length) throw new ConvexError("Choose at least one team member.");
    }
    const now = new Date().toISOString();
    const existing = await loadSettings(ctx);
    const values = {
      enabled: args.enabled,
      templateId: args.templateId,
      teamUserIds,
      ...rules,
      // Clear the legacy single window once per-day hours are saved.
      workDays: undefined,
      dayStartMinutes: undefined,
      dayEndMinutes: undefined,
      confirmationMessage,
      updatedAt: now,
      updatedByUserId: actor._id,
    };
    if (existing) {
      await ctx.db.patch(existing._id, { ...values, nextIndex: existing.nextIndex % Math.max(teamUserIds.length, 1) });
    } else {
      await ctx.db.insert("booking_automation_settings", { ...values, nextIndex: 0 });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "email.template_changed",
      aggregateType: "settings",
      aggregateId: args.templateId ?? "booking-automation",
      detail: `${args.enabled ? "Enabled" : "Updated"} the automatic booking email (${teamUserIds.length} team member(s)).`,
      data: { enabled: args.enabled, teamSize: teamUserIds.length },
      metadata: { source: "booking-automation" },
    });
    return { saved: true };
  },
});

// ---- Automation (new Google Ads form leads) ----

/** Picks the next ready team member, reassigns the lead to them, and returns what the email needs. */
export const assignNextSalesperson = internalMutation({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args) => {
    const settings = await loadSettings(ctx);
    if (!settings?.enabled || !settings.templateId) return { ok: false as const, reason: "Booking automation is off." };
    const template = await ctx.db.get(settings.templateId);
    if (!template || template.archivedAt) return { ok: false as const, reason: "The booking email template is missing." };
    const lead = await ctx.db.get(args.leadId);
    if (!lead || lead.archivedAt) return { ok: false as const, reason: "Lead not found." };
    const ready = new Map<string, Doc<"users">>();
    for (const id of settings.teamUserIds) {
      const user = await ctx.db.get(id);
      if (user && !(await bookingReadiness(ctx, user)).length) ready.set(id, user);
    }
    const pick = nextRoundRobin(settings.teamUserIds, settings.nextIndex, (id) => ready.has(id));
    const now = new Date().toISOString();
    if (!pick) {
      const reason = "No booking team member is ready (Google Calendar with booking permission and a sender address are required).";
      await ctx.db.patch(settings._id, { lastRunAt: now, lastRunError: reason });
      return { ok: false as const, reason };
    }
    const owner = ready.get(pick.member)!;
    if (await reassignLeadOwner(ctx, owner, lead, owner, now)) {
      // A new form lead went to this salesperson by round robin: tell them (actor null = the system).
      await notifyAssignment(ctx, {
        owner,
        actor: null,
        kind: "lead",
        records: [{ id: lead._id, label: lead.name || lead.company || "New lead", detail: [lead.company, lead.leadSource].filter(Boolean).join(" · ") || null }],
      });
    }
    await ctx.db.patch(settings._id, { nextIndex: pick.nextIndex });
    return {
      ok: true as const,
      salesUserId: owner._id,
      senderName: owner.emailDisplayName?.trim() || owner.fullName,
      template: { subject: template.subject, body: template.body, bodyDocument: template.bodyDocument },
      templateId: template._id,
      lead: {
        email: lead.email,
        name: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name,
        firstName: lead.firstName || "",
        company: lead.company,
      },
    };
  },
});

export const recordAutomationResult = internalMutation({
  args: { error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const settings = await loadSettings(ctx);
    if (!settings) return;
    await ctx.db.patch(settings._id, {
      lastRunAt: new Date().toISOString(),
      lastRunError: args.error ? args.error.slice(0, 500) : undefined,
    });
  },
});

export const isAutomationEnabled = internalQuery({
  args: {},
  handler: async (ctx) => Boolean((await loadSettings(ctx))?.enabled),
});

/** Sender and addresses for the booking confirmation emails (after `finalizeBooking`). */
export const getBookingEmailContext = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const link = await linkByHash(ctx, args.tokenHash);
    if (!link || link.status !== "booked" || !link.slotStartAt || !link.slotEndAt) return null;
    const salesperson = await ctx.db.get(link.salesUserId);
    if (!salesperson) return null;
    const sender = await getUserEmailSender(ctx, salesperson);
    const meetingEvent = link.calendarEventId ? await ctx.db.get(link.calendarEventId) : null;
    const profile = await loadCompanyProfile(ctx);
    return {
      linkId: link._id,
      // Shared with the booking reminders' invite.ics (Google's UID when it is a Google Meet event).
      inviteUid: meetingInviteUid(
        {
          calendarEventId: meetingEvent ? String(meetingEvent._id) : null,
          conferenceProvider: meetingEvent?.conferenceProvider,
          providerEventId: meetingEvent?.providerEventId,
          bookingLinkId: String(link._id),
        },
        profile.emailSenderDomain,
      ),
      salesUserId: salesperson._id,
      sender,
      // The salesperson's own copy goes to their personal sender address, else their login email.
      ownerEmail: sender?.senderEmail ?? salesperson.email ?? null,
      ownerName: salesperson.fullName,
      recipientEmail: link.recipientEmail,
      recipientName: link.recipientName,
      recipientPhone: await bookerPhone(ctx, link),
      company: link.company,
      leadId: link.leadId ?? null,
      dealId: link.dealId ?? null,
      slotStartAt: link.slotStartAt,
      slotEndAt: link.slotEndAt,
      joinUrl: link.joinUrl ?? null,
      confirmationMessage: confirmationMessageFrom(await loadSettings(ctx)),
      timeZone: await getWorkspaceTimeZone(ctx),
      // Group session registrations: the session title, and no per-person email to the salesperson.
      groupTitle: link.groupSession && link.timeLinkId ? ((await ctx.db.get(link.timeLinkId))?.title ?? "Online session") : null,
    };
  },
});

// ---- Reminder emails to the booker (24 hours and 30 minutes before; bookingReminderActions.ts) ----

const REMINDER_LOOKBACK_MS = 30 * DAY_MS;

/** Booked meetings with a reminder due now, at the demo's current time (reschedules included). */
export const listDueReminders = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    // The original slot is searched back 30 days so a meeting moved later is still found.
    const links = await ctx.db
      .query("crm_booking_links")
      .withIndex("by_status_slot", (q) =>
        q
          .eq("status", "booked")
          .gte("slotStartAt", new Date(args.now - REMINDER_LOOKBACK_MS).toISOString())
          .lte("slotStartAt", new Date(args.now + REMINDER_LEAD_MS["24h"]).toISOString()),
      )
      .collect();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const profile = await loadCompanyProfile(ctx);
    const due = [];
    for (const link of links) {
      if (!link.slotStartAt) continue;
      let startAt = link.slotStartAt;
      let joinUrl = link.joinUrl ?? null;
      let meetingEventId = link.calendarEventId ?? null;
      if (link.demoId) {
        const demo = await ctx.db.get(link.demoId);
        // Cancelled, completed, or deleted meetings get no reminder.
        if (!demo || (demo.status !== "Scheduled" && demo.status !== "Rescheduled")) continue;
        if (demo.scheduledAt) startAt = new Date(Date.parse(demo.scheduledAt)).toISOString();
        if (demo.calendarEventId !== link.calendarEventId) {
          // Rescheduled onto a new meeting: use its link (none if it has none).
          const event = demo.calendarEventId ? await ctx.db.get(demo.calendarEventId) : null;
          joinUrl = event && event.eventStatus !== "cancelled" ? event.joinUrl ?? null : null;
          meetingEventId = event && event.eventStatus !== "cancelled" ? event._id : null;
        }
      }
      if (link.groupSession && link.calendarEventId) {
        // A cancelled group session gets no reminders.
        const event = await ctx.db.get(link.calendarEventId);
        if (!event || event.eventStatus === "cancelled") continue;
      }
      const stage = dueReminderStage({
        startAt,
        bookedAt: link.bookedAt,
        now: args.now,
        sent24For: link.reminder24hSentFor,
        sent30For: link.reminder30mSentFor,
      });
      if (!stage) continue;
      const salesperson = await ctx.db.get(link.salesUserId);
      if (!salesperson) continue;
      const meetingEvent = meetingEventId ? await ctx.db.get(meetingEventId) : null;
      due.push({
        linkId: link._id,
        stage,
        startAt,
        // Same length as the booked slot, for the "Add to my calendar" links.
        endAt:
          link.slotStartAt && link.slotEndAt
            ? new Date(Date.parse(startAt) + (Date.parse(link.slotEndAt) - Date.parse(link.slotStartAt))).toISOString()
            : null,
        salesUserId: salesperson._id,
        sender: await getUserEmailSender(ctx, salesperson),
        recipientEmail: link.recipientEmail,
        recipientName: link.recipientName,
        company: link.company,
        leadId: link.leadId ?? null,
        dealId: link.dealId ?? null,
        joinUrl,
        // Shared with the booking confirmation's invite.ics, so the reminder updates the same entry.
        inviteUid: meetingInviteUid(
          {
            calendarEventId: meetingEvent ? String(meetingEvent._id) : null,
            conferenceProvider: meetingEvent?.conferenceProvider,
            providerEventId: meetingEvent?.providerEventId,
            bookingLinkId: String(link._id),
          },
          profile.emailSenderDomain,
        ),
        companyName: profile.companyName,
        timeZone,
      });
    }
    return due;
  },
});

export const markReminderSent = internalMutation({
  args: { linkId: v.id("crm_booking_links"), stage: v.union(v.literal("24h"), v.literal("30m")), startAt: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.linkId, args.stage === "24h" ? { reminder24hSentFor: args.startAt } : { reminder30mSentFor: args.startAt });
  },
});
