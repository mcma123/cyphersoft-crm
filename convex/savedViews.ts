import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { canViewAccounts } from "./accountAccess";
import {
  normalizeSavedViewName,
  validateSavedViewConfiguration,
  type SavedViewModule,
} from "./savedViews.lib";
import { canAccessOrganizationManagementModule } from "./organizationManagementAccess";

// Private, per-user saved list views shared by Tasks, Organizations, Contacts, Accounts, and Demos.
// Same contract as leadViews: private, auto-saved configuration, close/reopen tabs, delete view only.

const moduleValidator = v.union(
  v.literal("tasks"),
  v.literal("organizations"),
  v.literal("contacts"),
  v.literal("accounts"),
  v.literal("demos"),
);

const configurationValidator = {
  filters: v.array(v.object({ column: v.string(), value: v.string() })),
  searchText: v.string(),
  displayMode: v.string(),
  visibleColumns: v.array(v.string()),
  pageSize: v.number(),
  options: v.record(v.string(), v.string()),
};

export function canViewSavedViewModule(profileKey: string, module: SavedViewModule) {
  return module === "accounts"
    ? canViewAccounts(profileKey)
    : canAccessOrganizationManagementModule(profileKey, module, "view");
}

export async function requireSavedViewViewer(ctx: QueryCtx | MutationCtx, module: SavedViewModule) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewSavedViewModule(user.profileKey, module)) {
    throw new ConvexError(`You do not have permission to view ${module}.`);
  }
  return user;
}

// For module-owned count queries: the viewer's saved views for one module.
export async function listUserModuleViews(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  module: SavedViewModule,
) {
  return ctx.db
    .query("crm_saved_views")
    .withIndex("by_user_module", (index) => index.eq("userId", userId).eq("module", module))
    .collect();
}

function requireValidConfiguration(configuration: Parameters<typeof validateSavedViewConfiguration>[0]) {
  const result = validateSavedViewConfiguration(configuration);
  if (!result.ok) throw new ConvexError(result.error);
  return result.configuration;
}

function requireName(value: string) {
  const result = normalizeSavedViewName(value);
  if (!result.ok) throw new ConvexError(result.error);
  return result.name;
}

async function requireOwnedView(ctx: MutationCtx, viewId: Id<"crm_saved_views">, userId: Id<"users">) {
  const view = await ctx.db.get(viewId);
  if (!view || view.userId !== userId) throw new ConvexError("View not found.");
  return view;
}

async function requireOwnedViewForMutation(ctx: MutationCtx, viewId: Id<"crm_saved_views">) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const existing = await ctx.db.get(viewId);
  if (!existing || existing.userId !== userId) throw new ConvexError("View not found.");
  const viewer = await requireSavedViewViewer(ctx, existing.module);
  return { viewer, view: await requireOwnedView(ctx, viewId, viewer._id) };
}

async function ensureUniqueName(
  ctx: MutationCtx,
  userId: Id<"users">,
  module: SavedViewModule,
  name: string,
  excludedId?: Id<"crm_saved_views">,
) {
  const normalized = name.toLocaleLowerCase();
  const duplicate = (await listUserModuleViews(ctx, userId, module)).some(
    (view) => view._id !== excludedId && view.name.toLocaleLowerCase() === normalized,
  );
  if (duplicate) throw new ConvexError("You already have a view with this name.");
}

function nextPosition(views: Doc<"crm_saved_views">[]) {
  return views.reduce((maximum, view) => Math.max(maximum, view.position), 0) + 1;
}

export const list = query({
  args: { module: moduleValidator },
  handler: async (ctx, args) => {
    const viewer = await requireSavedViewViewer(ctx, args.module);
    const views = await listUserModuleViews(ctx, viewer._id, args.module);
    return views.sort((left, right) => left.position - right.position || left.name.localeCompare(right.name));
  },
});

export const create = mutation({
  args: { module: moduleValidator, name: v.string(), ...configurationValidator },
  handler: async (ctx, args) => {
    const viewer = await requireSavedViewViewer(ctx, args.module);
    const name = requireName(args.name);
    await ensureUniqueName(ctx, viewer._id, args.module, name);
    const { module, name: _name, ...rawConfiguration } = args;
    const configuration = requireValidConfiguration(rawConfiguration);
    const now = new Date().toISOString();
    const viewId = await ctx.db.insert("crm_saved_views", {
      userId: viewer._id,
      module,
      name,
      ...configuration,
      isOpen: true,
      position: nextPosition(await listUserModuleViews(ctx, viewer._id, module)),
      createdAt: now,
      updatedAt: now,
    });
    return { viewId };
  },
});

export const update = mutation({
  args: { viewId: v.id("crm_saved_views"), ...configurationValidator },
  handler: async (ctx, args) => {
    await requireOwnedViewForMutation(ctx, args.viewId);
    const { viewId, ...rawConfiguration } = args;
    await ctx.db.patch(viewId, {
      ...requireValidConfiguration(rawConfiguration),
      updatedAt: new Date().toISOString(),
    });
    return { viewId };
  },
});

export const rename = mutation({
  args: { viewId: v.id("crm_saved_views"), name: v.string() },
  handler: async (ctx, args) => {
    const { viewer, view } = await requireOwnedViewForMutation(ctx, args.viewId);
    const name = requireName(args.name);
    await ensureUniqueName(ctx, viewer._id, view.module, name, args.viewId);
    await ctx.db.patch(args.viewId, { name, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const setOpen = mutation({
  args: { viewId: v.id("crm_saved_views"), isOpen: v.boolean() },
  handler: async (ctx, args) => {
    const { viewer, view } = await requireOwnedViewForMutation(ctx, args.viewId);
    const position =
      args.isOpen && !view.isOpen
        ? nextPosition(await listUserModuleViews(ctx, viewer._id, view.module))
        : view.position;
    await ctx.db.patch(args.viewId, { isOpen: args.isOpen, position, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const remove = mutation({
  args: { viewId: v.id("crm_saved_views") },
  handler: async (ctx, args) => {
    await requireOwnedViewForMutation(ctx, args.viewId);
    await ctx.db.delete(args.viewId);
    return { viewId: args.viewId };
  },
});
