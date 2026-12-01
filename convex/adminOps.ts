import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

async function requireAdminViewer(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (user.profileKey !== "admin" || user.status !== "active") {
    throw new ConvexError("Administrator access is required.");
  }

  return user;
}

export const exportAdminSnapshot = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdminViewer(ctx);
    const [users, auditEvents, workspaceSettings, securitySettings, quotePaymentSettings] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("audit_events").withIndex("by_occurredAt").order("desc").collect(),
      ctx.db.query("workspace_settings").collect(),
      ctx.db.query("security_settings").collect(),
      ctx.db.query("quote_payment_settings").collect(),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      generatedBy: {
        userId: actor._id,
        username: actor.username,
        fullName: actor.fullName,
      },
      counts: {
        users: users.length,
        auditEvents: auditEvents.length,
        workspaceSettings: workspaceSettings.length,
        securitySettings: securitySettings.length,
        quotePaymentSettings: quotePaymentSettings.length,
      },
      users,
      auditEvents,
      workspaceSettings,
      securitySettings,
      quotePaymentSettings,
    };
  },
});
