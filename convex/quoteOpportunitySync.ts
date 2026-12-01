import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { quotedProducts, latestOpportunityQuote, calculateStoredQuotePricing } from "./quoteOpportunity.lib";
import { choosePrimaryLeadOpportunity } from "./leadOpportunityRules.lib";

export async function syncQuoteOpportunity(ctx: MutationCtx, dealId?: Id<"crm_deals">, actorId?: Id<"users">) {
  if (!dealId) return;
  const deal = await ctx.db.get(dealId);
  if (!deal) return;
  const quotes = await ctx.db.query("crm_quotes").withIndex("by_sourceDealId", q => q.eq("sourceDealId", dealId)).collect();
  const quote = latestOpportunityQuote(quotes);
  if (!quote) {
    if (deal.sourceQuoteId || deal.quoteProducts?.length) await ctx.db.patch(dealId, { sourceQuoteId: undefined, quoteProducts: undefined });
    return;
  }
  const items = await ctx.db.query("crm_quote_items").withIndex("by_quote", q => q.eq("quoteId", quote._id)).collect();
  const products = quotedProducts(items);
  const value = calculateStoredQuotePricing(quote).grandTotalZar;
  const now = new Date().toISOString();
  await ctx.db.patch(dealId, { sourceQuoteId: quote._id, quoteProducts: products, value,
    productId: products[0]?.productId ?? deal.productId, quantity: products[0]?.quantity ?? deal.quantity,
    updatedAt: now, updatedByUserId: actorId ?? quote.updatedByUserId });
  if (deal.sourceLeadId) {
    const lead = await ctx.db.get(deal.sourceLeadId);
    if (lead) {
      const explicit = lead.primaryOpportunityId ? await ctx.db.get(lead.primaryOpportunityId) : null;
      const primary = explicit?.sourceLeadId === lead._id ? explicit
        : choosePrimaryLeadOpportunity(await ctx.db.query("crm_deals").withIndex("by_sourceLeadId", q => q.eq("sourceLeadId", lead._id)).collect());
      if (primary?._id === dealId) await ctx.db.patch(lead._id, { value, annualRevenue: value, updatedAt: now, updatedByUserId: actorId ?? quote.updatedByUserId });
    }
  }
}
