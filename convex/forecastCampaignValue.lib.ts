// Campaigns opportunity values come only from the quote linked to the opportunity
// (crm_quotes.sourceDealId). Quote-stage opportunities (40% and up) without a linked quote
// are not shown in Campaigns, its KPIs, reports, or audiences.
import { calculateStoredQuotePricing, latestOpportunityQuote } from "./quoteOpportunity.lib";

type CampaignQuote = Parameters<typeof calculateStoredQuotePricing>[0] & {
  _id: string;
  sourceDealId?: string;
  status: string;
  archivedAt?: string;
  lastSentAt?: string;
  importSource?: string;
  createdAt: string;
  updatedAt: string;
};

export const CAMPAIGN_QUOTE_REQUIRED_PROBABILITY = 40;

// Declined and archived quotes don't count as the opportunity's quote.
export function isCampaignQuote(quote: Pick<CampaignQuote, "status" | "archivedAt">) {
  return quote.status !== "Declined" && !quote.archivedAt;
}

export function groupCampaignQuotesByDeal<T extends CampaignQuote>(quotes: readonly T[]) {
  const byDeal = new Map<string, T[]>();
  for (const quote of quotes) {
    if (!quote.sourceDealId || !isCampaignQuote(quote)) continue;
    const key = String(quote.sourceDealId);
    byDeal.set(key, [...(byDeal.get(key) ?? []), quote]);
  }
  return byDeal;
}

// The delivered (or imported) quote wins, as in quote → opportunity sync; otherwise the latest draft.
export function campaignQuoteFor<T extends CampaignQuote>(quotes: readonly T[]): T | null {
  if (!quotes.length) return null;
  return (
    latestOpportunityQuote([...quotes]) ??
    [...quotes].sort(
      (left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) || right._id.localeCompare(left._id),
    )[0]
  );
}

export function campaignOpportunityValue(quotes: readonly CampaignQuote[]) {
  const quote = campaignQuoteFor(quotes);
  return quote
    ? { hasQuote: true as const, quoteId: quote._id, value: calculateStoredQuotePricing(quote).grandTotalZar }
    : { hasQuote: false as const, quoteId: null, value: 0 };
}

export function isCampaignVisible(probability: number, hasQuote: boolean) {
  return probability < CAMPAIGN_QUOTE_REQUIRED_PROBABILITY || hasQuote;
}
