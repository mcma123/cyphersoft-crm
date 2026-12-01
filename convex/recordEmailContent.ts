"use node";

import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import { issueBookingLinks } from "./bookingLinkActions";
import {
  firstNameFrom,
  renderBulkEmailTemplate,
  usesBookingLink,
  usesGoogleAppointmentLink,
  validateEmailAttachmentSet,
} from "./bulkEmail.lib";
import { personalizeEmailDocument } from "./emailDocument.lib";
import { bookingLinkFor } from "./emailTemplates.lib";

// Shared by the single-record sends (Lead, Deal, Contact, Organization drawers): the same template
// variables, booking links, and attachments as Emails > Send, for one recipient.

export type RecordEmailRecipient = {
  email: string;
  name: string;
  company: string;
  leadId?: Id<"crm_leads">;
  dealId?: Id<"crm_deals">;
};

export type ResendAttachment = { filename: string; content: Buffer; contentType: string; contentId?: string };

export type RecordEmailExtras = {
  attachmentIds?: Id<"crm_email_attachments">[];
  templateId?: Id<"crm_email_templates">;
};

/**
 * Fills in {{first_name}}, {{name}}, {{company}}, {{sender_name}}, and {{booking_link}} for one
 * recipient. A booking link is issued only when the message uses it (the sender needs a
 * booking-ready Google Calendar; otherwise this throws before anything is sent). A Google
 * appointment-page link in the message is sent as the CRM booking link too, but when no link can be
 * issued it is simply left as it is.
 */
export async function personalizeRecordEmail(
  ctx: ActionCtx,
  input: {
    actorUserId: Id<"users">;
    senderName: string;
    recipient: RecordEmailRecipient;
    subject: string;
    message: string;
    messageDocument?: string;
  },
) {
  let bookingLink: string | undefined;
  const explicit = usesBookingLink(input.subject, input.message, input.messageDocument);
  if (explicit || usesGoogleAppointmentLink(input.subject, input.message, input.messageDocument)) {
    try {
      const [url] = await issueBookingLinks(ctx, input.actorUserId, "manual", [
        {
          ...(input.recipient.leadId ? { leadId: input.recipient.leadId } : {}),
          ...(input.recipient.dealId ? { dealId: input.recipient.dealId } : {}),
          recipientEmail: input.recipient.email,
          recipientName: input.recipient.name,
          company: input.recipient.company,
        },
      ]);
      bookingLink = url;
    } catch (error) {
      if (explicit) throw error;
    }
  }
  const values = {
    firstName: firstNameFrom(input.recipient.name),
    name: input.recipient.name,
    company: input.recipient.company,
    senderName: input.senderName,
    bookingLink,
  };
  return {
    subject: renderBulkEmailTemplate(input.subject, values).replace(/[\r\n]+/g, " ").trim(),
    message: renderBulkEmailTemplate(input.message, values),
    messageDocument: input.messageDocument
      ? personalizeEmailDocument(
          input.messageDocument,
          (text) => renderBulkEmailTemplate(text, values),
          bookingLinkFor(values.bookingLink),
        )
      : undefined,
  };
}

/** The chosen price list / uploaded files as Resend attachments (same limits as bulk sends). */
export async function loadRecordEmailAttachments(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  attachmentIds: Id<"crm_email_attachments">[] | undefined,
): Promise<ResendAttachment[]> {
  if (!attachmentIds?.length) return [];
  const files = await ctx.runQuery(internal.emailAttachments.getSendableAttachments, {
    actorUserId,
    attachmentIds,
  });
  const error = validateEmailAttachmentSet(files);
  if (error) throw new ConvexError(error);
  const attachments: ResendAttachment[] = [];
  for (const file of files) {
    const blob = await ctx.storage.get(file.storageId);
    if (!blob) throw new ConvexError(`The attachment ${file.name} could not be loaded.`);
    attachments.push({
      filename: file.name,
      content: Buffer.from(await blob.arrayBuffer()),
      contentType: file.contentType,
    });
  }
  return attachments;
}

/** Stamps the template's last use after an accepted send; never fails the send. */
export async function markRecordEmailTemplateUsed(
  ctx: ActionCtx,
  templateId: Id<"crm_email_templates"> | undefined,
) {
  if (!templateId) return;
  try {
    await ctx.runMutation(internal.emailTemplates.markTemplateUsed, { templateId });
  } catch {
    // Usage stats must never turn a delivered email into an error.
  }
}
