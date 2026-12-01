import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { canWriteDeals } from "./dealAccess.lib";
import { canAssignLeads } from "./leadOwnership.lib";
import { leadProductInterests } from "./leadProductInterest.lib";
import {
  DROPDOWN_FIELDS,
  DROPDOWN_FIELD_DEFS,
  MAX_DROPDOWN_OPTIONS_PER_FIELD,
  isLockedOption,
  normalizeOptionName,
  optionKey,
  type DropdownField,
} from "./dropdownOptions.lib";

// User-managed dropdown options (Settings > Dropdown fields). Every active user may read a list;
// admins and sales managers add, rename, reorder, and delete options. Leads/Deals editors may also
// add Tag and Product Interested options inline. Renames and replacements rewrite the stored value on every record and
// saved-view filter that uses it, so lists, filters, and reports keep matching.

const dropdownFieldValidator = v.union(...DROPDOWN_FIELDS.map((field) => v.literal(field)));
const MANAGER_PROFILES = new Set(["admin", "sales_manager"]);

export function canManageDropdowns(profileKey: string) {
  return MANAGER_PROFILES.has(profileKey);
}

async function requireActiveUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

async function requireDropdownManager(ctx: QueryCtx | MutationCtx) {
  const user = await requireActiveUser(ctx);
  if (!canManageDropdowns(user.profileKey)) {
    throw new ConvexError("Only administrators and sales managers can manage dropdown fields.");
  }
  return user;
}

async function storedRows(ctx: QueryCtx | MutationCtx, field: DropdownField) {
  return ctx.db
    .query("crm_dropdown_options")
    .withIndex("by_field_position", (q) => q.eq("field", field))
    .collect();
}

/** The field's current options in display order (its registry defaults until it has stored rows). */
export async function loadOptions(ctx: QueryCtx | MutationCtx, field: DropdownField) {
  const rows = await storedRows(ctx, field);
  return rows.length ? rows.map((row) => row.name) : [...DROPDOWN_FIELD_DEFS[field].defaults];
}

/** Names of Active products in the Products catalogue, in name order. */
export async function loadCatalogueProductNames(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("crm_products").collect())
    .filter((product) => product.status === "Active" && product.name.trim())
    .map((product) => product.name.replace(/\s+/g, " ").trim())
    .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
}

/**
 * Product Interested choices: the managed list (Settings > Dropdown fields, plus options added
 * inline), then every Active catalogue product not already listed (case/spacing-insensitive).
 */
