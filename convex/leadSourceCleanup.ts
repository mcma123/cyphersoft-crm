import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { canonicalLeadSource } from "./leadSources.lib";
import { loadOptions } from "./dropdownOptions";

// One-off, admin-only, dry-run-first repair: rewrites spelling variants of listed lead sources
// ("Drop off", "Drop-Off") and retired sources (Facebook, Instagram -> Meta) on Leads, Deals, and
// saved Lead/Deal view filters to the listed value so filters show one option. Unlisted free-text
// sources are left unchanged. Safe to re-run.
export const canonicalizeLeadSources = internalMutation({
  args: { actorUserId: v.id("users"), apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    if (!actor || actor.status !== "active" || actor.profileKey !== "admin") {
      throw new ConvexError("Administrator access required.");
    }
    const options = await loadOptions(ctx, "leadSource");
    const changes: Record<string, number> = {};
    const count = (from: string, to: string) => {
      const key = `${from} -> ${to}`;
      changes[key] = (changes[key] ?? 0) + 1;
    };
    let leadsChanged = 0;
    for (const lead of await ctx.db.query("crm_leads").collect()) {
      const patch: { source?: string; leadSource?: string } = {};
      for (const field of ["source", "leadSource"] as const) {
        const current = lead[field];
        if (!current) continue;
        const next = canonicalLeadSource(current, options);
        if (next !== current) {
          patch[field] = next;
          count(current, next);
        }
      }
      if (!Object.keys(patch).length) continue;
      leadsChanged++;
      if (args.apply) await ctx.db.patch(lead._id, patch);
    }
    let dealsChanged = 0;
    for (const deal of await ctx.db.query("crm_deals").collect()) {
      if (!deal.leadSource) continue;
      const next = canonicalLeadSource(deal.leadSource, options);
      if (next === deal.leadSource) continue;
      count(deal.leadSource, next);
      dealsChanged++;
      if (args.apply) await ctx.db.patch(deal._id, { leadSource: next });
    }
    let viewsChanged = 0;
    for (const table of ["crm_lead_views", "crm_deal_views"] as const) {
      for (const view of await ctx.db.query(table).collect()) {
        const seen = new Set<string>();
        let changed = false;
        const filters = view.filters.flatMap((filter) => {
          if (filter.column !== "leadSource") return [filter];
          const value = canonicalLeadSource(filter.value, options);
          if (value !== filter.value) changed = true;
          if (seen.has(value)) {
            changed = true;
            return [];
          }
          seen.add(value);
          return [{ ...filter, value }];
        });
        if (!changed) continue;
        viewsChanged++;
        if (args.apply) await ctx.db.patch(view._id, { filters });
      }
    }
    if (args.apply && leadsChanged + dealsChanged + viewsChanged > 0) {
      await appendAdminAuditEvent(ctx, {
        occurredAt: new Date().toISOString(),
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "forecast.imported",
        aggregateType: "forecast",
        aggregateId: "lead-source-cleanup",
        detail: `Unified lead sources on ${leadsChanged} leads, ${dealsChanged} deals, and ${viewsChanged} saved views.`,
        data: { changes, viewsChanged },
        metadata: { source: "lead-source-cleanup" },
      });
    }
    return { applied: Boolean(args.apply), leadsChanged, dealsChanged, viewsChanged, changes };
  },
});
