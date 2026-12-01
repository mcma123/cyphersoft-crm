import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type OrganizationManagementModuleKey =
  | "organizations"
  | "organization-contacts"
  | "organogram"
  | "contacts"
  | "qualified-leads"
  | "tasks"
  | "demos"
  | "calendar";

type OrganizationManagementActionKey = "view" | "create" | "edit" | "delete" | "export" | "assign";

type PermissionMap = Partial<
  Record<OrganizationManagementModuleKey, Partial<Record<OrganizationManagementActionKey, boolean>>>
>;

const READ = {
  view: true,
  export: true,
} as const;

const RW = {
  view: true,
  create: true,
  edit: true,
  export: true,
} as const;

const salesCore: PermissionMap = {
  organizations: { ...RW, assign: true },
  "organization-contacts": RW,
  organogram: { view: true },
  contacts: RW,
  "qualified-leads": RW,
  tasks: { ...RW, delete: true },
  demos: RW,
  calendar: { view: true, create: true, edit: true },
};

const organizationManagementPolicies: Record<string, PermissionMap> = {
  sales_only: salesCore,
  sales_plus_development: salesCore,
  product_stock_manager: {
    organizations: READ,
  },
  sales_manager: {
    ...salesCore,
    tasks: { ...RW, delete: true, assign: true },
  },
  admin: {
    organizations: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "organization-contacts": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    organogram: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    contacts: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "qualified-leads": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    tasks: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    demos: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    calendar: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
  },
};

export function canAccessOrganizationManagementModule(
  profileKey: string,
  moduleKey: OrganizationManagementModuleKey,
  actionKey: OrganizationManagementActionKey = "view",
) {
  return organizationManagementPolicies[profileKey]?.[moduleKey]?.[actionKey] === true;
}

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
