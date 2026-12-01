import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { APPROVAL_EVENTS, approvalEventGoesToManagers, type ApprovalEvent } from "./approvalEmails.lib";
import { getUserEmailSender } from "./emailSenderSettingsData";
import { externalDisplayName } from "./ownerMatching.lib";

// Approval emails that accompany the Quotes bell notifications. Mutations call
// scheduleApprovalEmail after their change, so an email only goes out for committed changes;
// approvalEmailActions.send resolves everything through getApprovalEmailPayload and logs each
// attempt under the "approval" email-log kind.

export const approvalEventValidator = v.union(
  ...(APPROVAL_EVENTS.map((event) => v.literal(event)) as [
    ReturnType<typeof v.literal<ApprovalEvent>>,
    ReturnType<typeof v.literal<ApprovalEvent>>,
    ...ReturnType<typeof v.literal<ApprovalEvent>>[],
  ]),
);

// Approval request emails go to Sales Managers only. Admins still see requests in the Quotes
// bell and queues, but are not emailed.
const REVIEWER_PROFILES = ["sales_manager"] as const;

/**
 * Queues the email for one approval event. Requests go to every active Sales Manager (not Admins) except
 * the actor; outcomes go to `recipientUserId` (the salesperson). `eventKey` makes retries idempotent.
 */
export async function scheduleApprovalEmail(
  ctx: MutationCtx,
  input: {
    event: ApprovalEvent;
    quoteIds: Id<"crm_quotes">[];
    actorUserId: Id<"users">;
    eventKey: string;
    note?: string;
    recipientUserId?: Id<"users">;
  },
) {
  if (!input.quoteIds.length) return;
  if (!approvalEventGoesToManagers(input.event)) {
    // An outcome needs a salesperson to tell, and never one who acted on their own quote.
    if (!input.recipientUserId || input.recipientUserId === input.actorUserId) return;
  }
  await ctx.scheduler.runAfter(0, internal.approvalEmailActions.send, {
    event: input.event,
    quoteIds: input.quoteIds,
    actorUserId: input.actorUserId,
    eventKey: input.eventKey,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    ...(input.recipientUserId ? { recipientUserId: input.recipientUserId } : {}),
  });
}

async function recipientFor(ctx: QueryCtx, user: Doc<"users">) {
  const settings = await ctx.db
    .query("user_email_settings")
    .withIndex("by_userId", (index) => index.eq("userId", user._id))
    .unique();
  return { userId: user._id, name: user.fullName, email: settings?.emailAddress ?? null };
}

export const getApprovalEmailPayload = internalQuery({
  args: {
    event: approvalEventValidator,
    quoteIds: v.array(v.id("crm_quotes")),
    actorUserId: v.id("users"),
    recipientUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor) return null;

    const quotes = (await Promise.all(args.quoteIds.map((id) => ctx.db.get(id))))
      .filter((quote): quote is Doc<"crm_quotes"> => quote !== null)
      .map((quote) => ({
        id: String(quote._id),
        number: quote.quoteNumber ?? String(quote._id).toUpperCase(),
        organization: quote.organizationName,
        totalZar: quote.totalZar,
      }));

    let recipientUsers: Doc<"users">[] = [];
    if (approvalEventGoesToManagers(args.event)) {
      for (const profileKey of REVIEWER_PROFILES) {
        const users = await ctx.db
          .query("users")
          .withIndex("by_profileKey", (index) => index.eq("profileKey", profileKey))
          .collect();
        recipientUsers.push(...users.filter((user) => user.status === "active" && user._id !== actor._id));
      }
    } else if (args.recipientUserId) {
      const user = await ctx.db.get(args.recipientUserId);
      if (user && user.status === "active" && user._id !== actor._id) recipientUsers = [user];
    }
    const recipients = await Promise.all(recipientUsers.map((user) => recipientFor(ctx, user)));

    // The actor's own sender; RESEND_FROM_EMAIL when they have none (Reply-To stays the actor's).
    const sender = await getUserEmailSender(ctx, actor);
    return {
      actorName: externalDisplayName(actor),
      sender,
      quotes,
      recipients,
    };
  },
});
