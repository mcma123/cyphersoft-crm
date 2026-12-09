"use node";

// "Demo rescheduled" notices, scheduled by demos.rescheduleDemo: the lead/customer, the salesperson
// and team members added to the demo, and outside guests (not the person who made the change).
// Sent from RESEND_FROM_EMAIL with the salesperson's sender address as Reply-To; an invite.ics with
// the demo's stable UID moves the entry in the recipient's calendar. Every attempt is logged as
// kind "calendar_meeting".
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
import {
  demoRescheduledEmail,
  demoRescheduledSourceRef,
  rescheduleRecipients,
} from "./demoReschedule.lib";
import { loadEmailBrand, loadSystemSenderName } from "./companyProfileActions";

function senderAddress(from: string) {
  return (from.match(/<([^>]+)>/)?.[1] ?? from).trim();
}

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const DEMO_MINUTES = 60;

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(
    new Date(iso),
  );
}

export const sendRescheduled = internalAction({
  args: {
    demoId: v.id("crm_demos"),
    previousScheduledAt: v.string(),
    changedByUserId: v.id("users"),
    changedByName: v.string(),
    online: v.boolean(),
    changeKey: v.string(),
    /** Extra team members to tell (e.g. a manual re-send for people dropped from the meeting). */
    alsoUserIds: v.optional(v.array(v.id("users"))),
    /** "meeting_link": the demo didn't move; send its meeting link (only when it has one). */
    purpose: v.optional(v.union(v.literal("rescheduled"), v.literal("meeting_link"))),
  },
  handler: async (ctx, args): Promise<{ sent: number; failed: number }> => {
    // Company Profile system sender name (logged sender and invite organizer).
    const systemSenderName = await loadSystemSenderName(ctx);
    const { brand } = await loadEmailBrand(ctx);
    const result = { sent: 0, failed: 0 };
    const context = await ctx.runQuery(internal.demos.getRescheduleNoticeContext, {
      demoId: args.demoId,
      changedByUserId: args.changedByUserId,
      alsoUserIds: args.alsoUserIds,
    });
    if (!context?.scheduledAt || !Number.isFinite(Date.parse(context.scheduledAt))) return result;
    // Cancelled or moved again since: the later change sends its own notice.
    if (context.status === "Cancelled") return result;
    if (args.purpose === "meeting_link" && !context.joinUrl) return result;

    const recipients = rescheduleRecipients({
      customer: context.customer,
      team: context.team.map((member) => ({ ...member, userId: String(member.userId) })),
      guests: context.guests,
      changedByUserId: String(args.changedByUserId),
    });
    if (!recipients.length) return result;

    const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;
    const origin = crmAppOrigin();
    const crmUrl = origin ? `${origin}/demos?demo=${encodeURIComponent(String(context.demoId))}` : null;
    const startAt = new Date(context.scheduledAt).toISOString();
    const endAt = new Date(Date.parse(context.scheduledAt) + DEMO_MINUTES * 60_000).toISOString();
    const title = `${context.organization || "Organization"} demo`;
    const when = formatWhen(startAt, context.timeZone);
    const previousWhen = Number.isFinite(Date.parse(args.previousScheduledAt))
      ? formatWhen(args.previousScheduledAt, context.timeZone)
      : null;
    const links = calendarLinks({
      title,
      startAt,
      endAt,
      details: `${context.productLabel} demo`,
      location: context.joinUrl,
    });

    for (const [index, recipient] of recipients.entries()) {
      const sourceRef = demoRescheduledSourceRef(
        String(context.demoId),
        recipient.userId ?? recipient.email ?? `${recipient.role}-${index}`,
        args.changeKey,
      );
      const calendarAttached = Boolean(from && recipient.email);
      const email = withCalendarLinks(
        demoRescheduledEmail({
          brand,
          purpose: args.purpose,
          recipientName: recipient.name,
          organization: context.organization,
          productLabel: context.productLabel,
          demoType: context.demoType,
          previousWhen,
          when,
          zone: context.timeZone.replace(/_/g, " "),
          changedByName: recipient.role === "team" ? args.changedByName : "",
          online: args.online,
          joinUrl: context.joinUrl,
          calendarAttached,
          // Only CRM users can open the CRM link.
          crmUrl: recipient.userId ? crmUrl : null,
          emailSignOff: context.emailSignOff,
        }),
        links,
      );
      const attachments =
        calendarAttached && recipient.email
          ? [
              {
                filename: "invite.ics",
                content: Buffer.from(
                  bookingInviteIcs({
                    // Same UID as the demo confirmation, so calendars move the existing entry.
                    uid: context.inviteUid,
                    startAt,
                    endAt,
                    title,
                    description: `${context.productLabel} demo (rescheduled).`,
                    joinUrl: context.joinUrl,
                    organizerName: systemSenderName,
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
        targetType: "demo",
        targetId: String(context.demoId),
        targetLabel: title,
        sourceRef,
      };
      if (!recipient.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${recipient.name} has no email address, so they were not told the demo moved.`,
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
