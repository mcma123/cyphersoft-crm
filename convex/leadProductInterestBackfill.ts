// One-off: fills a blank "Product Interested" on existing leads from their description and tag
// (leadProductInterest.lib.ts), and copies each lead's single product into the `productsInterested`
// list when the list is empty. A value already set is never changed. New and edited leads are filled
// by canonicalizeLeadInput (leads.ts).
//
//   npx convex run leadProductInterestBackfill:run '{"dryRun":true}'    // logs counts only
//   npx convex run leadProductInterestBackfill:run '{"dryRun":false}'   // applies the changes
//
// Batches self-schedule until done; totals are written with console.log. Idempotent.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { productInterestFromText } from "./leadProductInterest.lib";

const BATCH_SIZE = 100;

export const run = internalMutation({
  args: {
    dryRun: v.boolean(),
    cursor: v.optional(v.union(v.string(), v.null())),
    // Running totals carried between batches: "scanned", "listAlreadySet", "listCopied", "leftBlank",
    // and one per product filled from the description/tag.
    totals: v.optional(v.record(v.string(), v.number())),
  },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("crm_leads").order("asc").paginate({
      cursor: args.cursor ?? null,
      numItems: BATCH_SIZE,
    });
    const totals: Record<string, number> = { ...(args.totals ?? {}) };
    const bump = (key: string) => {
      totals[key] = (totals[key] ?? 0) + 1;
    };

    for (const lead of page.page) {
      bump("scanned");
      if (lead.productsInterested?.length) {
        bump("listAlreadySet");
        continue;
      }
      const existing = lead.productInterested?.replace(/\s+/g, " ").trim();
      if (existing) {
        bump("listCopied");
        if (!args.dryRun) await ctx.db.patch(lead._id, { productsInterested: [existing] });
        continue;
      }
      const product = productInterestFromText(lead.description, lead.tag);
      if (!product) {
        bump("leftBlank");
        continue;
      }
      bump(product);
      if (!args.dryRun) await ctx.db.patch(lead._id, { productInterested: product, productsInterested: [product] });
    }

    console.log(
      `Product Interested backfill${args.dryRun ? " (dry run)" : ""}: ${JSON.stringify(totals)}` +
        (page.isDone ? "; complete." : "; continuing."),
    );
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.leadProductInterestBackfill.run, {
        dryRun: args.dryRun,
        cursor: page.continueCursor,
        totals,
      });
    }
    return { ...totals, isDone: page.isDone };
  },
});
