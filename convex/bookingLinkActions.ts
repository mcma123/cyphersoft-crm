"use node";

// Node side of booking links (see bookingLinks.ts): token issuing, the public booking page's
// availability and booking actions (no sign-in; the token is the credential), and the automatic
// booking email for new Google Ads form leads.
import { createHash, randomBytes } from "node:crypto";
import { getAuthUserId } from "@convex-dev/auth/server";
import { Resend as ResendComponent } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import { requireCrmAppOrigin } from "./appUrl";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { addToCalendarHtml, addToCalendarText, calendarLinks } from "./addToCalendar.lib";
import {
  availableSlots,
  bookingEventDescription,
  bookingInviteIcs,
  isOfferedSlot,
  localDateKey,
  minutesFromTime,
  overlaps,
  type BookingSlot,
  validBookingPhone,
} from "./bookingSlots.lib";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { escapeHtml } from "./forecastShared";
import { firstNameFrom, renderBulkEmailTemplate, usesBookingLink } from "./bulkEmail.lib";
import { createProviderMeetingForUser, googleBusyIntervals } from "./calendarIntegrations";
import { personalizeEmailDocument } from "./emailDocument.lib";
import { bookingLinkFor } from "./emailTemplates.lib";
import { deliverLeadEmail } from "./leadEmails";
import { loadCompanyProfileForAction } from "./companyProfileActions";

const MAX_TOKEN_LENGTH = 100;
const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

// The public CRM origin is shared with approval emails (appUrl.ts).
const bookingAppUrl = requireCrmAppOrigin;

export type BookingLinkRecipient = {
  leadId?: Id<"crm_leads">;
  dealId?: Id<"crm_deals">;
  recipientEmail: string;
  recipientName: string;
  company: string;
};

/** Issues one booking link per recipient for `salesUserId`; returns URLs in the same order. */
export async function issueBookingLinks(
  ctx: ActionCtx,
  salesUserId: Id<"users">,
  source: "automation" | "manual",
  recipients: readonly BookingLinkRecipient[],
) {
  const origin = bookingAppUrl();
  const tokens = recipients.map(() => randomBytes(32).toString("base64url"));
  await ctx.runMutation(internal.bookingLinks.storeLinks, {
    salesUserId,
    source,
    links: recipients.map((recipient, index) => ({ ...recipient, tokenHash: tokenHash(tokens[index]) })),
  });
  return tokens.map((token) => `${origin}/book/${token}`);
}

function cleanToken(token: string) {
  const value = token.trim();
  if (!value || value.length > MAX_TOKEN_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  return value;
}

function localDateTime(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}

type BookingPageState =
  | { state: "invalid" | "expired" | "cancelled" | "unavailable" | "taken"; salespersonName?: string }
  | { state: "group"; salespersonName: string; timeZone: string; title: string; startAt: string; endAt: string; full: boolean }
  | { state: "booked"; salespersonName: string; recipientName: string; slotStartAt: string | null; joinUrl: string | null; recipientEmail: string; timeZone: string; confirmationMessage: string }
  | {
      state: "open";
      salespersonName: string;
      recipientName: string;
      timeZone: string;
      meetingMinutes: number;
      slots: BookingSlot[];
      // Set for a booking link for a specific time: only this day is offered.
      onlyDate: string | null;
    };

/** What the public booking pages receive: the state plus the company name (nothing else of the profile). */
type PublicBookingState = BookingPageState & { companyName: string };

async function withCompanyName(ctx: ActionCtx, state: BookingPageState): Promise<PublicBookingState> {
  return { ...state, companyName: (await loadCompanyProfileForAction(ctx)).companyName };
}

type OpenContext = {
  connection: Parameters<typeof googleBusyIntervals>[1];
  rules: Parameters<typeof availableSlots>[0];
  windowStart: string;
  windowEnd: string;
  crmBusy: Parameters<typeof availableSlots>[1];
  bookedPerDay: Parameters<typeof availableSlots>[4];
  timeZone: string;
  onlyDate: string | null;
};

/** Open times: the booking rules minus Google free/busy and CRM busy time. Throws when Google cannot be read. */
async function openSlots(ctx: ActionCtx, context: OpenContext) {
  const googleBusy = await googleBusyIntervals(ctx, context.connection, context.windowStart, context.windowEnd);
  const slots = availableSlots(context.rules, [...googleBusy, ...context.crmBusy], Date.now(), context.timeZone, context.bookedPerDay);
  return context.onlyDate ? slots.filter((slot) => slot.date === context.onlyDate) : slots;
}

/** Public: the booking page's data. */
export const getBookingAvailability = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<PublicBookingState> =>
    withCompanyName(ctx, await emailedBookingState(ctx, args.token)),
});

