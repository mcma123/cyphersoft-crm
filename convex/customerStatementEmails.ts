"use node";

// Emails a customer statement (Invoices row menu > Statement > Email). The statement is issued
// (numbered and saved) first, then sent as one email to every recipient with the PDF attached,
// using the same sender, signature, CC and email-log path as quote/invoice emails.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { statementFilename } from "./customerStatement.lib";
import { createCustomerStatementPdfBytes } from "./customerStatementPdf";
import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
import { toResendSendError } from "./emailLog.lib";
import { attemptRef, emailFailureFields, logEmailAttempt } from "./emailLogRecord";
import { loadEmailSignature } from "./emailSignatureSend";
import { buildEmailHtml, normalizeRecipients, normalizeSubject, resendComponent } from "./quoteEmails";
import { loadCompanyLogoDataUri } from "./companyProfileActions";

export const sendCustomerStatementEmail = action({
  args: {
    invoiceId: v.id("crm_invoices"),
    fromDate: v.string(),
    toDate: v.string(),
    to: v.string(),
    subject: v.string(),
    message: v.string(),
    ccUserIds: v.optional(v.array(v.id("users"))),
  },
  handler: async (ctx, args): Promise<{ statementNumber: string; filename: string }> => {
    const actorUserId = (await getAuthUserId(ctx)) as Id<"users"> | null;
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      throw new ConvexError("Resend is not configured. Set RESEND_API_KEY on the Convex deployment.");
    }
    const recipients = normalizeRecipients(args.to);
    const to = recipients.join("; ");
    const subject = normalizeSubject(args.subject);
    const content = normalizeEmailContent(args.message, undefined);
    const cc: string[] = await ctx.runQuery(internal.emailCc.resolveCcEmails, {
      actorUserId,
      userIds: args.ccUserIds ?? [],
    });

    const { statementId, document, emailSender } = await ctx.runMutation(
      internal.quotes.issueCustomerStatementForEmail,
      { actorUserId, invoiceId: args.invoiceId, fromDate: args.fromDate, toDate: args.toDate },
    );
    const statementNumber = document.statementNumber ?? "";
    const filename = statementFilename(document);
    const profile = await ctx.runQuery(internal.companyProfile.getForActions, {});
    const pdfBytes = createCustomerStatementPdfBytes(document, {
      logoDataUri: await loadCompanyLogoDataUri(ctx, profile),
    });
    const signature = await loadEmailSignature(ctx, actorUserId);
    const html = buildEmailHtml(content.message, profile.companyName, signature.html, content.messageDocument);
    const logBase = {
      kind: "invoice" as const,
      senderUserId: actorUserId,
      senderName: emailSender.senderName,
      senderEmail: emailSender.senderEmail,
      recipientEmail: to,
      subject,
      targetType: "statement",
      targetId: String(statementId),
      targetLabel: `Statement ${statementNumber} - ${document.customer.name}`,
    };
    const resendSdk = new Resend(apiKey);
    const attempt: { componentEmailId?: string; providerEmailId?: string } = {};
    const copyCc = cc.length ? { cc } : {};
    const emailId = await resendComponent
      .sendEmailManually(
        ctx,
        { from: emailSender.from, to: recipients, ...copyCc, subject, replyTo: [emailSender.senderEmail] },
        async (componentEmailId) => {
          attempt.componentEmailId = String(componentEmailId);
          const { data, error } = await resendSdk.emails.send({
            from: emailSender.from,
            to: recipients,
            ...copyCc,
            subject,
            replyTo: emailSender.senderEmail,
            html,
            text: content.message,
            attachments: [
              { filename, content: Buffer.from(pdfBytes), contentType: "application/pdf" },
              ...signature.attachments,
            ],
            headers: { "Idempotency-Key": componentEmailId },
          });
          if (error || !data?.id) throw toResendSendError(error);
          attempt.providerEmailId = data.id;
          return data.id;
        },
      )
      .catch(async (error: unknown) => {
        await logEmailAttempt(ctx, {
          ...logBase,
          ...emailFailureFields(error),
          sourceRef: attempt.componentEmailId
            ? `statement_email:${attempt.componentEmailId}`
            : attemptRef("statement_email"),
          componentEmailId: attempt.componentEmailId,
          providerEmailId: attempt.providerEmailId,
        });
        throw error;
      });
    await logEmailAttempt(ctx, {
      ...logBase,
      status: "sent",
      sourceRef: `statement_email:${String(emailId)}`,
      componentEmailId: String(emailId),
      providerEmailId: attempt.providerEmailId,
    });
    await ctx.runMutation(internal.quotes.markCustomerStatementEmailed, { statementId, emailedTo: to });
    return { statementNumber, filename };
  },
});
