import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { externalDisplayName } from "./ownerMatching.lib";

// Send-time lookup for node actions: the sender's enabled signature, or null.
export const getSignatureForSend = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const signature = await ctx.db
      .query("user_email_signatures")
      .withIndex("by_userId", (index) => index.eq("userId", args.userId))
      .unique();
    if (!signature || !signature.enabled) return null;
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    return {
      storageId: signature.storageId,
      width: signature.width,
      height: signature.height,
      source: signature.source,
      senderName: externalDisplayName(user),
    };
  },
});
