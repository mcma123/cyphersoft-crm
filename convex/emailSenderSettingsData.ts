import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { loadCompanyProfile } from "./companyProfile";
import { buildEmailFrom } from "./emailSenderSettings.lib";
import { externalDisplayName } from "./ownerMatching.lib";

export async function requireUserEmailSender(
  ctx: QueryCtx | MutationCtx,
  user: Pick<Doc<"users">, "_id" | "fullName" | "emailDisplayName">,
) {
  const sender = await getUserEmailSender(ctx, user);
  if (!sender) {
    throw new ConvexError(
      "Configure your personal email address in Emails > Settings before sending email.",
    );
  }
  return sender;
}

export async function getUserEmailSender(
  ctx: QueryCtx | MutationCtx,
  user: Pick<Doc<"users">, "_id" | "fullName" | "emailDisplayName">,
) {
  const settings = await ctx.db
    .query("user_email_settings")
    .withIndex("by_userId", (index) => index.eq("userId", user._id))
    .unique();
  if (!settings) return null;
  const profile = await loadCompanyProfile(ctx);
  return {
    senderEmail: settings.emailAddress,
    senderName: externalDisplayName(user),
    from: buildEmailFrom(externalDisplayName(user), settings.emailAddress, profile.companyName),
  };
}

export async function requireActiveEmailSenderByUserId(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
) {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return { user, sender: await requireUserEmailSender(ctx, user) };
}