export async function loadProductInterestOptions(ctx: QueryCtx | MutationCtx) {
  const managed = await loadOptions(ctx, "productInterested");
  const seen = new Set(managed.map(optionKey));
  const result = [...managed];
  for (const name of await loadCatalogueProductNames(ctx)) {
    const key = optionKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

// Stores the registry defaults the first time a field is changed so later edits have rows to work on.
async function seededRows(ctx: MutationCtx, field: DropdownField, actorUserId?: Id<"users">) {
  const rows = await storedRows(ctx, field);
  if (rows.length) return rows;
  const now = new Date().toISOString();
  for (const [position, name] of DROPDOWN_FIELD_DEFS[field].defaults.entries()) {
    await ctx.db.insert("crm_dropdown_options", {
      field,
      name,
      nameKey: optionKey(name),
      position,
      createdAt: now,
      updatedAt: now,
      createdByUserId: actorUserId,
    });
  }
  return storedRows(ctx, field);
}

/** Adds the option unless one with the same name exists; returns the stored spelling. */
export async function ensureOption(
  ctx: MutationCtx,
  field: DropdownField,
  value: string,
  actorUserId?: Id<"users">,
) {
  const name = normalizeOptionName(value);
  if (!name) throw new ConvexError("Enter an option name.");
  const rows = await seededRows(ctx, field, actorUserId);
  const existing = rows.find((row) => row.nameKey === optionKey(name));
  if (existing) return { name: existing.name, created: false };
  if (rows.length >= MAX_DROPDOWN_OPTIONS_PER_FIELD) {
    throw new ConvexError(`A dropdown can have at most ${MAX_DROPDOWN_OPTIONS_PER_FIELD} options.`);
  }
  const now = new Date().toISOString();
  await ctx.db.insert("crm_dropdown_options", {
    field,
    name,
    nameKey: optionKey(name),
    position: rows.reduce((max, row) => Math.max(max, row.position), -1) + 1,
    createdAt: now,
    updatedAt: now,
    createdByUserId: actorUserId,
  });
  return { name, created: true };
}

async function findRow(ctx: MutationCtx, field: DropdownField, name: string, actorUserId: Id<"users">) {
  const rows = await seededRows(ctx, field, actorUserId);
  const row = rows.find((item) => item.nameKey === optionKey(name));
  if (!row) throw new ConvexError("That option no longer exists.");
  return { row, rows };
}

// ---- record rewrites -------------------------------------------------------------------------

type Rewrite = { fromKey: string; to: string };

const VIEW_COLUMNS: Record<
  DropdownField,
  { leadViews?: string; dealViews?: string; savedViews?: { module: "organizations" | "tasks"; column: string } }
> = {
  // Tasks carry the same tag (follow-up batches), so their saved-view Tag filters follow too.
  tag: { leadViews: "tag", dealViews: "tag", savedViews: { module: "tasks", column: "tag" } },
  leadSource: { leadViews: "leadSource", dealViews: "leadSource" },
  lossReason: { leadViews: "lossReason", dealViews: "lossReason" },
  organizationIndustry: { savedViews: { module: "organizations", column: "industry" } },
  organizationEmployeeBand: { savedViews: { module: "organizations", column: "employeeBand" } },
  productCategory: {},
  productInterested: { leadViews: "productInterested" },
};

const matches = (value: string | undefined, rewrite: Rewrite) => Boolean(value) && optionKey(value) === rewrite.fromKey;

function rewriteFilters<T extends { column: string; value: string }>(filters: T[], column: string, rewrite: Rewrite) {
  let changed = false;
  const next = filters.map((filter) => {
    if (filter.column !== column || !matches(filter.value, rewrite) || filter.value === rewrite.to) return filter;
    changed = true;
    return { ...filter, value: rewrite.to };
  });
  return changed ? next : null;
}

/** Rewrites every stored value equal to the option (case/spacing-insensitive); returns records changed. */
async function rewriteRecords(ctx: MutationCtx, field: DropdownField, rewrite: Rewrite) {
  let changed = 0;
  const now = new Date().toISOString();
  if (field === "tag" || field === "leadSource" || field === "lossReason") {
    for (const lead of await ctx.db.query("crm_leads").collect()) {
      const patch: Partial<Doc<"crm_leads">> = {};
      if (field === "tag" && matches(lead.tag, rewrite)) patch.tag = rewrite.to;
      if (field === "lossReason" && matches(lead.lossReason, rewrite)) patch.lossReason = rewrite.to;
      if (field === "leadSource") {
        if (matches(lead.source, rewrite)) patch.source = rewrite.to;
        if (matches(lead.leadSource, rewrite)) patch.leadSource = rewrite.to;
      }
      if (!Object.entries(patch).some(([key, value]) => lead[key as keyof typeof lead] !== value)) continue;
      changed++;
      await ctx.db.patch(lead._id, patch);
    }
    for (const deal of await ctx.db.query("crm_deals").collect()) {
      const key = field === "tag" ? "tag" : field === "lossReason" ? "lossReason" : "leadSource";
      const current = deal[key];
      if (!matches(current, rewrite) || current === rewrite.to) continue;
      changed++;
      await ctx.db.patch(deal._id, { [key]: rewrite.to });
    }
  }
  if (field === "tag") {
    for (const task of await ctx.db.query("crm_tasks").collect()) {
      if (!matches(task.tag, rewrite) || task.tag === rewrite.to) continue;
      changed++;
      await ctx.db.patch(task._id, { tag: rewrite.to });
    }
  }
  if (field === "organizationIndustry" || field === "organizationEmployeeBand") {
    const key = field === "organizationIndustry" ? "industry" : "employeeBand";
    for (const organization of await ctx.db.query("crm_organizations").collect()) {
      if (!matches(organization[key], rewrite) || organization[key] === rewrite.to) continue;
      changed++;
      await ctx.db.patch(organization._id, { [key]: rewrite.to, updatedAt: now });
    }
  }
  if (field === "productInterested") {
    for (const lead of await ctx.db.query("crm_leads").collect()) {
      const patch: Partial<Doc<"crm_leads">> = {};
      if (matches(lead.productInterested, rewrite) && lead.productInterested !== rewrite.to) {
        patch.productInterested = rewrite.to;
      }
      if (lead.productsInterested?.some((name) => matches(name, rewrite) && name !== rewrite.to)) {
        // Renamed in place; a rename onto a product the lead already has collapses to one entry.
        patch.productsInterested = leadProductInterests({
          productsInterested: lead.productsInterested.map((name) => (matches(name, rewrite) ? rewrite.to : name)),
        });
      }
      if (!Object.keys(patch).length) continue;
      changed++;
      await ctx.db.patch(lead._id, patch);
    }
  }
  if (field === "productCategory") {
    for (const product of await ctx.db.query("crm_products").collect()) {
      if (!matches(product.category, rewrite) || product.category === rewrite.to) continue;
      changed++;
      await ctx.db.patch(product._id, { category: rewrite.to });
    }
  }

  const columns = VIEW_COLUMNS[field];
  let viewsChanged = 0;
  if (columns.leadViews) {
    for (const view of await ctx.db.query("crm_lead_views").collect()) {
      const filters = rewriteFilters(view.filters, columns.leadViews, rewrite);
      if (!filters) continue;
      viewsChanged++;
      await ctx.db.patch(view._id, { filters });
    }
  }
  if (columns.dealViews) {
    for (const view of await ctx.db.query("crm_deal_views").collect()) {
      const filters = rewriteFilters(view.filters, columns.dealViews, rewrite);
      if (!filters) continue;
      viewsChanged++;
      await ctx.db.patch(view._id, { filters });
    }
  }
  if (columns.savedViews) {
    for (const view of await ctx.db.query("crm_saved_views").collect()) {
      if (view.module !== columns.savedViews.module) continue;
      const filters = rewriteFilters(view.filters, columns.savedViews.column, rewrite);
      if (!filters) continue;
      viewsChanged++;
      await ctx.db.patch(view._id, { filters });
    }
  }
  return { recordsChanged: changed, viewsChanged };
}

/** Per-field usage: optionKey -> number of records holding that value. */
async function usageCounts(ctx: QueryCtx) {
  const counts = Object.fromEntries(DROPDOWN_FIELDS.map((field) => [field, new Map<string, number>()])) as Record<
    DropdownField,
    Map<string, number>
  >;
  const add = (field: DropdownField, value: string | undefined) => {
    const key = optionKey(value);
    if (key) counts[field].set(key, (counts[field].get(key) ?? 0) + 1);
  };
  for (const lead of await ctx.db.query("crm_leads").collect()) {
    add("tag", lead.tag);
    add("leadSource", lead.leadSource ?? lead.source);
    add("lossReason", lead.lossReason);
    for (const product of leadProductInterests(lead)) add("productInterested", product);
  }
  for (const deal of await ctx.db.query("crm_deals").collect()) {
    add("tag", deal.tag);
    add("leadSource", deal.leadSource);
    add("lossReason", deal.lossReason);
  }
  for (const task of await ctx.db.query("crm_tasks").collect()) add("tag", task.tag);
  for (const organization of await ctx.db.query("crm_organizations").collect()) {
    add("organizationIndustry", organization.industry);
    add("organizationEmployeeBand", organization.employeeBand);
  }
  for (const product of await ctx.db.query("crm_products").collect()) add("productCategory", product.category);
  return counts;
}

async function audit(
  ctx: MutationCtx,
  actor: Doc<"users">,
  field: DropdownField,
  detail: string,
  data: Record<string, unknown>,
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "settings.dropdown_options_updated",
    aggregateType: "settings",
    aggregateId: `dropdown:${field}`,
    detail,
    data: { field, ...data },
  });
}

