// Action-side helpers for the unified CRM email log (`crm_email_log`).
// Every send path records each attempt (success and failure) through `logEmailAttempt`;
// a logging failure is reported with console.error and never changes the send outcome.
import { internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";
import type { EmailAttemptInput } from "./emailLog";
import { emailErrorDetails, type EmailErrorCategory } from "./emailLog.lib";

export type EmailAttemptArgs = EmailAttemptInput;

export async function logEmailAttempt(ctx: Pick<ActionCtx, "runMutation">, input: EmailAttemptArgs) {
  try {
    await ctx.runMutation(internal.emailLog.recordEmailAttempt, input);
  } catch (error) {
    console.error(`Could not record the email attempt ${input.sourceRef} in the email log.`, error);
  }
}

// Failure fields for a thrown send error, keeping the Resend code/status when present.
export function emailFailureFields(error: unknown, errorCategory?: EmailErrorCategory) {
  const details = emailErrorDetails(error);
  return {
    status: "failed" as const,
    errorCode: details.errorCode ?? undefined,
    errorStatus: details.errorStatus ?? undefined,
    errorMessage: details.errorMessage,
    ...(errorCategory ? { errorCategory } : {}),
  };
}

// One unique reference per one-to-one send attempt (no stable request key exists for these paths).
export function attemptRef(prefix: string) {
  return `${prefix}:${crypto.randomUUID()}`;
}
