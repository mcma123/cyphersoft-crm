import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, type MutationCtx } from "./_generated/server";
import { setLeadRecordsArchived } from "./leadArchive.lib";
import { uniqueArchiveBatch } from "./recordArchive.lib";

const MAX_LINKED_LEADS = 500;

async function linkedLeadIds(
  ctx: MutationCtx,
  source: "task" | "deal" | "organization",
  ids: string[],
) {
  const leadIds = new Set<Id<"crm_leads">>();
  for (const id of ids) {
    if (source === "task") {
      const task = await ctx.db.get(id as Id<"crm_tasks">);
      if (task?.linkedEntityType === "lead") leadIds.add(task.linkedEntityId as Id<"crm_leads">);
      if (task?.linkedEntityType === "deal") {
        const deal = await ctx.db.get(task.linkedEntityId as Id<"crm_deals">);
        if (deal?.sourceLeadId) leadIds.add(deal.sourceLeadId);
      }
    } else if (source === "deal") {
      const deal = await ctx.db.get(id as Id<"crm_deals">);
      if (deal?.sourceLeadId) leadIds.add(deal.sourceLeadId);
    } else {
      const leads = await ctx.db
        .query("crm_leads")
        .withIndex("by_organizationId", (index) => index.eq("organizationId", id as Id<"crm_organizations">))
        .collect();
      for (const lead of leads) leadIds.add(lead._id);
    }
  }
  return Array.from(leadIds);
}

// Cross-module action: archive the Leads linked to selected Tasks, Deals, or Organizations.
// Leads the actor may not archive are skipped and reported rather than failing the batch.
export const archiveLinkedLeads = mutation({
  args: {
    source: v.union(v.literal("task"), v.literal("deal"), v.literal("organization")),
    ids: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const actor = await ctx.db.get(userId);
    if (!actor) throw new ConvexError("Authenticated user not found.");
    const batch = uniqueArchiveBatch(args.ids);
    if (batch.error) throw new ConvexError(batch.error);
    const leadIds = await linkedLeadIds(ctx, args.source, batch.ids);
    if (!leadIds.length) return { linked: 0, affected: 0, unchanged: 0, forbidden: 0 };
    if (leadIds.length > MAX_LINKED_LEADS) {
      throw new ConvexError(`This selection links ${leadIds.length} leads. Select fewer records.`);
    }
    const result = await setLeadRecordsArchived(ctx, actor, leadIds, true, {
      strict: false,
      source: `${args.source}-linked-leads`,
    });
    return { linked: leadIds.length, ...result };
  },
});
