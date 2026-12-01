"use node";

import { renderEmailBody } from "./emailDocument.lib";

import { getAuthUserId } from "@convex-dev/auth/server";
import { Resend as ResendComponent } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { loadEmailSignature } from "./emailSignatureSend";
import { escapeHtml } from "./forecastShared";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";

const forecastResend = new ResendComponent(components.resend, {
  testMode,
  onEmailEvent: internal.forecastEmails.handleEmailEvent,
});

const selectionValidator = v.object({
  productId: v.id("crm_products"),
  templateId: v.id("crm_forecast_email_templates"),
});

type ImmediateRecipient = {
  dealId: Id<"crm_deals">;
  templateId: Id<"crm_forecast_email_templates">;
  productId: Id<"crm_products">;
  recipientEmail: string;
  subject: string;
  body: string;
  bodyDocument?: string;
};

type PreparedImmediateCampaign = {
  campaignId: Id<"crm_forecast_email_campaigns">;
  requestedCount: number;
  excludedCount: number;
  recipients: ImmediateRecipient[];
  alreadyPrepared: boolean;
  emailSender: { senderEmail: string; senderName: string; from: string };
};

type FinalizedImmediateCampaign = {
  status: "queued" | "partially_queued" | "sent" | "partially_sent" | "failed";
  sentCount: number;
  failedCount: number;
};

type SendCampaignResult = {
  campaignId: Id<"crm_forecast_email_campaigns">;
  requestedCount: number;
  sentCount: number;
  failedCount: number;
  excludedCount: number;
  alreadySent: boolean;
};

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim().slice(0, 1_000) || "Resend rejected the email.";
}

function isResendTestAddress(email: string) {
  return email.trim().toLowerCase().endsWith("@resend.dev");
}

