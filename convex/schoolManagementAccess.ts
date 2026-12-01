import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type SchoolManagementModuleKey =
  | "schools"
  | "school-contacts"
  | "organogram"
  | "contacts"
  | "qualified-leads"
  | "tasks"
  | "demos"
  | "calendar";

type SchoolManagementActionKey = "view" | "create" | "edit" | "delete" | "export" | "assign";

type PermissionMap = Partial<
  Record<SchoolManagementModuleKey, Partial<Record<SchoolManagementActionKey, boolean>>>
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
  schools: { ...RW, assign: true },
  "school-contacts": RW,
  organogram: { view: true },
  contacts: RW,
  "qualified-leads": RW,
  tasks: { ...RW, delete: true },
  demos: RW,
  calendar: { view: true, create: true, edit: true },
};

const schoolManagementPolicies: Record<string, PermissionMap> = {
  sales_only: salesCore,
  sales_plus_development: salesCore,
  product_stock_manager: {
    schools: READ,
  },
  sales_manager: {
    ...salesCore,
    tasks: { ...RW, delete: true, assign: true },
  },
  admin: {
    schools: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "school-contacts": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    organogram: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    contacts: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    "qualified-leads": { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    tasks: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    demos: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
    calendar: { view: true, create: true, edit: true, delete: true, export: true, assign: true },
  },
};

export function canAccessSchoolManagementModule(
  profileKey: string,
  moduleKey: SchoolManagementModuleKey,
  actionKey: SchoolManagementActionKey = "view",
) {
  return schoolManagementPolicies[profileKey]?.[moduleKey]?.[actionKey] === true;
}

async function requireSchoolManagementActor(ctx: QueryCtx | MutationCtx) {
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

export async function requireSchoolManagementAccess(
  ctx: QueryCtx | MutationCtx,
  moduleKey: SchoolManagementModuleKey,
  actionKey: SchoolManagementActionKey = "view",
) {
  const user = await requireSchoolManagementActor(ctx);
  if (!canAccessSchoolManagementModule(user.profileKey, moduleKey, actionKey)) {
    throw new ConvexError(`You do not have permission to ${actionKey} ${moduleKey}.`);
  }
  return user;
}

export function requireSchoolViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "schools", "view");
}

export function requireSchoolEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "schools", "edit");
}

export function requireSchoolAssigner(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "schools", "assign");
}

export function requireSchoolDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "schools", "delete");
}

export function requireContactViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "contacts", "view");
}

export function requireContactEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "contacts", "edit");
}

export function requireContactDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "contacts", "delete");
}

export function requireSchoolContactViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "school-contacts", "view");
}

export function requireSchoolContactEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "school-contacts", "edit");
}

export function requireSchoolContactDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "school-contacts", "delete");
}

export function requireOrganogramViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "organogram", "view");
}

export function requireOrganogramEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "organogram", "edit");
}

export function requireTaskViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "tasks", "view");
}

export function requireTaskCreator(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "tasks", "create");
}

export function requireTaskEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "tasks", "edit");
}

export function requireTaskDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "tasks", "delete");
}

export function requireDemoViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "demos", "view");
}

export function requireDemoEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "demos", "edit");
}

export function requireDemoDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "demos", "delete");
}

export function requireCalendarViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "calendar", "view");
}

export function requireCalendarEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "calendar", "edit");
}

export function requireCalendarDeleter(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "calendar", "delete");
}

export function requireQualifiedLeadViewer(ctx: QueryCtx | MutationCtx) {
  return requireSchoolManagementAccess(ctx, "qualified-leads", "view");
}

export function requireQualifiedLeadEditor(ctx: MutationCtx) {
  return requireSchoolManagementAccess(ctx, "qualified-leads", "edit");
}
