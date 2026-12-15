"use node";

// Sends the automated notification emails (notificationEmails.ts schedules them) from RESEND_FROM_EMAIL
// on the branded layout (emailLayout.lib.ts). Every attempt is written to the email log; a
// notification already logged as sent (same sourceRef) is never sent again.
import { Resend as ResendComponent } from "@convex-dev/resend";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { loadEmailBrand } from "./companyProfileActions";
import {
  notificationSettingsUrl,
  renderNotificationEmail,
  type EmailBrand,
  type NotificationEmailContent,
} from "./emailLayout.lib";
import { classifyEmailError, toResendSendError, type EmailLogKind } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import {
  dayLabel,
  ownerDigestEmail,
  previousWeekLabel,
  taskDigestEmail,
  testNotificationEmail,
  weeklyPipelineEmail,
  welcomeEmail,
} from "./notificationEmails.lib";
import {
  notificationContentValidator,
  notificationKindValidator,
  preferenceValidator,
} from "./notificationValidators";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit in the batch jobs.
const SEND_INTERVAL_MS = 550;
const MAX_RATE_LIMIT_RETRIES = 3;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Delivery = {
  kind: EmailLogKind;
  to: string | null;
  toName: string;
  rendered: { subject: string; html: string; text: string };
  sourceRef: string;
  senderName: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
};

/** Sends one rendered email and logs it. Returns "sent", "failed" or "rate_limited". */
export async function deliverSystemEmail(
  ctx: ActionCtx,
  delivery: Delivery,
): Promise<"sent" | "failed" | "rate_limited"> {
  const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const logBase = {
    kind: delivery.kind,
    senderName: delivery.senderName,
    senderEmail: from || "(not configured)",
    recipientEmail: delivery.to || "(no email set up)",
    recipientName: delivery.toName,
    subject: delivery.rendered.subject,
    targetType: delivery.targetType,
    targetId: delivery.targetId,
    targetLabel: delivery.targetLabel,
    sourceRef: delivery.sourceRef,
  };
  if (!delivery.to) {
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "failed",
      errorCategory: "missing_recipient",
      errorMessage: `${delivery.toName} has no email address set up in Emails > Settings.`,
    });
    return "failed";
  }
  if (!from || !apiKey) {
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "failed",
      errorCategory: "missing_sender",
      errorMessage: !apiKey
        ? "Set RESEND_API_KEY on the Convex deployment."
        : "RESEND_FROM_EMAIL is not set on the Convex deployment.",
    });
    return "failed";
  }
  if (testMode && !delivery.to.endsWith("@resend.dev")) {
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "failed",
      errorCategory: "test_mode",
      errorMessage:
        "Resend test mode only permits @resend.dev recipients. Set RESEND_TEST_MODE=false for real delivery.",
    });
    return "failed";
  }
  const resend = new Resend(apiKey);
  const to = delivery.to;
  let componentEmailId: string | undefined;
  let providerEmailId: string | undefined;
  try {
    const emailId = await resendComponent.sendEmailManually(
      ctx,
      { from, to, subject: delivery.rendered.subject },
      async (manualId) => {
        componentEmailId = String(manualId);
        const { data, error } = await resend.emails.send(
          {
            from,
            to,
            subject: delivery.rendered.subject,
            html: delivery.rendered.html,
            text: delivery.rendered.text,
          },
          { idempotencyKey: delivery.sourceRef.slice(0, 256) },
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
    return "sent";
  } catch (error) {
    const failure = emailFailureFields(error);
    const category =
      failure.errorCategory ??
      classifyEmailError({
        code: failure.errorCode,
        status: failure.errorStatus,
        message: failure.errorMessage,
      });
    await logEmailAttempt(ctx, { ...logBase, ...failure, providerEmailId, componentEmailId });
    return category === "rate_limit" ? "rate_limited" : "failed";
  }
}

function render(content: NotificationEmailContent, brand: EmailBrand) {
  return renderNotificationEmail(content, brand, {
    settingsUrl: notificationSettingsUrl(crmAppOrigin()),
  });
}

/** One notification to one user (scheduled by notificationEmails.scheduleNotification). */
export const send = internalAction({
  args: {
    kind: notificationKindValidator,
    userId: v.id("users"),
    preference: v.optional(preferenceValidator),
    content: notificationContentValidator,
    sourceRef: v.string(),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    targetLabel: v.optional(v.string()),
    attempt: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<null> => {
    const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, {
      userId: args.userId,
    });
    if (!recipient) return null;
    if (args.preference && !recipient.prefs[args.preference]) return null;
    if (await ctx.runQuery(internal.notificationEmails.wasSent, { sourceRef: args.sourceRef }))
      return null;
    const { brand, senderName } = await loadEmailBrand(ctx);
    const result = await deliverSystemEmail(ctx, {
      kind: args.kind,
      to: recipient.email,
      toName: recipient.fullName,
      rendered: render(args.content, brand),
      sourceRef: args.sourceRef,
      senderName,
      targetType: args.targetType,
      targetId: args.targetId,
      targetLabel: args.targetLabel,
    });
    const attempt = args.attempt ?? 0;
    if (result === "rate_limited" && attempt < MAX_RATE_LIMIT_RETRIES) {
      await ctx.scheduler.runAfter(2000 * (attempt + 1), internal.notificationEmailActions.send, {
        ...args,
        attempt: attempt + 1,
      });
    }
    return null;
  },
});

/** Weekday mornings (crons.ts): each user's overdue tasks and tasks due today. */
export const sendTaskDigests = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; skipped: number; failed: number }> => {
    const groups = await ctx.runQuery(internal.notificationEmails.taskDigestData, {
      now: Date.now(),
    });
    const result = { sent: 0, skipped: 0, failed: 0 };
    if (!groups.length) return result;
    const { brand, senderName } = await loadEmailBrand(ctx);
    const origin = crmAppOrigin();
    for (const group of groups) {
      const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, {
        userId: group.userId,
      });
      if (!recipient || !recipient.prefs.taskDigest) {
        result.skipped += 1;
        continue;
      }
      const sourceRef = `task-digest:${group.userId}:${group.today}`;
      if (await ctx.runQuery(internal.notificationEmails.wasSent, { sourceRef })) {
        result.skipped += 1;
        continue;
      }
      const todayLabel = dayLabel(group.today);
      const content = taskDigestEmail({
        recipientName: recipient.fullName,
        todayLabel,
        overdue: group.overdue,
        dueToday: group.dueToday,
        origin,
      });
      const outcome = await deliverSystemEmail(ctx, {
        kind: "task_digest",
        to: recipient.email,
        toName: recipient.fullName,
        rendered: render(content, brand),
        sourceRef,
        senderName,
        targetType: "user",
        targetId: group.userId,
        targetLabel: recipient.fullName,
      });
      if (outcome === "sent") result.sent += 1;
      else result.failed += 1;
      await wait(SEND_INTERVAL_MS);
    }
    console.log(`Task digests: ${JSON.stringify(result)}`);
    return result;
  },
});