function unsubscribeUrl(siteUrl: string, token: string) {
  const url = new URL("/forecast-unsubscribe", siteUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

function appendOptOutFooter(body: string, url: string) {
  return `${body.trim()}\n\n---\nDon't want to receive these emails? Unsubscribe or manage your preference: ${url}`;
}

function campaignHtml(body: string, url: string, signatureHtml = "", bodyDocument?: string) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.6"><div style="max-width:640px;margin:0 auto;padding:24px"><div style="background:#ffffff;padding:24px;border-radius:12px">${renderEmailBody(body, bodyDocument)}${signatureHtml}<hr style="border:0;border-top:1px solid #e5e7eb;margin:28px 0 16px"><p style="margin:0;color:#6b7280;font-size:12px">Don't want to receive these emails? <a href="${escapeHtml(url)}" style="color:#4b5563;text-decoration:underline">Unsubscribe or manage your preference</a>.</p></div></div></body></html>`;
}

export const sendCampaign = action({
  args: {
    requestKey: v.string(),
    dealIds: v.array(v.id("crm_deals")),
    templateSelections: v.array(selectionValidator),
  },
  handler: async (ctx, args): Promise<SendCampaignResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) {
      throw new ConvexError("Not authenticated.");
    }
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new ConvexError(
        "Resend is not configured. Set RESEND_API_KEY on the Convex deployment.",
      );
    }
    const siteUrl = process.env.FORECAST_UNSUBSCRIBE_BASE_URL?.trim();
    if (!siteUrl) {
      throw new ConvexError(
        "The HTTPS Forecast unsubscribe URL is not configured. Set FORECAST_UNSUBSCRIBE_BASE_URL.",
      );
    }
    if (!siteUrl.toLowerCase().startsWith("https://")) {
      throw new ConvexError("FORECAST_UNSUBSCRIBE_BASE_URL must use HTTPS.");
    }

    const prepared: PreparedImmediateCampaign = await ctx.runMutation(
      internal.forecastEmails.prepareImmediateCampaign,
      { ...args, actorUserId },
    );
    const from = prepared.emailSender.from;
    const replyTo = prepared.emailSender.senderEmail;
    const resend = new Resend(apiKey);
    // The campaign is sent from the acting salesperson's sender, so their signature is used.
    const signature = await loadEmailSignature(ctx, actorUserId);
    const failures: string[] = [];

    for (const recipient of prepared.recipients) {
      let componentEmailId: string | undefined;
      let activityId: string | undefined;
      let resendEmailId: string | undefined;
      let blockedByTestMode = false;
      // Every attempt is recorded in crm_email_log; logging never changes the send outcome.
      const logBase = {
        kind: "forecast_campaign" as const,
        senderUserId: actorUserId,
        senderName: prepared.emailSender.senderName,
        senderEmail: prepared.emailSender.senderEmail,
        recipientEmail: recipient.recipientEmail,
        subject: recipient.subject,
        targetType: "deal",
        targetId: String(recipient.dealId),
      };
      try {
        if (testMode && !isResendTestAddress(recipient.recipientEmail)) {
          blockedByTestMode = true;
          throw new Error(
            "Resend test mode only permits @resend.dev test recipients. Disable RESEND_TEST_MODE for real delivery.",
          );
        }
        const unsubscribeToken = crypto.randomUUID();
        const optOutUrl = unsubscribeUrl(siteUrl, unsubscribeToken);
        const textBody = appendOptOutFooter(recipient.body, optOutUrl);
        const headers = [
          { name: "X-Cyphersoft-CRM-Campaign", value: String(prepared.campaignId) },
          { name: "X-Cyphersoft-CRM-Opportunity", value: String(recipient.dealId) },
          { name: "List-Unsubscribe", value: `<${optOutUrl}>` },
          { name: "List-Unsubscribe-Post", value: "List-Unsubscribe=One-Click" },
        ];
        const emailId = await forecastResend.sendEmailManually(
          ctx,
          {
            from,
            to: recipient.recipientEmail,
            subject: recipient.subject,
            replyTo: [replyTo],
            headers,
          },
          async (emailId) => {
            componentEmailId = String(emailId);
            activityId = await ctx.runMutation(internal.forecastEmails.recordImmediateEmailAttempt, {
              campaignId: prepared.campaignId,
              recipient: {
                dealId: recipient.dealId,
                templateId: recipient.templateId,
                productId: recipient.productId,
                recipientEmail: recipient.recipientEmail,
                subject: recipient.subject,
                body: textBody,
                bodyDocument: recipient.bodyDocument,
              },
              providerEmailId: componentEmailId,
              replyToEmail: replyTo,
              senderEmail: prepared.emailSender.senderEmail,
              unsubscribeToken,
            });
            const { data, error } = await resend.emails.send(
              {
                from,
                to: recipient.recipientEmail,
                subject: recipient.subject,
                replyTo,
                text: textBody,
                html: campaignHtml(recipient.body, optOutUrl, signature.html, recipient.bodyDocument),
                ...(signature.attachments.length ? { attachments: signature.attachments } : {}),
                headers: Object.fromEntries(headers.map((header) => [header.name, header.value])),
              },
              { idempotencyKey: componentEmailId },
            );
            if (error || !data?.id) {
              throw toResendSendError(error);
            }
            resendEmailId = data.id;
            return data.id;
          },
        );
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "sent",
          sourceRef: activityId
            ? `forecast_activity:${activityId}`
            : `forecast_email:${String(emailId)}`,
          componentEmailId: String(emailId),
          providerEmailId: resendEmailId,
        });
        await ctx.runMutation(internal.forecastEmails.markImmediateEmailSent, {
          providerEmailId: String(emailId),
        });
      } catch (error) {
        const message = errorMessage(error);
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error, blockedByTestMode ? "test_mode" : undefined),
          // Blocks before the activity row exists still need a deterministic row per campaign recipient.
          sourceRef: activityId
            ? `forecast_activity:${activityId}`
            : `forecast_blocked:${String(prepared.campaignId)}:${recipient.recipientEmail.trim().toLowerCase()}`,
          componentEmailId,
          providerEmailId: resendEmailId,
        });
        failures.push(`${recipient.recipientEmail}: ${message}`);
        if (componentEmailId) {
          await ctx.runMutation(internal.forecastEmails.markImmediateEmailFailed, {
            providerEmailId: componentEmailId,
            errorMessage: message,
          });
        }
      }
    }

    const result: FinalizedImmediateCampaign = await ctx.runMutation(
      internal.forecastEmails.finalizeImmediateCampaign,
      { campaignId: prepared.campaignId },
    );
    if (result.sentCount === 0) {
      throw new ConvexError(failures[0] || "No Forecast emails were sent.");
    }
    return {
      campaignId: prepared.campaignId,
      requestedCount: prepared.requestedCount,
      sentCount: result.sentCount,
      failedCount: result.failedCount,
      excludedCount: prepared.excludedCount,
      alreadySent: prepared.alreadyPrepared && prepared.recipients.length === 0,
    };
  },
});
