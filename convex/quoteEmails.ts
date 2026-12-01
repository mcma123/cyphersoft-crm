"use node";

import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
import { renderEmailBody } from "./emailDocument.lib";

import { getAuthUserId } from "@convex-dev/auth/server";
import { Resend as ResendComponent } from "@convex-dev/resend";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";

import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { toResendSendError } from "./emailLog.lib";
import { attemptRef, emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { loadEmailSignature } from "./emailSignatureSend";
import { personalVariablesIn } from "./bulkEmail.lib";
import {
  loadRecordEmailAttachments,
  markRecordEmailTemplateUsed,
  personalizeRecordEmail,
} from "./recordEmailContent";
import { createEmailDocumentPdf } from "./quoteDocumentPdf";
import { loadCompanyLogoDataUri } from "./companyProfileActions";
import { parseRecipientEmails, recipientListError } from "./quoteEmailRecipients.lib";

export const resendComponent = new ResendComponent(components.resend, {
  testMode: process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false",
});

export function normalizeRecipients(value: string) {
  const parsed = parseRecipientEmails(value);
  const error = recipientListError(parsed);
  if (error) throw new ConvexError(error);
  return parsed.emails;
}

export function normalizeSubject(value: string) {
  const subject = value.replace(/[\r\n]+/g, " ").trim();
  if (!subject) {
    throw new ConvexError("Email subject is required.");
  }
  if (subject.length > 200) {
    throw new ConvexError("Email subject must be 200 characters or fewer.");
  }
  return subject;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildEmailHtml(message: string, companyName: string, signatureHtml = "", messageDocument?: string) {
  const paragraphs = renderEmailBody(message, messageDocument);

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#334155">
    <div style="max-width:640px;margin:0 auto;padding:32px 20px">
      <div style="border-top:6px solid #df0a16;border-radius:12px;background:#ffffff;padding:28px;box-shadow:0 8px 24px rgba(15,23,42,.08)">
        ${paragraphs}${signatureHtml}
        <p style="margin:24px 0 0;color:#64748b;font-size:13px">The PDF document is attached to this email.</p>
      </div>
      <p style="margin:18px 0 0;text-align:center;color:#94a3b8;font-size:12px">Sent by ${escapeHtml(companyName)}</p>
    </div>
  </body>
</html>`;
}

function attachmentFilename(title: string, number: string) {
  const safeTitle = title.toLowerCase().replace(/[^a-zA-Z0-9-_]+/g, "-");
  const safeNumber = number.replace(/[^a-zA-Z0-9-_]+/g, "-");
  return `${safeTitle}-${safeNumber}.pdf`;
}

export const sendDocumentEmail = action({
  args: {
    sourceDealId: v.optional(v.id("crm_deals")),
    kind: v.union(v.literal("quote"), v.literal("invoice")),
    documentId: v.string(),
    to: v.string(),
    subject: v.string(),
    message: v.string(), messageDocument: v.optional(v.string()),
    // Templates, variables, and extra attachments (after the PDF), as in Emails > Send.
    attachmentIds: v.optional(v.array(v.id("crm_email_attachments"))),
    templateId: v.optional(v.id("crm_email_templates")),
    // Team members to copy (emailCc.ts resolves their addresses).
    ccUserIds: v.optional(v.array(v.id("users"))),
  },
  handler: async (ctx, args): Promise<{ emailId: string; filename: string; sentCount: number }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new ConvexError(
        "Resend is not configured. Set RESEND_API_KEY on the Convex deployment.",
      );
    }

    const recipients = normalizeRecipients(args.to);
    const to = recipients.join("; ");
    const rawSubject = normalizeSubject(args.subject);
    const content = normalizeEmailContent(args.message, args.messageDocument);
    if (args.sourceDealId) {
      if (args.kind !== "quote") throw new ConvexError("Only quotes can select an opportunity here.");
      await ctx.runMutation(internal.quotes.linkEmailOpportunity, { actorUserId: actorUserId as Id<"users">,
        quoteId: args.documentId as Id<"crm_quotes">, sourceDealId: args.sourceDealId });
    }
    const document = await ctx.runQuery(internal.quotes.getDocumentEmailPayload, {
      actorUserId: actorUserId as Id<"users">,
      kind: args.kind,
      documentId: args.documentId,
    });
    const profile = await ctx.runQuery(internal.companyProfile.getForActions, {});
    const pdfBytes = createEmailDocumentPdf(document, { logoDataUri: await loadCompanyLogoDataUri(ctx, profile) });
    const filename = attachmentFilename(document.title, document.number);
    const from = document.emailSender.from;
    const replyTo = document.emailSender.senderEmail;
    const signature = await loadEmailSignature(ctx, actorUserId);
    const extraAttachments = await loadRecordEmailAttachments(ctx, actorUserId, args.attachmentIds);
    const attachments = [
      { filename, content: Buffer.from(pdfBytes), contentType: "application/pdf" },
      ...extraAttachments,
      ...signature.attachments,
    ];
    const company = document.billTo.name;
    const senderName = document.emailSender.senderName;
    // CC'd team members (emailCc.ts); validated before anything is sent.
    const cc: string[] = await ctx.runQuery(internal.emailCc.resolveCcEmails, {
      actorUserId: actorUserId as Id<"users">,
      userIds: args.ccUserIds ?? [],
    });
    const resendSdk = new Resend(apiKey);
    const targetLabel = `${document.title} ${document.number}`.trim() || undefined;

    // One email to every recipient, unless the message uses {{first_name}}, {{name}}, or
    // {{booking_link}}: then each recipient gets their own copy with their details filled in.
    const personal = personalVariablesIn(rawSubject, content.message, content.messageDocument).length > 0;
    const named = personal
      ? await ctx.runQuery(internal.quotes.getEmailRecipientNames, {
          actorUserId: actorUserId as Id<"users">,
          emails: recipients,
        })
      : [{ email: to, name: "" }];
    const copies = personal
      ? named.map((recipient) => ({ to: [recipient.email], label: recipient.email, name: recipient.name }))
      : [{ to: recipients, label: to, name: "" }];

    // CC goes on the first copy only, so a personalised send to several people copies the team once.
    async function deliver(copy: { to: string[]; label: string; name: string }, withCc: boolean) {
      const copyCc = withCc && cc.length ? { cc } : {};
      const personalized = await personalizeRecordEmail(ctx, {
        actorUserId: actorUserId as Id<"users">,
        senderName,
        recipient: { email: copy.to[0], name: copy.name, company },
        subject: rawSubject,
        message: content.message,
        messageDocument: content.messageDocument,
      });
      const subject = personalized.subject || rawSubject;
      const message = personalized.message;
      const html = buildEmailHtml(message, document.from.companyName, signature.html, personalized.messageDocument);
      // Every attempt is recorded in crm_email_log; logging never changes the send outcome.
      const logBase = {
        kind: args.kind,
        senderUserId: actorUserId as Id<"users">,
        senderName,
        senderEmail: document.emailSender.senderEmail,
        recipientEmail: copy.label,
        ...(copy.name ? { recipientName: copy.name } : {}),
        subject,
        targetType: args.kind,
        targetId: args.documentId,
        targetLabel,
      };
      const attempt: { componentEmailId?: string; providerEmailId?: string } = {};
      const emailId = await resendComponent.sendEmailManually(
        ctx,
        { from, to: copy.to, ...copyCc, subject, replyTo: [replyTo] },
        async (componentEmailId) => {
          attempt.componentEmailId = String(componentEmailId);
          const { data, error } = await resendSdk.emails.send({
            from,
            to: copy.to,
            ...copyCc,
            subject,
            replyTo,
            html,
            text: message,
            attachments,
            headers: {
              "Idempotency-Key": componentEmailId,
            },
          });

          if (error || !data?.id) {
            throw toResendSendError(error);
          }
          attempt.providerEmailId = data.id;
          return data.id;
        },
      ).catch(async (error: unknown) => {
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error),
          sourceRef: attempt.componentEmailId
            ? `${args.kind}_email:${attempt.componentEmailId}`
            : attemptRef(`${args.kind}_email`),
          componentEmailId: attempt.componentEmailId,
          providerEmailId: attempt.providerEmailId,
        });
        throw error;
      });
      await logEmailAttempt(ctx, {
        ...logBase,
        status: "sent",
        sourceRef: `${args.kind}_email:${String(emailId)}`,
        componentEmailId: String(emailId),
        providerEmailId: attempt.providerEmailId,
      });
      return { emailId: String(emailId), subject };
    }

    const sent: Array<{ emailId: string; subject: string; to: string }> = [];
    let failure: unknown = null;
    for (const copy of copies) {
      try {
        sent.push({ ...(await deliver(copy, sent.length === 0)), to: copy.label });
      } catch (error) {
        failure = error;
        break;
      }
    }
    if (sent.length) {
      await markRecordEmailTemplateUsed(ctx, args.templateId);
      await ctx.runMutation(internal.quotes.markDocumentEmailSent, {
        actorUserId: actorUserId as Id<"users">,
        kind: args.kind,
        documentId: args.documentId,
        recipient: sent.map((item) => item.to).join("; "),
        subject: sent[0].subject,
        emailId: sent[0].emailId,
        senderEmail: document.emailSender.senderEmail,
      });
    }
    if (failure) {
      if (!sent.length) throw failure;
      const reason = failure instanceof Error ? failure.message : "Delivery failed.";
      throw new ConvexError(
        `Sent to ${sent.map((item) => item.to).join(", ")}, but not to the remaining recipients: ${reason}`,
      );
    }

    return {
      emailId: sent[0].emailId,
      filename,
      sentCount: sent.length,
    };
  },
});