/** Monday mornings (crons.ts): last week's numbers; managers and admins also get their team. */
export const sendWeeklyPipeline = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; skipped: number; failed: number }> => {
    const now = Date.now();
    const rows = await ctx.runQuery(internal.notificationEmails.weeklyPipelineData, { now });
    const result = { sent: 0, skipped: 0, failed: 0 };
    if (!rows.length) return result;
    const { brand, senderName } = await loadEmailBrand(ctx);
    const origin = crmAppOrigin();
    const weekLabel = previousWeekLabel(new Date(now));
    const weekKey = new Date(now).toISOString().slice(0, 10);
    const team = rows
      .filter((row) => !row.isManager || row.stats.ownedLeads > 0 || row.stats.openDeals > 0)
      .map((row) => ({ name: row.fullName, stats: row.stats }))
      .sort(
        (a, b) =>
          b.stats.dealsWonValue - a.stats.dealsWonValue || b.stats.newLeads - a.stats.newLeads,
      );
    for (const row of rows) {
      const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, {
        userId: row.userId as Id<"users">,
      });
      if (!recipient || !recipient.prefs.weeklyPipeline) {
        result.skipped += 1;
        continue;
      }
      const sourceRef = `weekly:${row.userId}:${weekKey}`;
      if (await ctx.runQuery(internal.notificationEmails.wasSent, { sourceRef })) {
        result.skipped += 1;
        continue;
      }
      const content = weeklyPipelineEmail({
        recipientName: recipient.fullName,
        weekLabel,
        stats: row.stats,
        team: row.isManager ? team : undefined,
        origin,
      });
      const outcome = await deliverSystemEmail(ctx, {
        kind: "weekly_pipeline",
        to: recipient.email,
        toName: recipient.fullName,
        rendered: render(content, brand),
        sourceRef,
        senderName,
        targetType: "user",
        targetId: row.userId,
        targetLabel: recipient.fullName,
      });
      if (outcome === "sent") result.sent += 1;
      else result.failed += 1;
      await wait(SEND_INTERVAL_MS);
    }
    console.log(`Weekly pipeline: ${JSON.stringify(result)}`);
    return result;
  },
});

