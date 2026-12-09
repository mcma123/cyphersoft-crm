"use node";

// Emails every active user (except the person who did it) when time is blocked, or unblocked, for
// the whole team on the Calendar (calendar.createBlockedTime / removeBlockedTime). Sent from
// RESEND_FROM_EMAIL to each person's Emails > Settings address (else login email), with Add to
// calendar links and an invite.ics; every attempt is logged as kind "calendar_meeting".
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
import { teamBlockEmail, teamBlockSourceRef } from "./teamBlock.lib";
import { loadEmailBrand, loadSystemSenderName } from "./companyProfileActions";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function senderAddress(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim();
}

export const sendTeamBlock = internalAction({
  args: {
    eventId: v.id("crm_calendar_events"),
    kind: v.union(v.literal("blocked"), v.literal("removed")),
    actorUserId: v.id("users"),
  },
  handler: async (ctx, args): Promise<{ sent: number; failed: number }> => {
    // Company Profile system sender name (logged sender and invite organizer).
    const systemSenderName = await loadSystemSenderName(ctx);
    const { brand } = await loadEmailBrand(ctx);
    const result = { sent: 0, failed: 0 };
    const context = await ctx.runQuery(internal.calendar.getTeamBlockNoticeContext, {
      eventId: args.eventId,
      actorUserId: args.actorUserId,
    });
    if (!context) return result;
    const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;
    const origin = crmAppOrigin();
    const crmUrl = origin ? `${origin}/calendar?event=${encodeURIComponent(String(args.eventId))}` : null;
    const links =
      args.kind === "blocked"
        ? calendarLinks({
            title: context.title,
            startAt: context.startAt,
            endAt: context.endAt,
            details: `Blocked for the whole team by ${context.blockedByName}.`,
            location: context.joinUrl,
          })
        : null;

    for (const [index, recipient] of context.recipients.entries()) {
      const sourceRef = teamBlockSourceRef(String(args.eventId), args.kind, String(recipient.userId));
      const calendarAttached = args.kind === "blocked" && Boolean(from && recipient.email);
      const built = teamBlockEmail({
          brand,
        kind: args.kind,
        recipientName: recipient.name,
        blockedByName: context.blockedByName,
        title: context.title,
        when: context.when,
        zone: context.timeZone.replace(/_/g, " "),
        joinUrl: context.joinUrl,
        crmUrl,
        calendarAttached,
      });
      const email = links ? withCalendarLinks(built, links) : built;
      const attachments =
        calendarAttached && recipient.email
          ? [
              {
                filename: "invite.ics",
                content: Buffer.from(
                  bookingInviteIcs({
                    uid: context.inviteUid,
                    startAt: context.startAt,
                    endAt: context.endAt,
                    title: context.title,
                    description: `Blocked for the whole team by ${context.blockedByName}.`,
                    joinUrl: context.joinUrl,
                    organizerName: context.blockedByName || systemSenderName,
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
        recipientName: recipient.name,
        subject: email.subject,
        targetType: "calendar_event",
        targetId: String(args.eventId),
        targetLabel: context.title,
        sourceRef,
      };
      if (!recipient.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${recipient.name} has no email address, so they were not told about the team block.`,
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
                ...(context.replyTo ? { replyTo: context.replyTo } : {}),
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
