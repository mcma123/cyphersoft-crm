import { getAuthUserId } from "@convex-dev/auth/server";
import { isRecordArchived } from "./recordArchive.lib";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { canViewDeals } from "./dealAccess.lib";
import { countDealsForView } from "./dealViewCounts.lib";
import { isDealSortKey } from "./dealSort.lib";
import { MAX_DEAL_FILTERS } from "./dealFilters.lib";
import { addedRangeResolver } from "./addedPeriod";
import { storedAddedPeriod } from "./addedPeriod.lib";
import { hasInvalidRepeatedFilters, resolveRegion } from "./region.lib";
import { allOrganizationRegions } from "./organizationRegions";

const dealFilterColumnValidator = v.union(
  v.literal("name"),
  v.literal("account"),
  v.literal("region"),
  v.literal("contactName"),
  v.literal("stage"),
  v.literal("status"),
  v.literal("value"),
  v.literal("probability"),
  v.literal("closeDate"),
  v.literal("owner"),
  v.literal("leadSource"),
  v.literal("lastContactedAt"),
  v.literal("lossReason"),
  v.literal("description"),
  v.literal("tag"),
);
const dealFilterValidator = v.object({
  column: dealFilterColumnValidator,
  value: v.string(),
});
const displayModeValidator = v.union(v.literal("table"), v.literal("kanban"));
const configurationValidator = {
  filters: v.array(dealFilterValidator),
  searchText: v.string(),
  displayMode: displayModeValidator,
  visibleColumns: v.array(dealFilterColumnValidator),
  sort: v.optional(
    v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
  ),
  addedPeriod: v.optional(v.string()),
};

type DealViewConfiguration = Pick<
  Doc<"crm_deal_views">,
  "filters" | "searchText" | "displayMode" | "visibleColumns" | "sort" | "addedPeriod"
>;

async function requireDealViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewDeals(user.profileKey)) {
    throw new ConvexError("You do not have access to Deals.");
  }
  return user;
}

function normalizeName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) throw new ConvexError("Enter a name for this deal view.");
  if (name.length > 80) throw new ConvexError("Deal view names cannot exceed 80 characters.");
  return name;
}

function validateConfiguration(configuration: DealViewConfiguration) {
  if (configuration.filters.length > MAX_DEAL_FILTERS) {
    throw new ConvexError(`A deal view cannot contain more than ${MAX_DEAL_FILTERS} filters.`);
  }
  for (const filter of configuration.filters) {
    if (!filter.value.trim()) throw new ConvexError("Deal view filters cannot be empty.");
  }
  // Only Region may repeat (several regions; any matches).
  if (hasInvalidRepeatedFilters(configuration.filters)) {
    throw new ConvexError("A deal view cannot filter the same column more than once.");
  }
  if (configuration.searchText.length > 500) {
    throw new ConvexError("Deal view search text cannot exceed 500 characters.");
  }
  if (configuration.visibleColumns.length === 0) {
    throw new ConvexError("A deal view must show at least one table column.");
  }
  if (new Set(configuration.visibleColumns).size !== configuration.visibleColumns.length) {
    throw new ConvexError("Deal view columns cannot be duplicated.");
  }
  if (configuration.sort && !isDealSortKey(configuration.sort.key)) {
    throw new ConvexError("Deal views cannot sort by that field.");
  }
  return {
    filters: configuration.filters.map((filter) => ({
      column: filter.column,
      value: filter.value.trim(),
    })),
    searchText: configuration.searchText.trim(),
    displayMode: configuration.displayMode,
    visibleColumns: [...configuration.visibleColumns],
    sort: configuration.sort ? { key: configuration.sort.key, dir: configuration.sort.dir } : undefined,
    addedPeriod: storedAddedPeriod(configuration.addedPeriod),
  };
}

async function listUserViews(ctx: MutationCtx, userId: Id<"users">) {
  return ctx.db
    .query("crm_deal_views")
    .withIndex("by_userId", (index) => index.eq("userId", userId))
    .collect();
}

async function requireOwnedView(
  ctx: MutationCtx,
  viewId: Id<"crm_deal_views">,
  userId: Id<"users">,
) {
  const view = await ctx.db.get(viewId);
  if (!view || view.userId !== userId) throw new ConvexError("Deal view not found.");
  return view;
}

