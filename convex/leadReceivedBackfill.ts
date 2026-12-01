import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { firstSubmittedAt } from "./leadReceived.lib";

/**
 * One-off: gives Meta / Google Ads leads created before `receivedAt` existed their real form
 * submission time from the submission logs. Pages through every lead and reschedules itself until done:
 * `npx convex run leadReceivedBackfill:run`.
 */
export const run = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), updated: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("crm_leads").paginate({ cursor: args.cursor ?? null, numItems: 100 });
    let updated = args.updated ?? 0;
    for (const lead of page.page) {
      if (lead.receivedAt) continue;
      const [meta, google] = await Promise.all([
        ctx.db.query("meta_lead_form_submissions").withIndex("by_leadId", (q) => q.eq("leadId", lead._id)).collect(),
        ctx.db.query("google_lead_form_submissions").withIndex("by_leadId", (q) => q.eq("leadId", lead._id)).collect(),
      ]);
      const receivedAt = firstSubmittedAt([...meta, ...google]);
      if (!receivedAt) continue;
      await ctx.db.patch(lead._id, { receivedAt });
      updated++;
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.leadReceivedBackfill.run, { cursor: page.continueCursor, updated });
    } else {
      console.log(`leadReceivedBackfill: set receivedAt on ${updated} lead(s).`);
    }
    return { updated, isDone: page.isDone };
  },
});
