"use node";

import { Resend as ResendComponent } from "@convex-dev/resend";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { meetingReminderSourceRef, salespersonReminderEmail } from "./meetingReminderEmails.lib";
import { calendarLinks, withCalendarLinks } from "./addToCalendar.lib";
import { meetingInviteAttachment, meetingInviteUid } from "./bookingSlots.lib";
import { loadCompanyProfileForAction } from "./companyProfileActions";
import { notificationSettingsUrl } from "./emailLayout.lib";
import { brandFromProfile } from "./notificationEmails.lib";

function senderAddress(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim();
}

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit.
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date(iso));
}

/**
 * Emails each salesperson 24 hours and 30 minutes before their meetings and demos (run every
 * 5 minutes by crons.ts). Sent from RESEND_FROM_EMAIL to their Emails > Settings address; every
 * attempt is logged as kind "meeting_reminder" and marked sent either way, so a failure is not
 * retried every 5 minutes (it stays in the email log).
 */
export const sendDue = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; failed: number }> => {
    // Company Profile system sender name (logged sender and invite organizer).
    const profile = await loadCompanyProfileForAction(ctx);
    const systemSenderName = profile.systemSenderName;
    const due = await ctx.runQuery(internal.meetingReminderEmails.listDue, { now: Date.now() });
    const result = { sent: 0, failed: 0 };
    if (!due.length) return result;
    const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;
    const origin = crmAppOrigin();
    const calendarUrl = origin ? `${origin}/calendar` : null;
    const brand = brandFromProfile(profile);
    const settingsUrl = notificationSettingsUrl(origin);
    const optedOut = new Set(
      await ctx.runQuery(internal.notificationEmails.isEnabledFor, {
        userIds: due.map((item) => item.userId),
        preference: "meetingReminders",
      }),
    );

    for (const [index, item] of due.entries()) {
      if (optedOut.has(item.userId)) {
        // Switched off in Settings > Notifications; the in-app pop-up still shows.
        await ctx.runMutation(internal.meetingReminderEmails.markSent, {
          userId: item.userId,
          meetingId: item.meeting.id,
          stage: item.stage,
          startAt: item.meeting.startAt,
        });
        continue;
      }
      const startMs = Date.parse(item.meeting.startAt);
      const sourceRef = meetingReminderSourceRef(String(item.userId), item.meeting.id, item.stage, startMs);
      // STANDARD: every reminder attaches the meeting's invite.ics (with or without a join link), so
      // desktop Outlook and other non-Google calendars can add it; the shared UID avoids duplicates.
      const inviteUid =
        item.meeting.inviteUid ??
        (item.meeting.id.startsWith("demo:") ? meetingInviteUid({ demoId: item.meeting.id.slice(5) }, profile.emailSenderDomain) : null);
      const withInvite = Boolean(inviteUid && item.email && from);
      const email = withCalendarLinks(
        salespersonReminderEmail({
          stage: item.stage,
          recipientName: item.name,
          title: item.meeting.title,
          when: formatWhen(item.meeting.startAt, item.timeZone),
          zone: item.timeZone.replace(/_/g, " "),
          joinUrl: item.meeting.joinUrl,
          calendarUrl,
          brand,
          settingsUrl,
        }),
        calendarLinks({
          title: item.meeting.title,
          startAt: item.meeting.startAt,
          endAt: item.meeting.endAt,
          location: item.meeting.joinUrl,
        }),
        { inviteAttached: withInvite },
      );
      const invite =
        withInvite && item.email && inviteUid
          ? meetingInviteAttachment({
              uid: inviteUid,
              startAt: item.meeting.startAt,
              endAt: item.meeting.endAt,
              title: item.meeting.title,
              joinUrl: item.meeting.joinUrl,
              organizerName: systemSenderName,
              organizerEmail: senderAddress(from),
              attendeeName: item.name,
              attendeeEmail: item.email,
            })
          : null;
      const attachments = invite ? [{ ...invite, content: Buffer.from(invite.content, "utf8") }] : undefined;
      const demoId = item.meeting.id.startsWith("demo:") ? item.meeting.id.slice(5) : null;
      const logBase = {
        kind: "meeting_reminder" as const,
        senderName: systemSenderName,
        senderEmail: from || "(not configured)",
        recipientEmail: item.email || "(no email set up)",
        recipientName: item.name,
        subject: email.subject,
        targetType: demoId ? "demo" : "calendar_event",
        targetId: demoId ?? item.meeting.id,
        targetLabel: item.meeting.title,
        sourceRef,
      };
      let accepted = false;
      if (!item.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${item.name} has no email address set up in Emails > Settings, so only the in-app pop-up was shown.`,
        });
      } else if (!from || !resend) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_sender",
          errorMessage: !resend
            ? "Email delivery is not configured. Set RESEND_API_KEY on the Convex deployment."
            : "RESEND_FROM_EMAIL is not set on the Convex deployment.",
        });
      } else {
        if (index > 0) await wait(SEND_INTERVAL_MS);
        let componentEmailId: string | undefined;
        let providerEmailId: string | undefined;
        let blockedByTestMode = false;
        try {
          if (testMode && !item.email.endsWith("@resend.dev")) {
            blockedByTestMode = true;
            throw new Error(
              "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
            );
          }
          const recipientEmail = item.email;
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
                // One delivery per user, meeting, stage, and start time, even if the job is retried.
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
          accepted = true;
        } catch (error) {
          await logEmailAttempt(ctx, {
            ...logBase,
            ...emailFailureFields(error, blockedByTestMode ? "test_mode" : undefined),
            providerEmailId,
            componentEmailId,
          });
        }
      }
      try {
        await ctx.runMutation(internal.meetingReminderEmails.markSent, {
          userId: item.userId,
          meetingId: item.meeting.id,
          stage: item.stage,
          startAt: item.meeting.startAt,
        });
      } catch (error) {
        console.error(`Could not mark meeting reminder ${sourceRef} as sent.`, error);
      }
      if (accepted) result.sent += 1;
      else result.failed += 1;
    }
    console.log(`Salesperson meeting reminders: ${JSON.stringify(result)}`);
    return result;
  },
});
