"use node";

import { Resend as ResendComponent } from "@convex-dev/resend";
import { v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import type { FunctionReturnType } from "convex/server";
import { internalAction, type ActionCtx } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { bucketAlertSourceRef, buildBucketAlertEmail, buildDailyDigestEmail } from "./bucketAlerts.lib";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { loadEmailBrand, loadSystemSenderName } from "./companyProfileActions";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit when emailing the whole team.
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type AlertPayload = NonNullable<FunctionReturnType<typeof internal.bucketAlerts.getAlertPayload>>;

/**
 * Sends one alert email to every recipient: from LEAD_ALERT_FROM_EMAIL (fallback RESEND_FROM_EMAIL),
 * each attempt logged as kind "bucket_alert" with sourceRef bucket_alert:<alertKey>:<user> (also the
 * Resend idempotency key, so a retried run never emails anyone twice).
 */
async function deliverToTeam(
  ctx: ActionCtx,
  input: {
    payload: AlertPayload;
    email: { subject: string; text: string; html: string };
    alertKey: string;
    targetId?: string;
    targetLabel: string;
  },
) {
  const { payload, email } = input;
  const systemSenderName = await loadSystemSenderName(ctx);
  // A sender on our own domain keeps the alert out of spam; other emails keep RESEND_FROM_EMAIL.
  const from = process.env.LEAD_ALERT_FROM_EMAIL?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || "";
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const resend = apiKey ? new Resend(apiKey) : null;

  for (const [index, recipient] of payload.recipients.entries()) {
    const sourceRef = bucketAlertSourceRef(input.alertKey, String(recipient.userId));
    const logBase = {
      kind: "bucket_alert" as const,
      senderName: systemSenderName,
      senderEmail: from || "(not configured)",
      recipientEmail: recipient.email || "(no email set up)",
      recipientName: recipient.name,
      subject: email.subject,
      targetType: "lead",
      targetId: input.targetId,
      targetLabel: input.targetLabel,
      sourceRef,
    };
    if (!recipient.email) {
      await logEmailAttempt(ctx, {
        ...logBase,
        status: "failed",
        errorCategory: "missing_recipient",
        errorMessage: `${recipient.name} has no email address set up in Emails > Settings.`,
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
          : "LEAD_ALERT_FROM_EMAIL / RESEND_FROM_EMAIL is not set on the Convex deployment.",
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
        { from, to: recipientEmail, subject: email.subject },
        async (manualEmailId) => {
          componentEmailId = String(manualEmailId);
          const { data, error } = await resend.emails.send(
            { from, to: recipientEmail, subject: email.subject, text: email.text, html: email.html },
            // One delivery per recipient and alert, even if the job is retried.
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
}

/**
 * Emails every active salesperson that new Meta or Google Ads leads are waiting in the bucket (scheduled by
 * bucketAlerts.noteNewBucketLeads). Sent from LEAD_ALERT_FROM_EMAIL (fallback RESEND_FROM_EMAIL); every attempt is logged as kind
 * "bucket_alert". The leads are already saved, so nothing here can undo them.
 */
export const send = internalAction({
  args: {
    leads: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        organization: v.string(),
        campaign: v.string(),
        returningOwner: v.optional(v.string()),
      }),
    ),
    sourceLabel: v.string(),
    alertKey: v.string(),
  },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(internal.bucketAlerts.getAlertPayload, {});
    if (!payload || !payload.recipients.length) return;
    const email = buildBucketAlertEmail({
      leads: args.leads,
      sourceLabel: args.sourceLabel,
      bucketTotal: payload.bucketTotal,
      bucketName: payload.bucketName,
      appUrl: crmAppOrigin(),
      brand: (await loadEmailBrand(ctx)).brand,
    });
    await deliverToTeam(ctx, {
      payload,
      email,
      alertKey: args.alertKey,
      targetId: args.leads.length === 1 ? args.leads[0].id : undefined,
      targetLabel:
        args.leads.length === 1
          ? `New ${args.sourceLabel} lead in the bucket`
          : `${args.leads.length} new ${args.sourceLabel} leads in the bucket`,
    });
  },
});

/**
 * One-off catch-up: emails the sales team every lead with this Lead Source still waiting in the
 * bucket. Internal, so it only runs from the CLI, e.g.
 * `npx convex run bucketAlertActions:sendBucketCatchUp '{"leadSource":"Meta","sourceLabel":"Meta lead form"}'`.
 */
export const sendBucketCatchUp = internalAction({
  args: { leadSource: v.string(), sourceLabel: v.string() },
  handler: async (ctx, args): Promise<{ leads: number }> => {
    const leads = await ctx.runQuery(internal.bucketAlerts.listBucketLeadsBySource, { leadSource: args.leadSource });
    if (!leads.length) return { leads: 0 };
    await ctx.runAction(internal.bucketAlertActions.send, {
      leads,
      sourceLabel: args.sourceLabel,
      alertKey: `catchup:${new Date().toISOString()}`,
    });
    return { leads: leads.length };
  },
});

/**
 * The 08:00 daily summary (crons.ts): one email per salesperson listing every lead-form Lead queued
 * since the last summary (bucketAlerts.noteNewBucketLeads). Nothing is sent when the queue is empty;
 * the rows are cleared only after the send loop, so a failed run keeps them for the next one.
 */
export const sendDailyDigest = internalAction({
  args: {},
  handler: async (ctx): Promise<{ leads: number; sent: boolean }> => {
    const queued = await ctx.runQuery(internal.bucketAlerts.listQueue, {});
    if (!queued.length) return { leads: 0, sent: false };
    const payload = await ctx.runQuery(internal.bucketAlerts.getAlertPayload, {});
    if (!payload || !payload.recipients.length) return { leads: queued.length, sent: false };
    const email = buildDailyDigestEmail({
      leads: queued.map(({ queueId: _queueId, ...lead }) => lead),
      bucketTotal: payload.bucketTotal,
      bucketName: payload.bucketName,
      appUrl: crmAppOrigin(),
      brand: (await loadEmailBrand(ctx)).brand,
    });
    if (!email) return { leads: 0, sent: false };
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
    await deliverToTeam(ctx, {
      payload,
      email,
      alertKey: `daily:${day}`,
      targetLabel: `Daily new leads summary (${queued.length})`,
    });
    await ctx.runMutation(internal.bucketAlerts.clearQueue, { queueIds: queued.map((lead) => lead.queueId) });
    return { leads: queued.length, sent: true };
  },
});
