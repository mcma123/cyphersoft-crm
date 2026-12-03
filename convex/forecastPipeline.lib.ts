import {
  calculateStoredQuotePricing,
  isApprovedRevision,
  type QuoteAdjustment,
  type QuoteReviewStatus,
} from "./quoteReview.lib.ts";

type PipelineOpportunity = {
  id: string;
  probability: number;
  value: number;
};

export function isRawPipelineContributor(opportunity: { value: number; status: string }) {
  return opportunity.status !== "Closed Lost" && opportunity.value > 0;
}

type PipelineQuote = {
  _id: string;
  sourceDealId?: string;
  status: string;
  convertedInvoiceId?: unknown;
  reviewStatus?: QuoteReviewStatus;
  revision?: number;
  approvedRevision?: number;
  updatedAt: string;
  totalZar: number;
  taxRatePercent?: number;
  shippingZar?: number;
  adjustments?: QuoteAdjustment[];
};

export function approvedQuoteTotalsByDeal(quotes: PipelineQuote[]) {
  const latest = new Map<string, { updatedAt: string; quoteId: string; totalZar: number }>();
  for (const quote of quotes) {
    if (!quote.sourceDealId || !isApprovedRevision(quote)) continue;
    const current = latest.get(quote.sourceDealId);
    if (
      current &&
      (current.updatedAt > quote.updatedAt ||
        (current.updatedAt === quote.updatedAt && current.quoteId > quote._id))
    ) {
      continue;
    }
    latest.set(quote.sourceDealId, {
      updatedAt: quote.updatedAt,
      quoteId: quote._id,
      totalZar: calculateStoredQuotePricing(quote).grandTotalZar,
    });
  }
  return new Map(Array.from(latest, ([dealId, quote]) => [dealId, quote.totalZar]));
}

// Weighted Pipeline counts 50% Quote approved and 80% Proforma invoice opportunities at full value.
export const WEIGHTED_PIPELINE_PROBABILITIES: readonly number[] = [50, 80];

export function isWeightedPipelineProbability(probability: number) {
  return WEIGHTED_PIPELINE_PROBABILITIES.includes(probability);
}

export function approvedPipelineValue(
  opportunity: PipelineOpportunity,
  approvedQuoteTotals: ReadonlyMap<string, number>,
) {
  if (!isWeightedPipelineProbability(opportunity.probability)) return 0;
  return approvedQuoteTotals.get(opportunity.id) ?? opportunity.value;
}

export function summarizeCampaignPipeline(
  opportunities: PipelineOpportunity[],
  approvedQuoteTotals: ReadonlyMap<string, number>,
) {
  return opportunities.reduce(
    (summary, opportunity) => ({
      rawValue: summary.rawValue + opportunity.value,
      weightedValue:
        summary.weightedValue + approvedPipelineValue(opportunity, approvedQuoteTotals),
    }),
    { rawValue: 0, weightedValue: 0 },
  );
}

// Active opportunities are the open buckets (0%, 20%, 50%, 80%); 100% Closed won is excluded.
export function countActiveForecastOpportunities(opportunities: ReadonlyArray<{ probability: number }>) {
  return opportunities.filter((opportunity) => opportunity.probability < 100).length;
}
