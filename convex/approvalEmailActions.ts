"use node";

import { Resend as ResendComponent } from "@convex-dev/resend";
import { v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { approvalSourceRef, buildApprovalEmail } from "./approvalEmails.lib";
import { approvalEventValidator } from "./approvalEmails";
import { toResendSendError } from "./emailLog.lib";
import { loadEmailBrand } from "./companyProfileActions";
import { notificationSettingsUrl } from "./emailLayout.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit when emailing several managers.
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Emails one approval event (scheduled by scheduleApprovalEmail in approvalEmails.ts) from the
 * colleague who acted. Every attempt is logged as kind "approval"; the approval itself has already
 * been saved, so nothing here can undo or fail it.
 */
export const send = internalAction({
  args: {
    event: approvalEventValidator,
    quoteIds: v.array(v.id("crm_quotes")),
    actorUserId: v.id("users"),
    eventKey: v.string(),
    note: v.optional(v.string()),
    recipientUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(internal.approvalEmails.getApprovalEmailPayload, {
      event: args.event,
      quoteIds: args.quoteIds,
      actorUserId: args.actorUserId,
      ...(args.recipientUserId ? { recipientUserId: args.recipientUserId } : {}),
    });
    if (!payload || !payload.quotes.length || !payload.recipients.length) return;

    const fallbackFrom = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const from = payload.sender?.from || fallbackFrom;
    const senderEmail = payload.sender?.senderEmail || fallbackFrom;
    const email = buildApprovalEmail(args.event, {
      actorName: payload.actorName,
      quotes: payload.quotes,
      note: args.note,
      appUrl: crmAppOrigin(),
      brand: (await loadEmailBrand(ctx)).brand,
      settingsUrl: notificationSettingsUrl(crmAppOrigin()),
    });
    const first = payload.quotes[0];
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;

    for (const [index, recipient] of payload.recipients.entries()) {
      const sourceRef = approvalSourceRef(args.event, args.eventKey, String(recipient.userId));
      const logBase = {
        kind: "approval" as const,
        senderUserId: args.actorUserId,
        senderName: payload.actorName,
        senderEmail: senderEmail || "(not configured)",
        recipientEmail: recipient.email || "(no email set up)",
        recipientName: recipient.name,
        subject: email.subject,
        targetType: "quote",
        targetId: first.id,
        targetLabel: payload.quotes.length === 1 ? `${first.number} · ${first.organization}` : `${payload.quotes.length} quotes`,
        sourceRef,
      };
      if (!recipient.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${recipient.name} has no email address set up in Emails > Settings, so only the in-app notification was shown.`,
        });
        continue;
      }
      if (!from || !resend) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_sender",
          errorMessage: !resend
            ? "Email delivery is not configured. Set RESEND_API_KEY on the Convex deployment."
            : `${payload.actorName} has no sender set up in Emails > Settings and RESEND_FROM_EMAIL is not set.`,
        });
        continue;
      }
      if (index > 0) await wait(SEND_INTERVAL_MS);

      let componentEmailId: string | undefined;
      let providerEmailId: string | undefined;
      let blockedByTestMode = false;
      try {
        if (testMode && !recipient.email.endsWith("@resend.dev")) {
          blockedByTestMode = true;
          throw new Error(
            "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
          );
        }
        const recipientEmail = recipient.email;
        const emailId = await resendComponent.sendEmailManually(
          ctx,
          { from, to: recipientEmail, subject: email.subject, ...(senderEmail ? { replyTo: [senderEmail] } : {}) },
          async (manualEmailId) => {
            componentEmailId = String(manualEmailId);
            const { data, error } = await resend.emails.send(
              {
                from,
                to: recipientEmail,
                subject: email.subject,
                ...(senderEmail ? { replyTo: senderEmail } : {}),
                text: email.text,
                html: email.html,
              },
              // One delivery per recipient and event, even if the job is retried.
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
      } catch (error) {
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error, blockedByTestMode ? "test_mode" : undefined),
          providerEmailId,
          componentEmailId,
        });
      }
    }
  },
});
