"use node";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { ActionCtx } from "./_generated/server";
import {
  SIGNATURE_CONTENT_ID,
  SIGNATURE_CONTENT_TYPE,
  SIGNATURE_FILENAME,
  signatureHtml,
} from "./emailSignature.lib";

export type InlineSignatureAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
  contentId: string;
};

export type LoadedEmailSignature = {
  /** HTML snippet to place after the message body; empty when there is no signature. */
  html: string;
  /** Resend attachments to add to the email; empty when there is no signature. */
  attachments: InlineSignatureAttachment[];
};

export const NO_EMAIL_SIGNATURE: LoadedEmailSignature = { html: "", attachments: [] };

/**
 * Loads the sender's enabled drawn signature as an inline CID image (`cid:crm-signature`).
 * Never throws: a missing, disabled, or unreadable signature yields an empty result so the
 * email is still sent exactly as it would be without a signature.
 */
export async function loadEmailSignature(
  ctx: Pick<ActionCtx, "runQuery" | "storage">,
  userId: Id<"users"> | string | null | undefined,
): Promise<LoadedEmailSignature> {
  if (!userId) return NO_EMAIL_SIGNATURE;
  try {
    const signature = await ctx.runQuery(internal.emailSignatureData.getSignatureForSend, {
      userId: userId as Id<"users">,
    });
    if (!signature) return NO_EMAIL_SIGNATURE;
    const blob = await ctx.storage.get(signature.storageId);
    if (!blob) {
      console.warn("Email signature file is missing; sending without a signature.", { userId });
      return NO_EMAIL_SIGNATURE;
    }
    return {
      html: signatureHtml(signature.senderName, signature),
      attachments: [
        {
          filename: SIGNATURE_FILENAME,
          content: Buffer.from(await blob.arrayBuffer()),
          contentType: SIGNATURE_CONTENT_TYPE,
          contentId: SIGNATURE_CONTENT_ID,
        },
      ],
    };
  } catch (error) {
    console.error("Email signature could not be loaded; sending without a signature.", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return NO_EMAIL_SIGNATURE;
  }
}