async function emailedBookingState(ctx: ActionCtx, rawToken: string): Promise<BookingPageState> {
  const token = cleanToken(rawToken);
  if (!token) return { state: "invalid" };
  const context = await ctx.runQuery(internal.bookingLinks.getLinkContext, { tokenHash: tokenHash(token) });
  if (context.state === "booked") {
    return {
      state: "booked",
      salespersonName: context.salespersonName,
      recipientName: context.recipientName,
      slotStartAt: context.slotStartAt,
      joinUrl: context.joinUrl,
      recipientEmail: context.recipientEmail,
      timeZone: context.timeZone,
      confirmationMessage: context.confirmationMessage,
    };
  }
  if (context.state !== "open") {
    return { state: context.state, salespersonName: "salespersonName" in context ? context.salespersonName : undefined };
  }
  let slots;
  try {
    slots = await openSlots(ctx, context);
  } catch (error) {
    console.error(`Booking availability failed: ${error instanceof Error ? error.message : String(error)}`);
    return { state: "unavailable", salespersonName: context.salespersonName };
  }
  return {
    state: "open",
    salespersonName: context.salespersonName,
    recipientName: context.recipientName,
    timeZone: context.timeZone,
    meetingMinutes: context.rules.meetingMinutes,
    slots,
    onlyDate: context.onlyDate,
  };
}

type BookingResult = { slotStartAt: string; joinUrl: string | null; recipientEmail: string; label: string };

/** Public: books `startAt` for the link's salesperson (Google Meet + invite, demo, note). */
export const bookSlot = action({
  args: { token: v.string(), startAt: v.string() },
  handler: async (ctx, args): Promise<BookingResult> => {
    const token = cleanToken(args.token);
    if (!token) throw new ConvexError("This booking link is not valid.");
    return bookWithLink(ctx, tokenHash(token), args.startAt);
  },
});

