import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireQualifiedLeadViewer } from "./organizationManagementAccess";
import { countLeadsForView } from "./leadViewCounts.lib";
import { hasProbabilityFilter, leadProbabilityMap } from "./leadProbability.lib";
import { hasNextFollowUpFilter, hasTagFilter, leadNextFollowUpMap, leadTaskTagsMap } from "./leadFollowUp.lib";
import { effectiveLeadSortKey, LEAD_SORT_OPTIONS } from "./leadSort.lib";
import { DEFAULT_LIST_SORT, normalizeListSort, sameListSort } from "./listSort.lib";
import { addedRangeResolver } from "./addedPeriod";
import { hasRegionFilter } from "./region.lib";
import { hasEmailFollowUpFilter } from "./leadEmailFollowUp.lib";
import { hasWhatsAppFollowUpFilter } from "./leadWhatsAppFollowUp.lib";
import { loadLeadEmailFollowUps, loadLeadWhatsAppFollowUps } from "./leads";
import { loadOrganizationRegions } from "./organizationRegions";
import { hasInvalidRepeatedFilters } from "./region.lib";
import { isRecordInPeriod, periodFieldForSort, storedAddedPeriod } from "./addedPeriod.lib";

const leadFilterColumnValidator = v.union(
  v.literal("leadOwner"),
  v.literal("firstName"),
  v.literal("lastName"),
  v.literal("contactName"),
  v.literal("company"),
  v.literal("title"),
  v.literal("phone"),
  v.literal("mobile"),
  v.literal("email"),
  v.literal("notes"),
  v.literal("leadSource"),
  v.literal("leadStatus"),
  v.literal("industry"),
  v.literal("annualRevenue"),
  v.literal("rating"),
  v.literal("description"),
  v.literal("firstContactDate"),
  v.literal("lastContactDate"),
  v.literal("numberOfTimesContacted"),
  v.literal("organizationType"),
  v.literal("dataSource"),
  v.literal("leadConversionTime"),
  v.literal("overallSalesDuration"),
  v.literal("lossReason"),
  v.literal("tag"),
  v.literal("productInterested"),
  v.literal("emailFollowUp"),
  v.literal("whatsAppFollowUp"),
  v.literal("receivedAt"),
  v.literal("probability"),
  v.literal("nextFollowUp"),
  // The lead's Region (state), else its linked organization's region (region.lib.ts).
  v.literal("region"),
);
const leadFilterValidator = v.object({
  column: leadFilterColumnValidator,
  value: v.string(),
  operator: v.optional(v.literal("isBlank")),
});
const displayModeValidator = v.union(v.literal("table"), v.literal("kanban"));
const pageSizeValidator = v.union(v.literal(30), v.literal(50), v.literal(100));
const configurationValidator = {
  filters: v.array(leadFilterValidator),
  searchText: v.string(),
  displayMode: displayModeValidator,
  visibleColumns: v.array(leadFilterColumnValidator),
  pageSize: pageSizeValidator,
  sort: v.optional(
    v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) }),
  ),
  addedPeriod: v.optional(v.string()),
};

type LeadViewConfiguration = Pick<
  Doc<"crm_lead_views">,
  "filters" | "searchText" | "displayMode" | "visibleColumns" | "pageSize" | "sort" | "addedPeriod"
>;

// Unknown sort keys are dropped so the view falls back to the default (Recently updated).
function normalizeViewSort(value: LeadViewConfiguration["sort"]) {
  if (!value) return undefined;
  const sort = normalizeListSort(value, LEAD_SORT_OPTIONS, DEFAULT_LIST_SORT);
  return sameListSort(sort, DEFAULT_LIST_SORT) ? undefined : sort;
}

function normalizeName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) throw new ConvexError("Enter a name for this lead view.");
  if (name.length > 80) throw new ConvexError("Lead view names cannot exceed 80 characters.");
  return name;
}

function validateConfiguration(configuration: LeadViewConfiguration) {
  if (configuration.filters.length > 25) {
    throw new ConvexError("A lead view cannot contain more than 25 filters.");
  }
  for (const filter of configuration.filters) {
    if (filter.operator === "isBlank" ? filter.value !== "" : !filter.value.trim() || filter.column === "notes") {
      throw new ConvexError("Lead view filters need a valid value.");
    }
  }
  // Only Region may repeat (several regions; any matches).
  if (hasInvalidRepeatedFilters(configuration.filters)) {
    throw new ConvexError("A lead view cannot filter the same column more than once.");
  }
  if (configuration.searchText.length > 500) {
    throw new ConvexError("Lead view search text cannot exceed 500 characters.");
  }
  if (configuration.visibleColumns.length === 0) {
    throw new ConvexError("A lead view must show at least one table column.");
  }
  if (new Set(configuration.visibleColumns).size !== configuration.visibleColumns.length) {
    throw new ConvexError("Lead view columns cannot be duplicated.");
  }
  if (configuration.visibleColumns.includes("notes")) {
    throw new ConvexError("Lead notes can only be used as a filter.");
  }
  return {
    filters: configuration.filters.map((filter) => ({
      column: filter.column,
      value: filter.operator === "isBlank" ? "" : filter.value.trim(),
      ...(filter.operator === "isBlank" ? { operator: "isBlank" as const } : {}),
    })),
    searchText: configuration.searchText.trim(),
    displayMode: configuration.displayMode,
    visibleColumns: [...configuration.visibleColumns],
    pageSize: configuration.pageSize,
    sort: normalizeViewSort(configuration.sort),
    addedPeriod: storedAddedPeriod(configuration.addedPeriod),
  };
}

