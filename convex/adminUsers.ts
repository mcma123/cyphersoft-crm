import {
  createAccount,
  getAuthSessionId,
  getAuthUserId,
  invalidateSessions,
  modifyAccountCredentials,
  retrieveAccount,
} from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { appendAdminAuditEvent } from "./adminAudit.lib";

const profileKeyValidator = v.union(
  v.literal("sales_only"),
  v.literal("sales_plus_development"),
  v.literal("product_stock_manager"),
  v.literal("sales_manager"),
  v.literal("admin"),
);

const adminProfileLabels = {
  sales_only: "Sales Only",
  sales_plus_development: "Sales + Development",
  product_stock_manager: "Product / Stock Manager",
  sales_manager: "Sales Manager",
  admin: "Admin",
} as const;

function initialsForName(fullName: string) {
  return fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function normalizeUsername(username: string) {
  return username.trim().toLowerCase();
}

function requireNonEmptyString(value: string, fieldName: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${fieldName} is required.`);
  }
  return normalized;
}

function buildFullName(firstName: string, lastName: string) {
  const normalizedFirstName = requireNonEmptyString(firstName, "First name");
  const normalizedLastName = requireNonEmptyString(lastName, "Last name");
  return `${normalizedFirstName} ${normalizedLastName}`;
}

function splitFullName(fullName: string) {
  const parts = fullName
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  return {
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
  };
}

function requirePassword(value: string, fieldName: string) {
  if (typeof value !== "string" || value.length < 8) {
    throw new ConvexError(`${fieldName} must be at least 8 characters.`);
  }

  return value;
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
  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }
  return user;
}

async function countActiveAdmins(ctx: QueryCtx | MutationCtx) {
  const admins = await ctx.db
    .query("users")
    .withIndex("by_profileKey", (queryBuilder) => queryBuilder.eq("profileKey", "admin"))
    .collect();

  return admins.filter((user) => user.status === "active").length;
}

export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const users = await ctx.db.query("users").collect();

    const sortedUsers = [...users].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );

    return sortedUsers.map((user) => ({
      id: user._id,
      fullName: user.fullName,
      username: user.username,
      initials: user.initials,
      profileKey: user.profileKey,
      profileLabel: adminProfileLabels[user.profileKey],
      status: user.status,
      createdAt: user.createdAt,
      createdByUserId: user.createdByUserId ?? null,
      updatedAt: user.updatedAt ?? null,
      updatedByUserId: user.updatedByUserId ?? null,
      lastLoginAt: user.lastLoginAt ?? null,
      isBootstrapAdmin: user.isBootstrapAdmin ?? false,
    }));
  },
});

export const getUserDetails = query({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);
    const user = await ctx.db.get(args.userId);
    if (!user) {
      throw new ConvexError("User not found.");
    }

    const [createdBy, updatedBy, auditEvents] = await Promise.all([
      user.createdByUserId ? ctx.db.get(user.createdByUserId) : null,
      user.updatedByUserId ? ctx.db.get(user.updatedByUserId) : null,
      ctx.db
        .query("audit_events")
        .withIndex("by_aggregate", (queryBuilder) =>
          queryBuilder.eq("aggregateType", "user").eq("aggregateId", user._id),
        )
        .collect(),
    ]);

    return {
      id: user._id,
      fullName: user.fullName,
      username: user.username,
      email: user.email ?? null,
      phone: user.phone ?? null,
      initials: user.initials,
      profileKey: user.profileKey,
      profileLabel: adminProfileLabels[user.profileKey],
      status: user.status,
      createdAt: user.createdAt,
      createdBy: createdBy
        ? { id: createdBy._id, fullName: createdBy.fullName, username: createdBy.username }
        : null,
      updatedAt: user.updatedAt ?? null,
      updatedBy: updatedBy
        ? { id: updatedBy._id, fullName: updatedBy.fullName, username: updatedBy.username }
        : null,
      lastLoginAt: user.lastLoginAt ?? null,
      isBootstrapAdmin: user.isBootstrapAdmin ?? false,
      auditEvents: auditEvents
        .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
        .slice(0, 25)
        .map((event) => ({
          id: event._id,
          occurredAt: event.occurredAt,
          actorDisplayName: event.actorDisplayName,
          eventType: event.eventType,
          detail: event.detail,
        })),
    };
  },
});

export const getMyProfile = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireViewer(ctx);
    const { firstName, lastName } = splitFullName(user.fullName);

    return {
      id: user._id,
      firstName,
      lastName,
      fullName: user.fullName,
      username: user.username,
      initials: user.initials,
      profileKey: user.profileKey,
      profileLabel: adminProfileLabels[user.profileKey],
      status: user.status,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt ?? null,
      lastLoginAt: user.lastLoginAt ?? null,
    };
  },
});

export const createUser = action({
  args: {
    fullName: v.string(),
    username: v.string(),
    password: v.string(),
    profileKey: profileKeyValidator,
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    id: Id<"users">;
    fullName: string;
    username: string;
    initials: string;
    profileKey: keyof typeof adminProfileLabels;
    profileLabel: string;
    status: string;
    createdAt: string;
  }> => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) {
      throw new ConvexError("Not authenticated.");
    }

    const actor: Doc<"users"> | null = await ctx.runQuery(internal.adminUsers.getUserByIdInternal, {
      userId: actorId,
    });

    if (!actor) {
      throw new ConvexError("Authenticated user not found.");
    }
    if (actor.profileKey !== "admin" || actor.status !== "active") {
      throw new ConvexError("Administrator access is required.");
    }

    const fullName = requireNonEmptyString(args.fullName, "Full name");
    const username = normalizeUsername(requireNonEmptyString(args.username, "Username"));
    const password = args.password;

    if (password.length < 8) {
      throw new ConvexError("Temporary password must be at least 8 characters.");
    }

    const existingUser: Doc<"users"> | null = await ctx.runQuery(
      internal.adminUsers.findUserByUsernameInternal,
      {
        username,
      },
    );
    if (existingUser) {
      throw new ConvexError("That username is already taken.");
    }

    const createdAt = new Date().toISOString();
    const created = await createAccount(ctx, {
      provider: "credentials",
      account: {
        id: username,
        secret: password,
      },
      profile: {
        fullName,
        username,
        passwordHash: undefined,
        status: "active",
        profileKey: args.profileKey,
        initials: initialsForName(fullName),
        createdAt,
        createdByUserId: actor._id,
        updatedAt: undefined,
        updatedByUserId: undefined,
        lastLoginAt: undefined,
        isBootstrapAdmin: false,
        email: username,
        name: fullName,
      },
    });

    await ctx.runMutation(internal.adminUsers.recordUserCreatedInternal, {
      actorUserId: actor._id,
      createdUserId: created.user._id,
    });

    const createdUser = created.user as Doc<"users">;

    return {
      id: createdUser._id,
      fullName: createdUser.fullName,
      username: createdUser.username,
      initials: createdUser.initials,
      profileKey: createdUser.profileKey,
      profileLabel: adminProfileLabels[createdUser.profileKey],
      status: createdUser.status,
      createdAt: createdUser.createdAt,
    };
  },
});

export const updateUserProfile = mutation({
  args: {
    userId: v.id("users"),
    profileKey: profileKeyValidator,
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError("User not found.");
    }

    if (target.profileKey === args.profileKey) {
      return {
        id: target._id,
        profileKey: target.profileKey,
        profileLabel: adminProfileLabels[target.profileKey],
        status: target.status,
      };
    }

    if (
      target.profileKey === "admin" &&
      args.profileKey !== "admin" &&
      target.status === "active"
    ) {
      const activeAdmins = await countActiveAdmins(ctx);
      if (activeAdmins <= 1) {
        throw new ConvexError("You cannot remove the last active administrator.");
      }
    }

    const now = new Date().toISOString();
    await ctx.db.patch(args.userId, {
      profileKey: args.profileKey,
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.profile_changed",
      aggregateType: "user",
      aggregateId: target._id,
      detail: `${target.fullName} profile changed from ${adminProfileLabels[target.profileKey]} to ${adminProfileLabels[args.profileKey]}.`,
      data: {
        userId: target._id,
        previousProfileKey: target.profileKey,
        nextProfileKey: args.profileKey,
      },
      metadata: null,
    });

    return {
      id: target._id,
      profileKey: args.profileKey,
      profileLabel: adminProfileLabels[args.profileKey],
      status: target.status,
    };
  },
});

export const updateUserDisplayName = mutation({
  args: {
    userId: v.id("users"),
    fullName: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireAdminViewer(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw new ConvexError("User not found.");
    }

    const fullName = requireNonEmptyString(args.fullName, "Full name");
    if (fullName === target.fullName) {
      return {
        id: target._id,
        fullName: target.fullName,
        initials: target.initials,
        updatedAt: target.updatedAt ?? null,
      };
    }

    const now = new Date().toISOString();
    const initials = initialsForName(fullName);
    await ctx.db.patch(target._id, {
      fullName,
      name: fullName,
      initials,
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.profile_changed",
      aggregateType: "user",
      aggregateId: target._id,
      detail: `${target.fullName} was renamed to ${fullName}.`,
      data: {
        userId: target._id,
        previousFullName: target.fullName,
        nextFullName: fullName,
      },
      metadata: null,
    });

    return {
      id: target._id,
      fullName,
      initials,
      updatedAt: now,
    };
  },
});

export const updateMyProfile = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireViewer(ctx);
    if (actor.status !== "active") {
      throw new ConvexError("This account is not active.");
    }

    const fullName = buildFullName(args.firstName, args.lastName);
    const { firstName, lastName } = splitFullName(fullName);

    if (fullName === actor.fullName) {
      return {
        id: actor._id,
        firstName,
        lastName,
        fullName,
        initials: actor.initials,
        updatedAt: actor.updatedAt ?? null,
      };
    }

    const now = new Date().toISOString();
    const initials = initialsForName(fullName);

    await ctx.db.patch(actor._id, {
      fullName,
      name: fullName,
      initials,
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: fullName,
      eventType: "user.profile_changed",
      aggregateType: "user",
      aggregateId: actor._id,
      detail: `${actor.fullName} updated their profile details to ${fullName}.`,
      data: {
        userId: actor._id,
        previousFullName: actor.fullName,
        nextFullName: fullName,
      },
      metadata: null,
    });

    return {
      id: actor._id,
      firstName,
      lastName,
      fullName,
      initials,
      updatedAt: now,
    };
  },
});

export const changeMyPassword = action({
  args: {
    currentPassword: v.string(),
    newPassword: v.string(),
  },
  handler: async (ctx, args) => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) {
      throw new ConvexError("Not authenticated.");
    }

    const actor: Doc<"users"> | null = await ctx.runQuery(internal.adminUsers.getUserByIdInternal, {
      userId: actorId,
    });
    if (!actor) {
      throw new ConvexError("Authenticated user not found.");
    }
    if (actor.status !== "active") {
      throw new ConvexError("This account is not active.");
    }

    const currentPassword = requirePassword(args.currentPassword, "Current password");
    const newPassword = requirePassword(args.newPassword, "New password");

    if (currentPassword === newPassword) {
      throw new ConvexError("New password must be different from the current password.");
    }

    try {
      await retrieveAccount(ctx, {
        provider: "credentials",
        account: {
          id: actor.username,
          secret: currentPassword,
        },
      });
    } catch {
      throw new ConvexError("Current password is incorrect.");
    }

    await modifyAccountCredentials(ctx, {
      provider: "credentials",
      account: {
        id: actor.username,
        secret: newPassword,
      },
    });

    const sessionId = await getAuthSessionId(ctx);
    await invalidateSessions(ctx, {
      userId: actor._id,
      except: sessionId ? [sessionId] : undefined,
    });

    await ctx.runMutation(internal.adminUsers.recordPasswordChangedInternal, {
      actorUserId: actor._id,
    });

    return {
      ok: true,
    };
  },
});

export const setUserPassword = action({
  args: {
    userId: v.id("users"),
    newPassword: v.string(),
  },
  handler: async (ctx, args) => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) {
      throw new ConvexError("Not authenticated.");
    }

    const [actor, target]: [Doc<"users"> | null, Doc<"users"> | null] = await Promise.all([
      ctx.runQuery(internal.adminUsers.getUserByIdInternal, { userId: actorId }),
      ctx.runQuery(internal.adminUsers.getUserByIdInternal, { userId: args.userId }),
    ]);

    if (!actor || actor.profileKey !== "admin" || actor.status !== "active") {
      throw new ConvexError("Administrator access is required.");
    }
    if (!target) {
      throw new ConvexError("User not found.");
    }

    const newPassword = requirePassword(args.newPassword, "New password");

    try {
      await modifyAccountCredentials(ctx, {
        provider: "credentials",
        account: {
          id: target.username,
          secret: newPassword,
        },
      });
    } catch {
      throw new ConvexError("Unable to set a password for this user.");
    }

    const sessionId = actor._id === target._id ? await getAuthSessionId(ctx) : null;
    await invalidateSessions(ctx, {
      userId: target._id,
      except: sessionId ? [sessionId] : undefined,
    });

    await ctx.runMutation(internal.adminUsers.recordUserPasswordResetInternal, {
      actorUserId: actor._id,
      targetUserId: target._id,
    });

    return { ok: true };
  },
});

export const deactivateUser = action({
  args: {
    userId: v.id("users"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    id: Id<"users">;
    status: "disabled" | "active" | "invited";
  }> => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) {
      throw new ConvexError("Not authenticated.");
    }

    const actor: Doc<"users"> | null = await ctx.runQuery(internal.adminUsers.getUserByIdInternal, {
      userId: actorId,
    });
    if (!actor) {
      throw new ConvexError("Authenticated user not found.");
    }
    if (actor.profileKey !== "admin" || actor.status !== "active") {
      throw new ConvexError("Administrator access is required.");
    }
    if (actor._id === args.userId) {
      throw new ConvexError("You cannot deactivate your own account.");
    }

    const target: Doc<"users"> | null = await ctx.runQuery(
      internal.adminUsers.getUserByIdInternal,
      {
        userId: args.userId,
      },
    );
    if (!target) {
      throw new ConvexError("User not found.");
    }
    if (target.isBootstrapAdmin) {
      throw new ConvexError("Bootstrap administrator accounts cannot be deactivated.");
    }
    if (target.status === "disabled") {
      return {
        id: target._id,
        status: target.status,
      };
    }
    if (target.profileKey === "admin") {
      const activeAdminCount = await ctx.runQuery(
        internal.adminUsers.countActiveAdminsInternal,
        {},
      );
      if (activeAdminCount <= 1) {
        throw new ConvexError("You cannot deactivate the last active administrator.");
      }
    }

    await ctx.runMutation(internal.adminUsers.deactivateUserInternal, {
      actorUserId: actor._id,
      targetUserId: target._id,
    });
    await invalidateSessions(ctx, {
      userId: target._id,
    });

    return {
      id: target._id,
      status: "disabled" as const,
    };
  },
});

export const deleteUser = action({
  args: {
    userId: v.id("users"),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    id: Id<"users">;
    username: string;
  }> => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) {
      throw new ConvexError("Not authenticated.");
    }

    const [actor, target]: [Doc<"users"> | null, Doc<"users"> | null] = await Promise.all([
      ctx.runQuery(internal.adminUsers.getUserByIdInternal, { userId: actorId }),
      ctx.runQuery(internal.adminUsers.getUserByIdInternal, { userId: args.userId }),
    ]);

    if (!actor || actor.profileKey !== "admin" || actor.status !== "active") {
      throw new ConvexError("Administrator access is required.");
    }
    if (!target) {
      throw new ConvexError("User not found.");
    }
    if (actor._id === target._id) {
      throw new ConvexError("You cannot delete your own account.");
    }
    if (target.isBootstrapAdmin) {
      throw new ConvexError("Bootstrap administrator accounts cannot be deleted.");
    }
    if (target.status !== "disabled") {
      throw new ConvexError("Disable the user before permanently deleting their account.");
    }

    await invalidateSessions(ctx, {
      userId: target._id,
    });
    await ctx.runMutation(internal.adminUsers.deleteUserInternal, {
      actorUserId: actor._id,
      targetUserId: target._id,
    });

    return {
      id: target._id,
      username: target.username,
    };
  },
});

export const getUserByIdInternal = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return ctx.db.get(args.userId);
  },
});

export const findUserByUsernameInternal = internalQuery({
  args: {
    username: v.string(),
  },
  handler: async (ctx, args) => {
    return ctx.db
      .query("users")
      .withIndex("by_username", (queryBuilder) => queryBuilder.eq("username", args.username))
      .unique();
  },
});

export const countActiveAdminsInternal = internalQuery({
  args: {},
  handler: async (ctx) => countActiveAdmins(ctx),
});

export const recordUserCreatedInternal = internalMutation({
  args: {
    actorUserId: v.id("users"),
    createdUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    const createdUser = await ctx.db.get(args.createdUserId);
    if (!actor || !createdUser) {
      return;
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.created",
      aggregateType: "user",
      aggregateId: createdUser._id,
      detail: `${createdUser.fullName} was created with the ${adminProfileLabels[createdUser.profileKey]} profile.`,
      data: {
        userId: createdUser._id,
        username: createdUser.username,
        profileKey: createdUser.profileKey,
      },
      metadata: null,
    });
  },
});

export const deactivateUserInternal = internalMutation({
  args: {
    actorUserId: v.id("users"),
    targetUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    const target = await ctx.db.get(args.targetUserId);
    if (!actor || !target) {
      return;
    }

    const now = new Date().toISOString();
    await ctx.db.patch(args.targetUserId, {
      status: "disabled",
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.disabled",
      aggregateType: "user",
      aggregateId: target._id,
      detail: `${target.fullName} was deactivated.`,
      data: {
        userId: target._id,
        username: target.username,
      },
      metadata: null,
    });
  },
});

export const deleteUserInternal = internalMutation({
  args: {
    actorUserId: v.id("users"),
    targetUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const [actor, target] = await Promise.all([
      ctx.db.get(args.actorUserId),
      ctx.db.get(args.targetUserId),
    ]);
    if (!actor || actor.profileKey !== "admin" || actor.status !== "active") {
      throw new ConvexError("Administrator access is required.");
    }
    if (!target) {
      throw new ConvexError("User not found.");
    }
    if (actor._id === target._id) {
      throw new ConvexError("You cannot delete your own account.");
    }
    if (target.isBootstrapAdmin) {
      throw new ConvexError("Bootstrap administrator accounts cannot be deleted.");
    }
    if (target.status !== "disabled") {
      throw new ConvexError("Disable the user before permanently deleting their account.");
    }

    const authAccounts = await ctx.db
      .query("authAccounts")
      .withIndex("userIdAndProvider", (queryBuilder) => queryBuilder.eq("userId", target._id))
      .collect();
    for (const account of authAccounts) {
      const verificationCodes = await ctx.db
        .query("authVerificationCodes")
        .withIndex("accountId", (queryBuilder) => queryBuilder.eq("accountId", account._id))
        .collect();
      for (const verificationCode of verificationCodes) {
        await ctx.db.delete(verificationCode._id);
      }
      await ctx.db.delete(account._id);
    }

    const rateLimit = await ctx.db
      .query("authRateLimits")
      .withIndex("identifier", (queryBuilder) => queryBuilder.eq("identifier", target.username))
      .unique();
    if (rateLimit) {
      await ctx.db.delete(rateLimit._id);
    }

    const [
      quoteSenderSettings,
      emailSettings,
      calendarConnections,
      calendarOAuthStates,
      forecastPreferences,
      reportsPreferences,
      leadViews,
      dealViews,
    ] = await Promise.all([
      ctx.db
        .query("quote_sender_settings")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("calendar_provider_connections")
        .withIndex("by_user_provider", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("calendar_oauth_states")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("crm_forecast_dashboard_preferences")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("crm_reports_dashboard_preferences")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("crm_lead_views")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
      ctx.db
        .query("crm_deal_views")
        .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", target._id))
        .collect(),
    ]);

    for (const document of [
      ...quoteSenderSettings,
      ...emailSettings,
      ...calendarConnections,
      ...calendarOAuthStates,
      ...forecastPreferences,
      ...reportsPreferences,
      ...leadViews,
      ...dealViews,
    ]) {
      await ctx.db.delete(document._id);
    }

    const now = new Date().toISOString();
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.deleted",
      aggregateType: "user",
      aggregateId: target._id,
      detail: `${target.fullName} was permanently deleted.`,
      data: {
        userId: target._id,
        username: target.username,
        profileKey: target.profileKey,
      },
      metadata: null,
    });

    await ctx.db.delete(target._id);
  },
});

export const recordPasswordChangedInternal = internalMutation({
  args: {
    actorUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor) {
      return;
    }

    const now = new Date().toISOString();
    await ctx.db.patch(actor._id, {
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.profile_changed",
      aggregateType: "user",
      aggregateId: actor._id,
      detail: `${actor.fullName} changed their password.`,
      data: {
        userId: actor._id,
        username: actor.username,
      },
      metadata: null,
    });
  },
});

export const recordUserPasswordResetInternal = internalMutation({
  args: {
    actorUserId: v.id("users"),
    targetUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const [actor, target] = await Promise.all([
      ctx.db.get(args.actorUserId),
      ctx.db.get(args.targetUserId),
    ]);
    if (!actor || !target) {
      return;
    }

    const now = new Date().toISOString();
    await ctx.db.patch(target._id, {
      updatedAt: now,
      updatedByUserId: actor._id,
    });

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "user.password_reset",
      aggregateType: "user",
      aggregateId: target._id,
      detail: `${actor.fullName} set a new password for ${target.fullName}.`,
      data: {
        userId: target._id,
        username: target.username,
      },
      metadata: null,
    });
  },
});
