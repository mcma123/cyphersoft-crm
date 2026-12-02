import {
  createAccount,
  getAuthSessionId,
  getAuthUserId,
} from "@convex-dev/auth/server";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { v, ConvexError } from "convex/values";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { isDemoSeedEnabled } from "./demoData.lib";

const adminProfileLabels = {
  sales_only: "Sales Only",
  sales_plus_development: "Sales + Development",
  product_stock_manager: "Product / Stock Manager",
  sales_manager: "Sales Manager",
  admin: "Admin",
} as const;

const bootstrapUsers = [
  {
    fullName: "Barry Doyle",
    username: "barry",
    password: "password",
    profileKey: "admin",
    status: "active",
    isBootstrapAdmin: true,
  },
  {
    fullName: "Andrew Ross",
    username: "andrew",
    password: "password",
    profileKey: "sales_only",
    status: "active",
    isBootstrapAdmin: false,
  },
  {
    fullName: "Mike Petersen",
    username: "mike",
    password: "password",
    profileKey: "sales_manager",
    status: "active",
    isBootstrapAdmin: false,
  },
] as const;

function initialsForName(fullName: string) {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

async function requireViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  return user;
}

async function requireAdminViewer(ctx: QueryCtx | MutationCtx) {
  const user = await requireViewer(ctx);
  if (user.profileKey !== "admin") {
    throw new ConvexError("Administrator access is required.");
  }

  return user;
}

export const viewer = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return null;
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }

    const sessionId = await getAuthSessionId(ctx);

    return {
      id: user._id,
      sessionId,
      fullName: user.fullName,
      username: user.username,
      initials: user.initials,
      profileKey: user.profileKey,
      profileLabel: adminProfileLabels[user.profileKey],
      status: user.status,
      isBootstrapAdmin: user.isBootstrapAdmin ?? false,
      lastLoginAt: user.lastLoginAt ?? null,
    };
  },
});

export const adminViewer = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAdminViewer(ctx);
    const sessionId = await getAuthSessionId(ctx);

    return {
      id: user._id,
      sessionId,
      fullName: user.fullName,
      username: user.username,
      initials: user.initials,
      profileKey: user.profileKey,
      profileLabel: adminProfileLabels[user.profileKey],
      status: user.status,
    };
  },
});

export const signOutAudit = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return { ok: true, skipped: true };
    }

    const user = await ctx.db.get(userId);
    if (!user) {
      return { ok: true, skipped: true };
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: user._id,
      actorDisplayName: user.fullName,
      eventType: "auth.signout",
      aggregateType: "user",
      aggregateId: user._id,
      detail: `${user.fullName} signed out.`,
      data: {
        username: user.username,
        profileKey: user.profileKey,
      },
      metadata: null,
    });

    return { ok: true, skipped: false };
  },
});

export const recentAuditEvents = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);
    const events = await ctx.db
      .query("audit_events")
      .withIndex("by_occurredAt")
      .order("desc")
      .take(args.limit ?? 100);

    return events.map((event) => ({
      id: event._id,
      occurredAt: event.occurredAt,
      actorDisplayName: event.actorDisplayName,
      eventType: event.eventType,
      detail: event.detail,
    }));
  },
});

/**
 * Creates the first user(s) on an empty deployment. With `admin` credentials it creates only that
 * administrator (the production path). Without them it creates the demo users with the shared demo
 * password, which is allowed only on a demo deployment (SEED_DEMO_DATA=true).
 */
export const bootstrapDemoAuth = action({
  args: {
    bootstrapSecret: v.string(),
    admin: v.optional(
      v.object({ username: v.string(), fullName: v.string(), password: v.string() }),
    ),
  },
  handler: async (ctx, args) => {
    const configuredSecret = process.env.ADMIN_BOOTSTRAP_SECRET;
    if (!configuredSecret) {
      throw new Error("ADMIN_BOOTSTRAP_SECRET is not configured.");
    }
    if (configuredSecret !== args.bootstrapSecret) {
      throw new Error("Invalid bootstrap secret.");
    }

    const existingUsers = await ctx.runQuery(internal.adminAuth.countUsersInternal, {});
    if (existingUsers > 0) {
      return { created: 0, skipped: true, reason: "users-exist" as const };
    }

    let users: ReadonlyArray<{
      fullName: string;
      username: string;
      password: string;
      profileKey: (typeof bootstrapUsers)[number]["profileKey"];
      status: "active";
      isBootstrapAdmin: boolean;
    }>;
    if (args.admin) {
      const username = args.admin.username.trim().toLowerCase();
      const fullName = args.admin.fullName.trim();
      if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
        throw new Error("Admin username must be 3-40 letters, numbers, dots, dashes or underscores.");
      }
      if (fullName.length < 2) throw new Error("Admin full name is required.");
      if (args.admin.password.length < 12) {
        throw new Error("Admin password must be at least 12 characters.");
      }
      users = [{ fullName, username, password: args.admin.password, profileKey: "admin", status: "active", isBootstrapAdmin: true }];
    } else if (isDemoSeedEnabled()) {
      users = bootstrapUsers;
    } else {
      throw new Error(
        "Provide admin credentials (ADMIN_BOOTSTRAP_USERNAME/FULL_NAME/PASSWORD); demo users with the shared demo password are only created when SEED_DEMO_DATA=true.",
      );
    }

    let created = 0;
    for (const user of users) {
      await createAccount(ctx, {
        provider: "credentials",
        account: {
          id: user.username,
          secret: user.password,
        },
        profile: {
          fullName: user.fullName,
          username: user.username,
          passwordHash: undefined,
          status: user.status,
          profileKey: user.profileKey,
          initials: initialsForName(user.fullName),
          createdAt: new Date().toISOString(),
          createdByUserId: undefined,
          updatedAt: undefined,
          updatedByUserId: undefined,
          lastLoginAt: undefined,
          isBootstrapAdmin: user.isBootstrapAdmin,
          email: user.username,
          name: user.fullName,
        },
      });
      created += 1;
    }

    return { created, skipped: false };
  },
});

export const countUsers = query({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    return users.length;
  },
});

export const countUsersInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    return users.length;
  },
});

export const recordFailedSignIn = internalMutation({
  args: {
    username: v.string(),
    detail: v.string(),
    requestedPortal: v.union(v.literal("admin"), v.literal("team")),
  },
  handler: async (ctx, args) => {
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: null,
      actorDisplayName: args.username,
      eventType: "auth.signin_failed",
      aggregateType: "auth",
      aggregateId: args.username,
      detail: args.detail,
      data: {
        username: args.username,
      },
      metadata: {
        requestedPortal: args.requestedPortal,
      },
    });
  },
});
