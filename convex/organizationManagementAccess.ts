import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

import {
  canAccessOrganizationManagementModule,
  type OrganizationManagementActionKey,
  type OrganizationManagementModuleKey,
} from "./organizationManagementPolicy.lib.ts";

export { canAccessOrganizationManagementModule };

async function requireOrganizationManagementActor(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  return user;
}

export async function requireOrganizationManagementAccess(
  ctx: QueryCtx | MutationCtx,
  moduleKey: OrganizationManagementModuleKey,
  actionKey: OrganizationManagementActionKey = "view",
) {
  const user = await requireOrganizationManagementActor(ctx);
  if (!canAccessOrganizationManagementModule(user.profileKey, moduleKey, actionKey)) {
    throw new ConvexError(`You do not have permission to ${actionKey} ${moduleKey}.`);
  }
  return user;
}

export function requireOrganizationViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organizations", "view");
}

export function requireOrganizationEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organizations", "edit");
}

export function requireOrganizationAssigner(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organizations", "assign");
}

export function requireOrganizationDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organizations", "delete");
}

export function requireContactViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "contacts", "view");
}

export function requireContactEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "contacts", "edit");
}

export function requireContactDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "contacts", "delete");
}

export function requireOrganizationContactViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organization-contacts", "view");
}

export function requireOrganizationContactEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organization-contacts", "edit");
}

export function requireOrganizationContactDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organization-contacts", "delete");
}

export function requireOrganogramViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organogram", "view");
}

export function requireOrganogramEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "organogram", "edit");
}

export function requireTaskViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "tasks", "view");
}

export function requireTaskCreator(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "tasks", "create");
}

export function requireTaskEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "tasks", "edit");
}

export function requireTaskDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "tasks", "delete");
}

/**
 * The same check as requireOrganizationManagementAccess for a server-derived user id, for background
 * work (scheduled actions, AI assistant tools) where the signed-in session is not available.
 */
export async function requireOrganizationManagementAccessByUserId(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  moduleKey: OrganizationManagementModuleKey,
  actionKey: OrganizationManagementActionKey = "view",
) {
  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }
  if (!canAccessOrganizationManagementModule(user.profileKey, moduleKey, actionKey)) {
    throw new ConvexError(`You do not have permission to ${actionKey} ${moduleKey}.`);
  }
  return user;
}

export function requireTaskCreatorByUserId(ctx: MutationCtx, userId: Id<"users">) {
  return requireOrganizationManagementAccessByUserId(ctx, userId, "tasks", "create");
}

export function requireDemoViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "demos", "view");
}

export function requireDemoEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "demos", "edit");
}

export function requireDemoDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "demos", "delete");
}

export function requireCalendarViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "calendar", "view");
}

export function requireCalendarEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "calendar", "edit");
}

export function requireCalendarDeleter(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "calendar", "delete");
}

export function requireQualifiedLeadViewer(ctx: QueryCtx | MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "qualified-leads", "view");
}

export function requireQualifiedLeadEditor(ctx: MutationCtx) {
  return requireOrganizationManagementAccess(ctx, "qualified-leads", "edit");
}
