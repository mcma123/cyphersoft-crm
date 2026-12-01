"use node";
import { createHash } from "node:crypto";
import { v } from "convex/values";
import { Resend } from "resend";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { addToCalendarHtml, addToCalendarText, calendarLinks } from "./addToCalendar.lib";
import { bookingInviteIcs } from "./bookingSlots.lib";
import { emailErrorDetails, toResendSendError } from "./emailLog.lib";
import { loadEmailSignature } from "./emailSignatureSend";
import { plainTextToHtml } from "./forecastShared";
import { DEFAULT_COMPANY_PROFILE } from "./brand.lib";

export const sendConfirmation = internalAction({
  args: { demoId: v.id("crm_demos") },
  handler: async (ctx, args) => {
    const email = await ctx.runMutation(internal.demoConfirmations.claimConfirmation, args);
    if (!email) return;
    let providerEmailId: string | undefined;
    let deliveryError: string | undefined;
    let errorCode: string | undefined;
    let errorStatus: number | undefined;
    try {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      if (!apiKey) throw new Error("Email delivery is not configured.");
      if (
        process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false" &&
        !email.recipientEmail.endsWith("@resend.dev")
      )
        throw new Error("Email delivery is in test mode. Contact an administrator.");
      const signature = await loadEmailSignature(ctx, email.actorUserId);
      // "Add to my calendar" links plus an invite.ics, so the lead can save the demo in one click.
      const title = email.subject.replace(/^Demo confirmation - /, "Demo: ");
      const links = calendarLinks({
        title,
        startAt: email.scheduledAt,
        details: email.message,
        location: email.joinUrl,
      });
      const invite = links
        ? {
            filename: "invite.ics",
            content: Buffer.from(
              bookingInviteIcs({
                uid: email.inviteUid,
                startAt: new Date(Date.parse(email.scheduledAt)).toISOString(),
                endAt: new Date(Date.parse(email.scheduledAt) + 60 * 60_000).toISOString(),
                title,
                description: email.message,
                joinUrl: email.joinUrl,
                organizerName: email.from.replace(/\s*<[^>]*>\s*$/, "").replace(/"/g, "") || DEFAULT_COMPANY_PROFILE.companyName,
                organizerEmail: email.senderEmail,
                attendeeName: "",
                attendeeEmail: email.recipientEmail,
              }),
              "utf8",
            ),
            contentType: "text/calendar; method=REQUEST",
          }
        : null;
      const attachments = [...signature.attachments, ...(invite ? [invite] : [])];
      const { data, error } = await new Resend(apiKey).emails.send(
        {
          from: email.from,
          to: email.recipientEmail,
          replyTo: email.senderEmail,
          subject: email.subject,
          text: links ? `${email.message}\n\n${addToCalendarText(links)}` : email.message,
          html: `<div>${plainTextToHtml(email.message)}${addToCalendarHtml(links)}${signature.html}</div>`,
          ...(attachments.length ? { attachments } : {}),
        },
        {
          idempotencyKey: `demo-${createHash("sha256")
            .update(JSON.stringify([args.demoId, email.scheduledAt, email.recipientEmail]))
            .digest("hex")}`,
        },
      );
      if (error || !data?.id)
        throw toResendSendError(error, "Email service did not accept the confirmation.");
      providerEmailId = data.id;
    } catch (error) {
      deliveryError = error instanceof Error ? error.message : "Email delivery failed.";
      // Keep the Resend error code/status so the email log can report the real reason.
      const details = emailErrorDetails(error);
      errorCode = details.errorCode ?? undefined;
      errorStatus = details.errorStatus ?? undefined;
    }
    await ctx.runMutation(internal.demoConfirmations.finishConfirmation, {
      demoId: args.demoId,
      claimedAt: email.claimedAt,
      providerEmailId,
      error: deliveryError,
      errorCode,
      errorStatus,
    });
  },
});
