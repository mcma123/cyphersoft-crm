"use node";

import { Resend as ResendComponent } from "@convex-dev/resend";
import { Resend } from "resend";
import { components, internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { toResendSendError } from "./emailLog.lib";
import { emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { formatTaskDue, taskReminderEmail, taskReminderSourceRef } from "./taskSchedule.lib";
import { loadEmailBrand, loadSystemSenderName } from "./companyProfileActions";
import { notificationSettingsUrl } from "./emailLayout.lib";

const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
const resendComponent = new ResendComponent(components.resend, { testMode });
// Stay under Resend's default per-second API rate limit.
const SEND_INTERVAL_MS = 550;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Emails each task owner when their task reminder fires (run every minute by crons.ts). Sent from
 * RESEND_FROM_EMAIL to their Emails > Settings address; every attempt is logged as kind
 * "task_reminder" and marked sent either way, so a failure is not retried every minute (it stays in
 * the email log).
 */
export const sendDue = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; failed: number }> => {
    // Company Profile system sender name (logged sender and invite organizer).
    const systemSenderName = await loadSystemSenderName(ctx);
    const due = await ctx.runQuery(internal.taskReminderEmails.listDue, { now: Date.now() });
    const result = { sent: 0, failed: 0 };
    if (!due.length) return result;
    const from = process.env.RESEND_FROM_EMAIL?.trim() || "";
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const resend = apiKey ? new Resend(apiKey) : null;
    const origin = crmAppOrigin();
    const { brand } = await loadEmailBrand(ctx);
    const settingsUrl = notificationSettingsUrl(origin);
    const optedOut = new Set(
      await ctx.runQuery(internal.notificationEmails.isEnabledFor, {
        userIds: due.map((item) => item.ownerUserId),
        preference: "taskReminders",
      }),
    );

    for (const [index, item] of due.entries()) {
      if (optedOut.has(item.ownerUserId)) {
        // The owner switched task reminder emails off (Settings > Notifications); the in-app pop-up still shows.
        await ctx.runMutation(internal.taskReminderEmails.markSent, { taskId: item.taskId, reminderAt: item.reminderAt });
        continue;
      }
      const sourceRef = taskReminderSourceRef(String(item.taskId), item.reminderAt);
      const email = taskReminderEmail({
        recipientName: item.ownerName,
        type: item.type,
        title: item.title,
        contactName: item.contactName,
        relatedLabel: item.relatedLabel,
        due: formatTaskDue(item.dueDate, item.dueTime),
        taskUrl: origin ? `${origin}/tasks?task=${encodeURIComponent(String(item.taskId))}` : null,
        brand,
        settingsUrl,
      });
      const logBase = {
        kind: "task_reminder" as const,
        senderName: systemSenderName,
        senderEmail: from || "(not configured)",
        recipientEmail: item.email || "(no email set up)",
        recipientName: item.ownerName,
        subject: email.subject,
        targetType: "task",
        targetId: String(item.taskId),
        targetLabel: item.title,
        sourceRef,
      };
      let accepted = false;
      if (!item.email) {
        await logEmailAttempt(ctx, {
          ...logBase,
          status: "failed",
          errorCategory: "missing_recipient",
          errorMessage: `${item.ownerName} has no email address set up in Emails > Settings, so only the in-app pop-up was shown.`,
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
                { from, to: recipientEmail, subject: email.subject, text: email.text, html: email.html },
                // One delivery per task and reminder instant, even if the job is retried.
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
        await ctx.runMutation(internal.taskReminderEmails.markSent, { taskId: item.taskId, reminderAt: item.reminderAt });
      } catch (error) {
        console.error(`Could not mark task reminder ${sourceRef} as sent.`, error);
      }
      if (accepted) result.sent += 1;
      else result.failed += 1;
    }
    console.log(`Task reminders: ${JSON.stringify(result)}`);
    return result;
  },
});