// ---- public API ------------------------------------------------------------------------------

export const listOptions = query({
  args: { field: dropdownFieldValidator },
  handler: async (ctx, args) => {
    await requireActiveUser(ctx);
    return loadOptions(ctx, args.field);
  },
});

/** Product Interested choices for the lead pop-up: managed list + Active catalogue products. */
export const listProductInterestOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireActiveUser(ctx);
    return loadProductInterestOptions(ctx);
  },
});

export const getDropdownSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireDropdownManager(ctx);
    const counts = await usageCounts(ctx);
    const fields = [];
    for (const field of DROPDOWN_FIELDS) {
      const def = DROPDOWN_FIELD_DEFS[field];
      const options = await loadOptions(ctx, field);
      const listed = new Set(options.map(optionKey));
      // Catalogue products are offered as Product Interested options too, so they are not "unlisted".
      if (field === "productInterested") for (const name of await loadCatalogueProductNames(ctx)) listed.add(optionKey(name));
      let unlisted = 0;
      for (const [key, count] of counts[field]) if (!listed.has(key)) unlisted += count;
      fields.push({
        field,
        label: def.label,
        modules: def.modules,
        description: def.description,
        options: options.map((name) => ({
          name,
          locked: isLockedOption(field, name),
          usage: counts[field].get(optionKey(name)) ?? 0,
        })),
        unlistedUsage: unlisted,
      });
    }
    return fields;
  },
});