async function listUserViews(ctx: MutationCtx, userId: Id<"users">) {
  return ctx.db
    .query("crm_lead_views")
    .withIndex("by_userId", (index) => index.eq("userId", userId))
    .collect();
}

async function requireOwnedView(
  ctx: MutationCtx,
  viewId: Id<"crm_lead_views">,
  userId: Id<"users">,
) {
  const view = await ctx.db.get(viewId);
  if (!view || view.userId !== userId) {
    throw new ConvexError("Lead view not found.");
  }
  return view;
}

async function ensureUniqueName(
  ctx: MutationCtx,
  userId: Id<"users">,
  name: string,
  excludedId?: Id<"crm_lead_views">,
) {
  const normalized = name.toLocaleLowerCase();
  const duplicate = (await listUserViews(ctx, userId)).some(
    (view) => view._id !== excludedId && view.name.toLocaleLowerCase() === normalized,
  );
  if (duplicate) throw new ConvexError("You already have a lead view with this name.");
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
    const views = await ctx.db
      .query("crm_lead_views")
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
    const viewer = await requireQualifiedLeadViewer(ctx);
    const [views, leads, rangeFor] = await Promise.all([
      ctx.db
        .query("crm_lead_views")
        .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
        .collect(),
      ctx.db.query("crm_leads").collect(),
      addedRangeResolver(ctx),
    ]);
    // Probability and next follow-up live on other records, so attach them only when a view needs them.
    const needsProbability = views.some((view) => hasProbabilityFilter(view.filters));
    const needsFollowUp = views.some((view) => hasNextFollowUpFilter(view.filters));
    // Tag also matches tags on the lead's tasks (follow-up batches).
    const needsTaskTags = views.some((view) => hasTagFilter(view.filters));
    const needsRegion = views.some((view) => hasRegionFilter(view.filters));
    const needsEmailFollowUp = views.some((view) => hasEmailFollowUpFilter(view.filters));
    const needsWhatsAppFollowUp = views.some((view) => hasWhatsAppFollowUpFilter(view.filters));
    let countable: Array<
      Doc<"crm_leads"> & {
        probability?: number;
        nextFollowUp?: string;
        followUpTags?: string[];
        organizationRegion?: string;
        emailFollowUp?: string;
        whatsAppFollowUp?: string;
      }
    > = leads;
    if (needsProbability || needsFollowUp || needsTaskTags || needsRegion || needsEmailFollowUp || needsWhatsAppFollowUp) {
      const organizationRegions = needsRegion
        ? await loadOrganizationRegions(ctx, leads.map((lead) => lead.organizationId))
        : null;
      const probabilities = needsProbability
        ? leadProbabilityMap(leads, await ctx.db.query("crm_deals").collect())
        : null;
      const leadTasks =
        needsFollowUp || needsTaskTags
          ? await ctx.db
              .query("crm_tasks")
              .withIndex("by_linkedEntity", (index) => index.eq("linkedEntityType", "lead"))
              .collect()
          : [];
      const followUps = needsFollowUp ? leadNextFollowUpMap(leadTasks) : null;
      const taskTags = needsTaskTags ? leadTaskTagsMap(leadTasks) : null;
      const emailFollowUps = needsEmailFollowUp
        ? await loadLeadEmailFollowUps(ctx, leads, probabilities ?? undefined)
        : null;
      const whatsAppFollowUps = needsWhatsAppFollowUp
        ? await loadLeadWhatsAppFollowUps(ctx, leads, probabilities ?? undefined)
        : null;
      countable = leads.map((lead) => ({
        ...lead,
        probability: probabilities?.get(String(lead._id)),
        nextFollowUp: followUps?.get(String(lead._id)),
        followUpTags: taskTags?.get(String(lead._id)),
        organizationRegion: lead.organizationId ? organizationRegions?.get(String(lead.organizationId)) : undefined,
        emailFollowUp: emailFollowUps?.get(String(lead._id)),
        whatsAppFollowUp: whatsAppFollowUps?.get(String(lead._id)),
      }));
    }

    return {
      totalLeads: leads.length,
      views: views.map((view) => ({
        viewId: view._id,
        totalLeads: countLeadsForView(countable, view.filters, view.searchText, (lead) =>
          isRecordInPeriod(lead, periodFieldForSort(effectiveLeadSortKey(view.sort)), rangeFor(view.addedPeriod)),
        ),
      })),
    };
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    ...configurationValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
    const name = normalizeName(args.name);
    await ensureUniqueName(ctx, viewer._id, name);
    const configuration = validateConfiguration(args);
    const existing = await listUserViews(ctx, viewer._id);
    const position = existing.reduce((maximum, view) => Math.max(maximum, view.position), 0) + 1;
    const now = new Date().toISOString();
    const viewId = await ctx.db.insert("crm_lead_views", {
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
  args: {
    viewId: v.id("crm_lead_views"),
    ...configurationValidator,
  },
  handler: async (ctx, args) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    const configuration = validateConfiguration(args);
    await ctx.db.patch(args.viewId, { ...configuration, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const rename = mutation({
  args: { viewId: v.id("crm_lead_views"), name: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    const name = normalizeName(args.name);
    await ensureUniqueName(ctx, viewer._id, name, args.viewId);
    await ctx.db.patch(args.viewId, { name, updatedAt: new Date().toISOString() });
    return { viewId: args.viewId };
  },
});

export const setOpen = mutation({
  args: { viewId: v.id("crm_lead_views"), isOpen: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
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
  args: { viewId: v.id("crm_lead_views") },
  handler: async (ctx, args) => {
    const viewer = await requireQualifiedLeadViewer(ctx);
    await requireOwnedView(ctx, args.viewId, viewer._id);
    await ctx.db.delete(args.viewId);
    return { viewId: args.viewId };
  },
});