async function bookWithLink(ctx: ActionCtx, hash: string, startAt: string): Promise<BookingResult> {
  const context = await ctx.runQuery(internal.bookingLinks.getLinkContext, { tokenHash: hash });
  if (context.state === "booked") throw new ConvexError("This meeting has already been booked.");
  if (context.state !== "open") throw new ConvexError("This booking link can no longer be used.");
  const now = Date.now();
  const wrongDay = context.onlyDate !== null && localDateKey(Date.parse(startAt), context.timeZone) !== context.onlyDate;
  if (wrongDay || !isOfferedSlot(context.rules, startAt, now, context.timeZone)) {
    throw new ConvexError("That time is not available. Please choose another time.");
  }
  const start = Date.parse(startAt);
  const endAt = new Date(start + context.rules.meetingMinutes * 60_000).toISOString();
  await ctx.runMutation(internal.bookingLinks.claimSlot, { tokenHash: hash, startAt, endAt });
  try {
    // Keep the configured gap around the meeting free on Google Calendar too.
    const buffer = context.rules.bufferMinutes * 60_000;
    const guarded = { start: start - buffer, end: Date.parse(endAt) + buffer };
    const busy = await googleBusyIntervals(
      ctx,
      context.connection,
      new Date(guarded.start).toISOString(),
      new Date(guarded.end).toISOString(),
    );
    if (busy.some((interval) => overlaps(guarded, interval))) {
      throw new ConvexError("That time was just taken. Please choose another time.");
    }
    const local = localDateTime(startAt, context.timeZone);
    const { companyName } = await loadCompanyProfileForAction(ctx);
    const meeting = await createProviderMeetingForUser(ctx, context.salesUserId, {
      provider: "google_meet",
      title: `Meeting: ${
        context.recipientName && context.company && context.company !== context.recipientName
          ? `${context.recipientName} (${context.company})`
          : context.recipientName || context.company || "Organization"
      } – ${companyName}`,
      date: local.date,
      time: local.time,
      durationMinutes: context.rules.meetingMinutes,
      attendeeEmails: [context.recipientEmail],
      sendInvitations: true,
      attendeeLabel: context.recipientName,
      // The salesperson sees who booked straight in their Google Calendar event.
      notes: bookingEventDescription({
        companyName,
        name: context.recipientName,
        company: context.company,
        email: context.recipientEmail,
        phone: context.recipientPhone,
        confirmationMessage: context.confirmationMessage,
      }),
      guestsCanInviteOthers: true,
      // normalizeRequestKey allows only [A-Za-z0-9_-]{8,120}.
      requestKey: `booking-${String(context.linkId)}-${start}`,
    });
    const booked = await ctx.runMutation(internal.bookingLinks.finalizeBooking, {
      tokenHash: hash,
      calendarEventId: meeting.calendarEventId,
      joinUrl: meeting.joinUrl ?? undefined,
    });
    // The booking is stored; a confirmation email failure is logged and never undoes it.
    try {
      await sendBookingConfirmations(ctx, hash);
    } catch (error) {
      console.error(`Booking confirmation emails failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return booked;
  } catch (error) {
    await ctx.runMutation(internal.bookingLinks.releaseClaim, { tokenHash: hash });
    if (error instanceof ConvexError) throw error;
    console.error(`Booking failed: ${error instanceof Error ? error.message : String(error)}`);
    throw new ConvexError("We could not book that time. Please try again or reply to the email.");
  }
}

// ---- Personal links (/meet/<token>): one reusable link per salesperson ----

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Signed-in: makes (or replaces) the user's personal booking link and returns its token. */
export const createMyPersonalBookingLink = action({
  args: {},
  handler: async (ctx): Promise<{ token: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    // 96 random bits: unguessable, and short enough to share in a WhatsApp message.
    const token = randomBytes(12).toString("base64url");
    await ctx.runMutation(internal.bookingLinks.replacePersonalLink, { userId, token });
    return { token };
  },
});

/**
 * Signed-in: a booking link for a specific time (e.g. 19 November 15:00-16:00). Visitors to
 * /meet/<token> only see open slots in that window; it stops working when the window ends.
 */
export const createTimeBookingLink = action({
  args: {
    date: v.string(),
    startTime: v.string(),
    endTime: v.string(),
    meetingMinutes: v.number(),
    singleUse: v.boolean(),
    // Group session: one shared Google Meet for everyone who registers.
    group: v.optional(v.boolean()),
    title: v.optional(v.string()),
    maxAttendees: v.optional(v.number()),
    // Lead Tag given to everyone who registers (group sessions).
    tag: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ token: string; missing: string[]; joinUrl: string | null }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const startMinutes = minutesFromTime(args.startTime);
    const endMinutes = minutesFromTime(args.endTime);
    if (startMinutes === null || endMinutes === null) throw new ConvexError("Choose a start and end time.");
    const token = randomBytes(12).toString("base64url");
    const { timeLinkId, missing } = await ctx.runMutation(internal.bookingLinks.storeTimeLink, {
      userId,
      token,
      date: args.date,
      startMinutes,
      endMinutes,
      meetingMinutes: args.meetingMinutes,
      singleUse: args.singleUse,
      ...(args.group ? { group: true, title: args.title, maxAttendees: args.maxAttendees, tag: args.tag } : {}),
    });
    if (!args.group) return { token, missing, joinUrl: null };
    // The session's one Google Meet, on the salesperson's calendar. Registrants are added later
    // (hidden from each other) and get the link from the CRM's confirmation email.
    try {
      const meeting = await createProviderMeetingForUser(ctx, userId, {
        provider: "google_meet",
        title: (args.title ?? "").trim().replace(/\s+/g, " ") || "Online session",
        date: args.date,
        time: args.startTime,
        durationMinutes: args.meetingMinutes,
        attendeeEmails: [],
        sendInvitations: false,
        notes: "Group session. People register through the CRM booking link.",
        requestKey: `group-${token}`,
      });
      await ctx.runMutation(internal.bookingLinks.attachGroupMeeting, {
        timeLinkId,
        calendarEventId: meeting.calendarEventId,
        ...(meeting.joinUrl ? { joinUrl: meeting.joinUrl } : {}),
      });
      return { token, missing, joinUrl: meeting.joinUrl ?? null };
    } catch (error) {
      await ctx.runMutation(internal.bookingLinks.discardTimeLink, { timeLinkId });
      throw error instanceof ConvexError
        ? error
        : new ConvexError(`Could not create the Google Meet: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
});

/** Public: the personal booking page's data (the booker enters their details when booking). */
export const getPersonalBookingAvailability = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<PublicBookingState> =>
    withCompanyName(ctx, await personalBookingState(ctx, args.token)),
});