export const addOption = mutation({
  args: { field: dropdownFieldValidator, name: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireActiveUser(ctx);
    const inlineTag = args.field === "tag" && (canAssignLeads(actor.profileKey) || canWriteDeals(actor.profileKey));
    // Lead editors add products from the lead's Product Interested field (e.g. "Customised App").
    const inlineProduct = args.field === "productInterested" && canAssignLeads(actor.profileKey);
    if (!canManageDropdowns(actor.profileKey) && !inlineTag && !inlineProduct) {
      throw new ConvexError("Only administrators and sales managers can manage dropdown fields.");
    }
    const result = await ensureOption(ctx, args.field, args.name, actor._id);
    if (result.created) {
      await audit(ctx, actor, args.field, `Added "${result.name}" to ${DROPDOWN_FIELD_DEFS[args.field].label}.`, {
        added: result.name,
      });
    }
    return result.name;
  },
});

export const renameOption = mutation({
  args: { field: dropdownFieldValidator, from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireDropdownManager(ctx);
    const { row, rows } = await findRow(ctx, args.field, args.from, actor._id);
    if (isLockedOption(args.field, row.name)) throw new ConvexError(`"${row.name}" is used by the system and can't be renamed.`);
    const to = normalizeOptionName(args.to);
    if (!to) throw new ConvexError("Enter an option name.");
    if (to === row.name) return { recordsChanged: 0, viewsChanged: 0 };
    if (rows.some((item) => item._id !== row._id && item.nameKey === optionKey(to))) {
      throw new ConvexError(`"${to}" already exists. Delete "${row.name}" and move its records to "${to}" instead.`);
    }
    await ctx.db.patch(row._id, { name: to, nameKey: optionKey(to), updatedAt: new Date().toISOString() });
    const result = await rewriteRecords(ctx, args.field, { fromKey: row.nameKey, to });
    await audit(ctx, actor, args.field, `Renamed ${DROPDOWN_FIELD_DEFS[args.field].label} option "${row.name}" to "${to}".`, {
      from: row.name,
      to,
      ...result,
    });
    return result;
  },
});

