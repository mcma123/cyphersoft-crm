import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { query } from "./_generated/server";
import { listAssignableOwnerUsers } from "./ownerSelection.lib";

// Owner / assignee dropdown options for every CRM module.
export const listAssignableOwners = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const viewer = await ctx.db.get(userId);
    if (!viewer || viewer.status !== "active") throw new ConvexError("This account is not active.");
    const users = await listAssignableOwnerUsers(ctx);
    return users
      .map((user) => ({
        id: user._id,
        fullName: user.fullName,
        username: user.username,
        initials: user.initials,
        isCurrentUser: user._id === viewer._id,
      }))
      .sort((a, b) => Number(b.isCurrentUser) - Number(a.isCurrentUser) || a.fullName.localeCompare(b.fullName));
  },
});