/** Monday owner digest: the business last week, for every active admin who hasn't turned it off. */
export const sendOwnerDigest = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; skipped: number; failed: number }> => {
    const result = { sent: 0, skipped: 0, failed: 0 };
    const input = await ctx.runQuery(internal.ownerPortal.digestInput, {});
    if (!input) return result;
    const { brand, senderName } = await loadEmailBrand(ctx);
    const origin = crmAppOrigin();
    const weekLabel = previousWeekLabel(new Date(`${input.todayKey}T12:00:00.000Z`));
    for (const userId of input.adminIds) {
      const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, { userId });
      if (!recipient?.email || !recipient.prefs.ownerDigest) {
        result.skipped += 1;
        continue;
      }
      const sourceRef = `owner-digest:${userId}:${input.todayKey}`;
      if (await ctx.runQuery(internal.notificationEmails.wasSent, { sourceRef })) {
        result.skipped += 1;
        continue;
      }
      const content = ownerDigestEmail({
        recipientName: recipient.fullName,
        weekLabel,
        figures: input.figures,
        origin,
      });
      const outcome = await deliverSystemEmail(ctx, {
        kind: "owner_digest",
        to: recipient.email,
        toName: recipient.fullName,
        rendered: render(content, brand),
        sourceRef,
        senderName,
        targetType: "user",
        targetId: userId,
        targetLabel: recipient.fullName,
      });
      if (outcome === "sent") result.sent += 1;
      else result.failed += 1;
      await wait(SEND_INTERVAL_MS);
    }
    console.log(`Owner digest: ${JSON.stringify(result)}`);
    return result;
  },
});

/** Welcome email the first time a user's email address is set up (never contains a password). */
export const sendWelcome = internalAction({
  args: { userId: v.id("users") },
  handler: async (ctx, args): Promise<null> => {
    const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, {
      userId: args.userId,
    });
    if (!recipient?.email) return null;
    const sourceRef = `welcome:${args.userId}`;
    if (await ctx.runQuery(internal.notificationEmails.wasSent, { sourceRef })) return null;
    const { brand, senderName } = await loadEmailBrand(ctx);
    await deliverSystemEmail(ctx, {
      kind: "welcome",
      to: recipient.email,
      toName: recipient.fullName,
      rendered: render(
        welcomeEmail({
          recipientName: recipient.fullName,
          username: recipient.username,
          companyName: brand.companyName,
          origin: crmAppOrigin(),
        }),
        brand,
      ),
      sourceRef,
      senderName,
      targetType: "user",
      targetId: args.userId,
      targetLabel: recipient.fullName,
    });
    return null;
  },
});

/** Settings > Notifications "Send me a test email". */
export const sendTestNotification = action({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean; email: string | null; message: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("You must be signed in.");
    const recipient = await ctx.runQuery(internal.notificationEmails.getRecipient, { userId });
    if (!recipient) throw new ConvexError("Your account is not active.");
    if (!recipient.email) {
      return {
        ok: false,
        email: null,
        message: "Set up your email address in Emails > Settings first.",
      };
    }
    const { brand, senderName } = await loadEmailBrand(ctx);
    const from = process.env.RESEND_FROM_EMAIL?.trim() || "(not configured)";
    const outcome = await deliverSystemEmail(ctx, {
      kind: "test_email",
      to: recipient.email,
      toName: recipient.fullName,
      rendered: render(
        testNotificationEmail({ recipientName: recipient.fullName, fromAddress: from }),
        brand,
      ),
      sourceRef: `test:${userId}:${Date.now()}`,
      senderName,
      targetType: "user",
      targetId: userId,
      targetLabel: recipient.fullName,
    });
    return outcome === "sent"
      ? {
          ok: true,
          email: recipient.email,
          message: `Sent to ${recipient.email}. It can take a minute to arrive.`,
        }
      : {
          ok: false,
          email: recipient.email,
          message: "The test email couldn't be sent. See Emails > Reports for the reason.",
        };
  },
});