async function personalBookingState(ctx: ActionCtx, rawToken: string): Promise<BookingPageState> {
  const token = cleanToken(rawToken);
  if (!token) return { state: "invalid" };
  const context = await ctx.runQuery(internal.bookingLinks.getPersonalLinkContext, { token });
  if (context.state === "group") {
    return {
      state: "group",
      salespersonName: context.salespersonName,
      timeZone: context.timeZone,
      title: context.title,
      startAt: context.startAt,
      endAt: context.endAt,
      full: context.full,
    };
  }
  if (context.state !== "open") {
    return { state: context.state, salespersonName: "salespersonName" in context ? context.salespersonName : undefined };
  }
  let slots;
  try {
    slots = await openSlots(ctx, context);
  } catch (error) {
    console.error(`Booking availability failed: ${error instanceof Error ? error.message : String(error)}`);
    return { state: "unavailable", salespersonName: context.salespersonName };
  }
  return {
    state: "open",
    salespersonName: context.salespersonName,
    recipientName: "",
    timeZone: context.timeZone,
    meetingMinutes: context.rules.meetingMinutes,
    slots,
    onlyDate: context.onlyDate,
  };
}

function cleanBookerDetails(args: { name: string; email: string; company: string; phone?: string }) {
  const name = args.name.trim().replace(/\s+/g, " ");
  const email = args.email.trim().toLowerCase();
  const company = args.company.trim().replace(/\s+/g, " ");
  const phone = validBookingPhone(args.phone);
  if (!name || name.length > 120) throw new ConvexError("Please enter your name.");
  if (!EMAIL_PATTERN.test(email) || email.length > 200) throw new ConvexError("Please enter a valid email address.");
  if (!company || company.length > 160) throw new ConvexError("Please enter your organization.");
  if (!phone) throw new ConvexError("Please enter your phone number (at least 7 digits).");
  return { name, email, company, phone };
}

/**
 * Public: registers for a group session (one shared Google Meet). Returns the registrant's own
 * /book/<token> page, or `alreadyRegistered` when this email registered before.
 */