async function ensureUniqueName(
  ctx: MutationCtx,
  userId: Id<"users">,
  name: string,
  excludedId?: Id<"crm_deal_views">,
) {
  const normalized = name.toLocaleLowerCase();
  const duplicate = (await listUserViews(ctx, userId)).some(
    (view) => view._id !== excludedId && view.name.toLocaleLowerCase() === normalized,
  );
  if (duplicate) throw new ConvexError("You already have a deal view with this name.");
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireDealViewer(ctx);
    const views = await ctx.db
      .query("crm_deal_views")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .collect();
    return views.sort(
      (left, right) => left.position - right.position || left.name.localeCompare(right.name),
    );
  },
});

export const getCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireDealViewer(ctx);
    const [views, deals, rangeFor] = await Promise.all([
      ctx.db
        .query("crm_deal_views")
        .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
        .collect(),
      ctx.db
        .query("crm_deals")
        .collect()
        .then((rows) => rows.filter((deal) => !isRecordArchived(deal))),
      addedRangeResolver(ctx),
    ]);

    // Region lives on the linked lead / organization; attach it only when a view filters by it.
    let countable: Array<(typeof deals)[number] & { region?: string }> = deals;
    if (views.some((view) => view.filters.some((filter) => filter.column === "region"))) {
      const [leads, organizationRegions] = await Promise.all([
        ctx.db.query("crm_leads").collect(),
        allOrganizationRegions(ctx),
      ]);
      const leadById = new Map(leads.map((lead) => [String(lead._id), lead]));
      countable = deals.map((deal) => {
        const lead = deal.sourceLeadId ? leadById.get(String(deal.sourceLeadId)) : undefined;
        const organizationId = deal.organizationId ?? lead?.organizationId;
        return {
          ...deal,
          region: resolveRegion(lead?.state, organizationId ? organizationRegions.get(String(organizationId)) : undefined),
        };
      });
    }

    return {
      totalDeals: countDealsForView(deals, [], ""),
      views: views.map((view) => ({
        viewId: view._id,
        totalDeals: countDealsForView(countable, view.filters, view.searchText, rangeFor(view.addedPeriod)),
      })),
    };
  },
});

export const create = mutation({
  args: { name: v.string(), ...configurationValidator },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    const name = normalizeName(args.name);
    await ensureUniqueName(ctx, viewer._id, name);
    const configuration = validateConfiguration(args);
    const existing = await listUserViews(ctx, viewer._id);
    const position = existing.reduce((maximum, view) => Math.max(maximum, view.position), 0) + 1;
    const now = new Date().toISOString();
    const viewId = await ctx.db.insert("crm_deal_views", {
      userId: viewer._id,
      name,
      ...configuration,
      isOpen: true,
      position,
      createdAt: now,
      updatedAt: now,
    });
    return { viewId };
  },
});

export const update = mutation({
  args: { viewId: v.id("crm_deal_views"), ...configurationValidator },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    const configuration = validateConfiguration(args);
    await ctx.db.patch(args.viewId, { ...configuration, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const rename = mutation({
  args: { viewId: v.id("crm_deal_views"), name: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    const name = normalizeName(args.name);
    await ensureUniqueName(ctx, viewer._id, name, args.viewId);
    await ctx.db.patch(args.viewId, { name, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const setOpen = mutation({
  args: { viewId: v.id("crm_deal_views"), isOpen: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    const view = await requireOwnedView(ctx, args.viewId, viewer._id);
    let position = view.position;
    if (args.isOpen && !view.isOpen) {
      const views = await listUserViews(ctx, viewer._id);
      position = views.reduce((maximum, item) => Math.max(maximum, item.position), 0) + 1;
    }
    await ctx.db.patch(args.viewId, {
      isOpen: args.isOpen,
      position,
      updatedAt: new Date().toISOString(),
    });
    return { viewId: args.viewId };
  },
});

export const remove = mutation({
  args: { viewId: v.id("crm_deal_views") },
  handler: async (ctx, args) => {
    const viewer = await requireDealViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    await ctx.db.delete(args.viewId);
    return { viewId: args.viewId };
  },
});
