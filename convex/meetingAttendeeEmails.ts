"use node";

// "You've been added to <meeting>" notices for CRM team members added to a meeting or demo
// (Options > Add people, or a guest added in Google Calendar). Scheduled by calendar.saveAttendees.
// Sent from RESEND_FROM_EMAIL to the person's Emails > Settings address (else their login email);
// every attempt is logged as kind "calendar_meeting".
import { Resend as ResendComponent } from "@convex-dev/resend";
import { v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { calendarLinks, withCalendarLinks } from "./addToCalendar.lib";
import { bookingInviteIcs } from "./bookingSlots.lib";
import { addedToMeetingEmail, addedToMeetingSourceRef } from "./meetingAttendees.lib";
import { loadEmailBrand, loadSystemSenderName } from "./companyProfileActions";

/** "Name <email>" or "email" -> the address. */
function senderAddress(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim();
}

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(
    new Date(iso),
  );
}

export const sendAdded = internalAction({
  args: {
    meetingId: v.string(),
    userIds: v.array(v.id("users")),
    /** Outside guests to notify (only when no Google / Zoom invitation reaches them). */
    emails: v.optional(v.array(v.string())),
    addedByName: v.string(),
    googleInvite: v.boolean(),
    changeKey: v.string(),
  },
  handler: async (ctx, args): Promise<{ sent: number; failed: number }> => {
    // Company Profile system sender name (logged sender and invite organizer).
    const systemSenderName = await loadSystemSenderName(ctx);
    const { brand } = await loadEmailBrand(ctx);
    const context = await ctx.runQuery(internal.calendar.getAttendeeNoticeContext, {
      meetingId: args.meetingId,
      userIds: args.userIds,
      emails: args.emails ?? [],
    });
    const result = { sent: 0, failed: 0 };
    if (!context.startAt) return result;
    const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;
    const origin = crmAppOrigin();
    const crmUrl = origin
      ? context.eventId
        ? `${origin}/calendar?event=${encodeURIComponent(context.eventId)}`
        : `${origin}/demos?demo=${encodeURIComponent(String(context.demoId))}`
      : null;

    // One-click "Add to my calendar" (Google Calendar / Outlook) in every notice.
    const links = calendarLinks({
      title: context.title,
      startAt: context.startAt,
      endAt: context.endAt,
      details: `${args.addedByName || "A colleague"} added you to this meeting.`,
      location: context.joinUrl,
    });

    for (const [index, recipient] of context.recipients.entries()) {
      const sourceRef = addedToMeetingSourceRef(
        args.meetingId,
        String(recipient.userId ?? recipient.email),
        args.changeKey,
      );
      // STANDARD: always attach an invite.ics, even alongside a Google invitation: Google's
      // invitation is not addable in desktop Outlook or other non-Google calendars. The UID is the
      // meeting's shared one (Google's own for Google Meet), so it updates the same calendar entry.
      const attachInvite = Boolean(context.endAt && from && recipient.email);
      const email = withCalendarLinks(
        addedToMeetingEmail({
          brand,
          recipientName: recipient.name,
          addedByName: args.addedByName,
          title: context.title,
          when: formatWhen(context.startAt, context.timeZone),
          zone: context.timeZone.replace(/_/g, " "),
          joinUrl: context.joinUrl,
          // Outside guests have no CRM login.
          crmUrl: recipient.userId ? crmUrl : null,
          googleInvite: args.googleInvite,
          calendarAttached: !args.googleInvite && attachInvite,
        }),
        links,
        // With a Google invitation the body doesn't mention the attachment, so say it here.
        { inviteAttached: Boolean(args.googleInvite) && attachInvite },
      );
      const attachments =
        attachInvite && context.endAt && recipient.email
          ? [
              {
                filename: "invite.ics",
                content: Buffer.from(
                  bookingInviteIcs({
                    uid: context.inviteUid,
                    startAt: context.startAt,
                    endAt: context.endAt,
                    title: context.title,
                    description: `${args.addedByName || "A colleague"} added you to this meeting.`,
                    joinUrl: context.joinUrl,
                    organizerName: args.addedByName || systemSenderName,
                    organizerEmail: senderAddress(from),
                    attendeeName: recipient.name,
                    attendeeEmail: recipient.email,
                  }),
                  "utf8",
                ),
                contentType: "text/calendar; method=REQUEST",
              },
            ]
          : undefined;
      const logBase = {
        kind: "calendar_meeting" as const,
        senderName: systemSenderName,
        senderEmail: from || "(not configured)",
        recipientEmail: recipient.email || "(no email set up)",
        recipientName: recipient.name || recipient.email || "",
        subject: email.subject,
        targetType: context.eventId ? "calendar_event" : "demo",
        targetId: context.eventId ? String(context.eventId) : String(context.demoId),
        targetLabel: context.title,
        sourceRef,
      };
      if (!recipient.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${recipient.name} has no email address, so they were not notified.`,
        });
        result.failed += 1;
        continue;
      }
      if (!from || !resend) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_sender",
          errorMessage: !resend
            ? "Email delivery is not configured. Set RESEND_API_KEY on the Convex deployment."
            : "RESEND_FROM_EMAIL is not set on the Convex deployment.",
        });
        result.failed += 1;
        continue;
      }
      if (index > 0) await wait(SEND_INTERVAL_MS);
      let componentEmailId: string | undefined;
      let providerEmailId: string | undefined;
      let blockedByTestMode = false;
      try {
        const recipientEmail = recipient.email;
        if (testMode && !recipientEmail.endsWith("@resend.dev")) {
          blockedByTestMode = true;
          throw new Error(
            "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
          );
        }
        const emailId = await resendComponent.sendEmailManually(
          ctx,
          { from, to: recipientEmail, subject: email.subject },
          async (manualEmailId) => {
            componentEmailId = String(manualEmailId);
            const { data, error } = await resend.emails.send(
              {
                from,
                to: recipientEmail,
                subject: email.subject,
                text: email.text,
                html: email.html,
                ...(attachments ? { attachments } : {}),
              },
              { idempotencyKey: sourceRef.slice(0, 256) },
            );
            if (error || !data?.id) throw toResendSendError(error);
            providerEmailId = data.id;
            return data.id;
          },
        );
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "sent",
          providerEmailId,
          componentEmailId: componentEmailId ?? String(emailId),
        });
        result.sent += 1;
      } catch (error) {
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error, blockedByTestMode ? "test_mode" : undefined),
          providerEmailId,
          componentEmailId,
        });
        result.failed += 1;
      }
    }
    return result;
  },
});