export const registerForGroupSession = action({
  args: { token: v.string(), name: v.string(), email: v.string(), company: v.string(), phone: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ alreadyRegistered: boolean; token: string | null }> => {
    const token = cleanToken(args.token);
    if (!token) throw new ConvexError("This link is not valid.");
    const details = cleanBookerDetails(args);
    const bookingToken = randomBytes(32).toString("base64url");
    const hash = tokenHash(bookingToken);
    const result = await ctx.runMutation(internal.bookingLinks.registerGroupAttendee, {
      token,
      tokenHash: hash,
      recipientEmail: details.email,
      recipientName: details.name,
      company: details.company,
      recipientPhone: details.phone,
    });
    if (result.duplicate) return { alreadyRegistered: true, token: null };
    // The registration is stored; a confirmation email failure is logged and never undoes it.
    try {
      await sendBookingConfirmations(ctx, hash);
    } catch (error) {
      console.error(`Group session confirmation email failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { alreadyRegistered: false, token: bookingToken };
  },
});

/**
 * Public: books `startAt` through a personal link. The booker gets their own one-time link (returned
 * so the page can show the booked state from /book/<token>); the lead is matched or created on booking.
 */
export const bookPersonalSlot = action({
  args: {
    token: v.string(),
    startAt: v.string(),
    name: v.string(),
    email: v.string(),
    company: v.string(),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<BookingResult & { token: string }> => {
    const token = cleanToken(args.token);
    if (!token) throw new ConvexError("This booking link is not valid.");
    const { name, email, company, phone } = cleanBookerDetails(args);
    const bookingToken = randomBytes(32).toString("base64url");
    const hash = tokenHash(bookingToken);
    await ctx.runMutation(internal.bookingLinks.startPersonalBooking, {
      token,
      tokenHash: hash,
      recipientEmail: email,
      recipientName: name,
      company,
      recipientPhone: phone,
    });
    try {
      return { ...(await bookWithLink(ctx, hash, args.startAt)), token: bookingToken };
    } catch (error) {
      await ctx.runMutation(internal.bookingLinks.cancelUnbookedLink, { tokenHash: hash });
      throw error;
    }
  },
});

/** Sends the automatic booking email to one new form lead (round-robin salesperson). */
type Assignment =
  | { ok: false; reason: string }
  | {
      ok: true;
      salesUserId: Id<"users">;
      senderName: string;
      template: { subject: string; body: string; bodyDocument?: string };
      templateId: Id<"crm_email_templates">;
      lead: { email: string; name: string; firstName: string; company: string };
    };

export const sendForNewLead = internalAction({
  args: { leadId: v.id("crm_leads") },
  handler: async (ctx, args): Promise<{ sent: boolean; reason?: string }> => {
    const assignment: Assignment = await ctx.runMutation(internal.bookingLinks.assignNextSalesperson, { leadId: args.leadId });
    if (!assignment.ok) return { sent: false, reason: assignment.reason };
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(assignment.lead.email.trim())) {
        throw new ConvexError("The new lead has no valid email address, so no booking email was sent.");
      }
      const values = {
        firstName: assignment.lead.firstName || firstNameFrom(assignment.lead.name),
        name: assignment.lead.name,
        company: assignment.lead.company,
        senderName: assignment.senderName,
      };
      const template = assignment.template;
      let bookingLink: string | undefined;
      if (usesBookingLink(template.subject, template.body, template.bodyDocument)) {
        [bookingLink] = await issueBookingLinks(ctx, assignment.salesUserId, "automation", [
          { leadId: args.leadId, recipientEmail: assignment.lead.email.trim().toLowerCase(), recipientName: assignment.lead.name, company: assignment.lead.company },
        ]);
      }
      const personal = { ...values, bookingLink };
      await deliverLeadEmail(ctx, assignment.salesUserId, {
        leadId: args.leadId,
        subject: renderBulkEmailTemplate(template.subject, personal).replace(/[\r\n]+/g, " "),
        message: renderBulkEmailTemplate(template.body, personal),
        messageDocument: template.bodyDocument
          ? personalizeEmailDocument(template.bodyDocument, (text) => renderBulkEmailTemplate(text, personal), bookingLinkFor(bookingLink))
          : undefined,
      });
      try {
        await ctx.runMutation(internal.emailTemplates.markTemplateUsed, { templateId: assignment.templateId });
      } catch {
        // Usage stats never fail a delivered email.
      }
      await ctx.runMutation(internal.bookingLinks.recordAutomationResult, {});
      return { sent: true };
    } catch (error) {
      const message = error instanceof ConvexError ? String(typeof error.data === "string" ? error.data : error.message) : error instanceof Error ? error.message : String(error);
      console.error(`Automatic booking email failed for lead ${args.leadId}: ${message}`);
      await ctx.runMutation(internal.bookingLinks.recordAutomationResult, { error: message });
      return { sent: false, reason: message };
    }
  },
});

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date(iso));
}

function paragraphs(text: string) {
  return text
    .split(/\n+/)
    .map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`)
    .join("");
}

/**
 * Confirmation emails after a booking: one to the person who booked (the booking message, time,
 * Meet link) and one to the salesperson, each with an .ics invitation, sent from the salesperson's
 * personal sender and recorded in the email log. Google also sends its own invite to the booker.
 */
async function sendBookingConfirmations(ctx: ActionCtx, hash: string) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const info = await ctx.runQuery(internal.bookingLinks.getBookingEmailContext, { tokenHash: hash });
  if (!apiKey || !info) return;
  const sender = info.sender;
  if (!sender) return;
  const when = formatWhen(info.slotStartAt, info.timeZone);
  const zone = info.timeZone.replace(/_/g, " ");
  const title =
    info.groupTitle ??
    `Meeting: ${info.recipientName || info.company || "Organization"} – ${(await loadCompanyProfileForAction(ctx)).companyName}`;
  const ics = bookingInviteIcs({
    uid: info.inviteUid,
    startAt: info.slotStartAt,
    endAt: info.slotEndAt,
    title,
    description: info.confirmationMessage,
    joinUrl: info.joinUrl,
    organizerName: sender.senderName,
    organizerEmail: sender.senderEmail,
    attendeeName: info.recipientName,
    attendeeEmail: info.recipientEmail,
  });
  const attachment = { filename: "invite.ics", content: Buffer.from(ics, "utf8"), contentType: "text/calendar; method=REQUEST" };
  const links = calendarLinks({
    title,
    startAt: info.slotStartAt,
    endAt: info.slotEndAt,
    details: info.confirmationMessage,
    location: info.joinUrl,
  });
  const calendarHtml = addToCalendarHtml(links);
  const calendarText = links ? `\n\n${addToCalendarText(links)}` : "";
  const meetLine = info.joinUrl
    ? `<p style="margin:0 0 12px"><a href="${escapeHtml(info.joinUrl)}" style="color:#2563eb">Join with Google Meet</a></p>`
    : "";
  let crmUrl: string | null = null;
  try {
    const origin = new URL(process.env.BOOKING_APP_URL?.trim() || process.env.CALENDAR_APP_URL?.trim() || "").origin;
    crmUrl = info.leadId ? `${origin}/leads?lead=${String(info.leadId)}` : `${origin}/calendar`;
  } catch {
    crmUrl = null;
  }
  const who = info.recipientName || info.recipientEmail;
  const messages = [
    {
      ref: "booker",
      to: info.recipientEmail,
      toName: info.recipientName,
      subject: info.groupTitle ? `You're registered: ${info.groupTitle}` : `Your meeting with ${sender.senderName} is confirmed`,
      text: `${info.confirmationMessage}\n\nWhen: ${when} (${zone} time)${info.joinUrl ? `\nGoogle Meet: ${info.joinUrl}` : ""}${calendarText}`,
      html: `${paragraphs(info.confirmationMessage)}<p style="margin:0 0 12px"><strong>When:</strong> ${escapeHtml(when)} (${escapeHtml(zone)} time)</p>${meetLine}${calendarHtml}`,
    },
    ...(info.ownerEmail && !info.groupTitle
      ? [
          {
            ref: "owner",
            to: info.ownerEmail,
            toName: info.ownerName,
            subject: `New booking: ${[info.recipientName, info.company].filter(Boolean).join(", ") || info.recipientEmail} on ${when}`,
            text: `${who} booked a meeting with you.\n\nWhen: ${when} (${zone} time)\nEmail: ${info.recipientEmail}${info.recipientPhone ? `\nPhone: ${info.recipientPhone}` : ""}${info.joinUrl ? `\nGoogle Meet: ${info.joinUrl}` : ""}${crmUrl ? `\nCRM: ${crmUrl}` : ""}${calendarText}`,
            html: `<p style="margin:0 0 12px">${escapeHtml(who)}${info.company ? ` (${escapeHtml(info.company)})` : ""} booked a meeting with you.</p><p style="margin:0 0 12px"><strong>When:</strong> ${escapeHtml(when)} (${escapeHtml(zone)} time)<br><strong>Email:</strong> ${escapeHtml(info.recipientEmail)}${info.recipientPhone ? `<br><strong>Phone:</strong> ${escapeHtml(info.recipientPhone)}` : ""}</p>${meetLine}${calendarHtml}${crmUrl ? `<p style="margin:0 0 12px"><a href="${escapeHtml(crmUrl)}" style="color:#2563eb">Open in the CRM</a></p>` : ""}`,
          },
        ]
      : []),
  ];
  const resend = new Resend(apiKey);
  for (const message of messages) {
    await sendBookingEmail(ctx, resend, {
      ...message,
      sender,
      salesUserId: info.salesUserId,
      sourceRef: `booking_confirmation:${String(info.linkId)}:${message.ref}`,
      target: {
        type: info.leadId ? "lead" : info.dealId ? "deal" : "booking",
        id: String(info.leadId ?? info.dealId ?? info.linkId),
        label: info.company || info.recipientName || undefined,
      },
      attachments: [attachment],
    });
  }
}

/**
 * Admin tool (npx convex run): moves everyone registered for one group session to another, cancels
 * the old session's meeting, adds them to the new Google event, and emails each person that the
 * session moved and they are already registered for the new date. Safe to re-run: moved people are
 * not moved again and nobody is emailed twice.
 */
export const moveGroupSession = internalAction({
  args: {
    fromTimeLinkId: v.id("crm_time_booking_links"),
    toToken: v.string(),
    newTitle: v.optional(v.string()),
    actorUserId: v.id("users"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ moved: number; alreadyRegistered: number; oldMeetingCancelled: boolean | string; emailsSent: number; emailsFailed: number }> => {
    const ids: Id<"crm_booking_links">[] = await ctx.runQuery(internal.bookingLinks.listGroupRegistrationsToMove, { fromTimeLinkId: args.fromTimeLinkId });
    const move: {
      moved: number;
      alreadyRegistered: number;
      toTimeLinkId: Id<"crm_time_booking_links">;
      fromCalendarEventId: Id<"crm_calendar_events"> | null;
      fromStartAt: string;
      fromTitle: string;
    } = await ctx.runMutation(internal.bookingLinks.moveGroupRegistrations, {
      fromTimeLinkId: args.fromTimeLinkId,
      toToken: args.toToken,
      newTitle: args.newTitle,
      rows: ids.map((bookingLinkId: Id<"crm_booking_links">) => ({ bookingLinkId, tokenHash: tokenHash(randomBytes(32).toString("base64url")) })),
    });

    let cancelled: boolean | string = false;
    if (move.fromCalendarEventId) {
      try {
        cancelled = (
          await ctx.runAction(internal.calendarIntegrations.cancelMeetingAsUser, {
            actorUserId: args.actorUserId,
            calendarEventId: move.fromCalendarEventId,
          })
        ).cancelled;
      } catch (error) {
        cancelled = `failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    await ctx.scheduler.runAfter(0, internal.calendarIntegrations.syncGroupSessionAttendees, { timeLinkId: move.toTimeLinkId });

    const hashes: string[] = await ctx.runQuery(internal.bookingLinks.listMovedGroupRegistrations, {
      fromTimeLinkId: args.fromTimeLinkId,
      toTimeLinkId: move.toTimeLinkId,
    });
    let sent = 0;
    let failed = 0;
    for (const hash of hashes) {
      const ok = await sendRescheduleEmail(ctx, hash, { title: move.fromTitle, startAt: move.fromStartAt });
      if (ok) sent += 1;
      else failed += 1;
    }
    return { moved: move.moved, alreadyRegistered: move.alreadyRegistered, oldMeetingCancelled: cancelled, emailsSent: sent, emailsFailed: failed };
  },
});

/** "Your session moved": the new time, Meet link and invite, for a registrant moved by moveGroupSession. */
async function sendRescheduleEmail(ctx: ActionCtx, hash: string, from: { title: string; startAt: string }) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const info = await ctx.runQuery(internal.bookingLinks.getBookingEmailContext, { tokenHash: hash });
  if (!apiKey || !info?.sender) return false;
  const sender = info.sender;
  const title = info.groupTitle ?? "Online session";
  const when = formatWhen(info.slotStartAt, info.timeZone);
  const oldWhen = formatWhen(from.startAt, info.timeZone);
  const newDay = new Intl.DateTimeFormat("en-ZA", { timeZone: info.timeZone, weekday: "long", day: "numeric", month: "long" }).format(
    new Date(info.slotStartAt),
  );
  const zone = info.timeZone.replace(/_/g, " ");
  const ics = bookingInviteIcs({
    uid: info.inviteUid,
    startAt: info.slotStartAt,
    endAt: info.slotEndAt,
    title,
    description: info.confirmationMessage,
    joinUrl: info.joinUrl,
    organizerName: sender.senderName,
    organizerEmail: sender.senderEmail,
    attendeeName: info.recipientName,
    attendeeEmail: info.recipientEmail,
  });
  const links = calendarLinks({ title, startAt: info.slotStartAt, endAt: info.slotEndAt, details: info.confirmationMessage, location: info.joinUrl });
  const greeting = info.recipientName ? `Hi ${firstNameFrom(info.recipientName)},` : "Hi,";
  const intro = `"${from.title}" on ${oldWhen} has been cancelled and moved to ${when}. You're already registered for the new date, so there's nothing you need to do.`;
  const meetLine = info.joinUrl
    ? `<p style="margin:0 0 12px"><a href="${escapeHtml(info.joinUrl)}" style="color:#2563eb">Join with Google Meet</a></p>`
    : "";
  const resend = new Resend(apiKey);
  return sendBookingEmail(ctx, resend, {
    to: info.recipientEmail,
    toName: info.recipientName,
    subject: `Rescheduled: ${title} is now ${newDay}`,
    text: `${greeting}\n\n${intro}\n\nNew date: ${when} (${zone} time)${info.joinUrl ? `\nGoogle Meet: ${info.joinUrl}` : ""}\n\n${info.confirmationMessage}${links ? `\n\n${addToCalendarText(links)}` : ""}`,
    html: `<p style="margin:0 0 12px">${escapeHtml(greeting)}</p><p style="margin:0 0 12px">${escapeHtml(intro)}</p><p style="margin:0 0 12px"><strong>New date:</strong> ${escapeHtml(when)} (${escapeHtml(zone)} time)</p>${meetLine}${paragraphs(info.confirmationMessage)}${addToCalendarHtml(links)}`,
    sender,
    salesUserId: info.salesUserId,
    sourceRef: `booking_reschedule:${String(info.linkId)}`,
    target: {
      type: info.leadId ? "lead" : "booking",
      id: String(info.leadId ?? info.linkId),
      label: info.company || info.recipientName || undefined,
    },
    attachments: [{ filename: "invite.ics", content: Buffer.from(ics, "utf8"), contentType: "text/calendar; method=REQUEST" }],
  });
}

/**
 * Sends one booking email (confirmation or reminder) from the salesperson's sender, Reply-To them,
 * keyed by `sourceRef` for Resend idempotency, and records the attempt in the email log.
 * Returns true when Resend accepted it; never throws.
 */
export async function sendBookingEmail(
  ctx: ActionCtx,
  resend: Resend,
  message: {
    to: string;
    toName?: string;
    subject: string;
    text: string;
    html: string;
    sender: { from: string; senderEmail: string; senderName: string };
    salesUserId: Id<"users">;
    sourceRef: string;
    target: { type: string; id: string; label?: string };
    attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
  },
): Promise<boolean> {
  const { sender, sourceRef } = message;
  const logBase = {
    kind: "calendar_meeting" as const,
    senderUserId: message.salesUserId,
    senderName: sender.senderName,
    senderEmail: sender.senderEmail,
    recipientEmail: message.to,
    recipientName: message.toName || undefined,
    subject: message.subject,
    targetType: message.target.type,
    targetId: message.target.id,
    targetLabel: message.target.label,
    sourceRef,
  };
  const attempt: { componentEmailId?: string; providerEmailId?: string } = {};
  const blocked = testMode && !message.to.endsWith("@resend.dev");
  try {
    if (blocked) {
      throw new Error("Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.");
    }
    const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.6"><div style="max-width:640px;margin:0 auto;padding:24px"><div style="background:#ffffff;padding:24px;border-radius:12px">${message.html}</div></div></body></html>`;
    const emailId = await resendComponent.sendEmailManually(
      ctx,
      { from: sender.from, to: message.to, subject: message.subject, replyTo: [sender.senderEmail] },
      async (componentEmailId) => {
        attempt.componentEmailId = String(componentEmailId);
        const { data, error } = await resend.emails.send(
          {
            from: sender.from,
            to: message.to,
            subject: message.subject,
            replyTo: sender.senderEmail,
            text: message.text,
            html,
            attachments: message.attachments,
          },
          { idempotencyKey: sourceRef },
        );
        if (error || !data?.id) throw toResendSendError(error);
        attempt.providerEmailId = data.id;
        return data.id;
      },
    );
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "sent",
      componentEmailId: String(emailId),
      providerEmailId: attempt.providerEmailId,
    });
    return true;
  } catch (error) {
    await logEmailAttempt(ctx, {
      ...logBase,
      ...emailFailureFields(error, blocked ? "test_mode" : undefined),
      componentEmailId: attempt.componentEmailId,
      providerEmailId: attempt.providerEmailId,
    });
    return false;
  }
}
