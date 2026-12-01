import { ConvexError } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import {
  normalizeForecastRecipientEmail,
  suppressionReasonLabel,
} from "./forecastEmailSuppression";
import { externalDisplayName } from "./ownerMatching.lib";


// Deal-detail bookings never fail because a confirmation can't be sent (missing or opted-out
// contact email, or no configured personal sender): the demo is booked, and the reason is returned.
export async function tryPrepareDemoConfirmation(
  ...args: Parameters<typeof prepareDemoConfirmation>
): Promise<
  | { confirmation: Awaited<ReturnType<typeof prepareDemoConfirmation>>; skippedReason: null }
  | { confirmation: undefined; skippedReason: string }
> {
  try {
    return { confirmation: await prepareDemoConfirmation(...args), skippedReason: null };
  } catch (error) {
    if (error instanceof ConvexError) {
      return {
        confirmation: undefined,
        skippedReason: typeof error.data === "string" ? error.data : "The confirmation email could not be prepared.",
      };
    }
    throw error;
  }
}

export async function prepareDemoConfirmation(
  ctx: MutationCtx,
  user: Doc<"users">,
  deal: Doc<"crm_deals">,
  booking: {
    scheduledDate: string;
    scheduledTime: string;
    scheduledAt: string;
    type: string;
    productLabel: string;
  },
  timeZone: string,
  /** Live Company Profile sign-off (`loadCompanyProfile(ctx).emailSignOff`). */
  emailSignOff: string,
) {
  const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  const recipientEmail = normalizeForecastRecipientEmail(lead ? lead.email : deal.contactEmail);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 254)
    throw new ConvexError("Add a valid contact email to this deal before booking a demo.");
  const suppression = await ctx.db
    .query("crm_forecast_email_suppressions")
    .withIndex("by_recipientEmail", (q) => q.eq("recipientEmail", recipientEmail))
    .unique();
  if (suppression) throw new ConvexError(suppressionReasonLabel(suppression.reason));
  const sender = await requireUserEmailSender(ctx, user);
  const organization = lead?.company || deal.account || deal.name;
  const name = lead?.contactName || lead?.name || deal.contactName;
  const message = `Hello${name ? ` ${name}` : ""},\n\nYour demo for ${organization} is booked.\n\nProduct: ${booking.productLabel}\nDemo type: ${booking.type}\nDate: ${booking.scheduledDate}\nTime: ${booking.scheduledTime} (${timeZone})\nSalesperson: ${externalDisplayName(user)}\n\nPlease reply to this email if you need to change the booking.\n\nKind regards\n${externalDisplayName(user)}\n${emailSignOff}`;
  return {
    actorUserId: user._id,
    recipientEmail,
    senderEmail: sender.senderEmail,
    from: sender.from,
    subject: `Demo confirmation - ${organization}`.replace(/[\r\n]+/g, " ").slice(0, 200),
    message,
    scheduledAt: booking.scheduledAt,
    status: "pending" as const,
  };
}