export const deleteOption = mutation({
  args: { field: dropdownFieldValidator, name: v.string(), replaceWith: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await requireDropdownManager(ctx);
    const { row, rows } = await findRow(ctx, args.field, args.name, actor._id);
    if (isLockedOption(args.field, row.name)) throw new ConvexError(`"${row.name}" is used by the system and can't be deleted.`);
    let replacement: string | undefined;
    if (args.replaceWith !== undefined) {
      const target = rows.find((item) => item._id !== row._id && item.nameKey === optionKey(args.replaceWith));
      if (!target) throw new ConvexError("Choose another option from the list to move records to.");
      replacement = target.name;
    }
    await ctx.db.delete(row._id);
    const result = replacement
      ? await rewriteRecords(ctx, args.field, { fromKey: row.nameKey, to: replacement })
      : { recordsChanged: 0, viewsChanged: 0 };
    await audit(
      ctx,
      actor,
      args.field,
      replacement
        ? `Deleted ${DROPDOWN_FIELD_DEFS[args.field].label} option "${row.name}" and moved its records to "${replacement}".`
        : `Deleted ${DROPDOWN_FIELD_DEFS[args.field].label} option "${row.name}"; records keep their value.`,
      { deleted: row.name, replaceWith: replacement ?? null, ...result },
    );
    return result;
  },
});

export const moveOption = mutation({
  args: { field: dropdownFieldValidator, name: v.string(), direction: v.union(v.literal("up"), v.literal("down")) },
  handler: async (ctx, args) => {
    const actor = await requireDropdownManager(ctx);
    const { row, rows } = await findRow(ctx, args.field, args.name, actor._id);
    const index = rows.findIndex((item) => item._id === row._id);
    const swapWith = args.direction === "up" ? index - 1 : index + 1;
    if (swapWith < 0 || swapWith >= rows.length) return;
    const ordered = [...rows];
    [ordered[index], ordered[swapWith]] = [ordered[swapWith], ordered[index]];
    const now = new Date().toISOString();
    for (const [position, item] of ordered.entries()) {
      if (item.position !== position) await ctx.db.patch(item._id, { position, updatedAt: now });
    }
  },
});

// One-off, admin-only, dry-run-first: stores every field's options (registry defaults plus every
// value already used on records so nothing becomes a legacy value). Applied on 2026-10-21, when it
// also moved the Tag options out of the retired crm_record_tag_options table. Safe to re-run.
export const seed = internalMutation({
  args: { actorUserId: v.id("users"), apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor || actor.status !== "active" || actor.profileKey !== "admin") {
      throw new ConvexError("Administrator access required.");
    }
    const used: Record<DropdownField, Set<string>> = Object.fromEntries(
      DROPDOWN_FIELDS.map((field) => [field, new Set<string>()]),
    ) as Record<DropdownField, Set<string>>;
    const add = (field: DropdownField, value: string | undefined) => {
      const name = normalizeOptionName(value);
      if (name) used[field].add(name);
    };
    for (const lead of await ctx.db.query("crm_leads").collect()) add("tag", lead.tag);
    for (const deal of await ctx.db.query("crm_deals").collect()) add("tag", deal.tag);
    for (const organization of await ctx.db.query("crm_organizations").collect()) {
      add("organizationIndustry", organization.industry);
      add("organizationEmployeeBand", organization.employeeBand);
    }
    for (const product of await ctx.db.query("crm_products").collect()) add("productCategory", product.category);

    const added: Record<string, string[]> = {};
    for (const field of DROPDOWN_FIELDS) {
      const current = await loadOptions(ctx, field);
      const listed = new Set(current.map(optionKey));
      const missing = [...used[field]]
        .filter((name) => {
          const key = optionKey(name);
          if (listed.has(key)) return false;
          listed.add(key);
          return true;
        })
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
      const unseeded = (await storedRows(ctx, field)).length === 0;
      if (missing.length || unseeded) added[field] = unseeded ? [...current, ...missing] : missing;
      if (!args.apply) continue;
      await seededRows(ctx, field, actor._id);
      for (const name of missing) await ensureOption(ctx, field, name, actor._id);
    }
    if (args.apply) {
      if (Object.keys(added).length) {
        await appendAdminAuditEvent(ctx, {
          occurredAt: new Date().toISOString(),
          actorUserId: actor._id,
          actorDisplayName: actor.fullName,
          eventType: "settings.dropdown_options_updated",
          aggregateType: "settings",
          aggregateId: "dropdown:seed",
          detail: "Stored dropdown field options.",
          data: { added },
          metadata: { source: "dropdown-options-seed" },
        });
      }
    }
    return { applied: Boolean(args.apply), added };
  },
});
