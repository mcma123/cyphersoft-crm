export type DealPipelineVisibilityRecord = {
  value: number;
  probability: number;
  status: string;
};

/** An opportunity becomes a deal once a quote exists (40%+). */
export const DEAL_PIPELINE_MIN_PROBABILITY = 40;

// Deals module rows: quote-stage and later opportunities, plus monetary Closed Lost history.
export function isDealPipelineVisible(deal: DealPipelineVisibilityRecord) {
  if (deal.status === "Closed Lost") return Number.isFinite(deal.value) && deal.value > 0;
  return deal.probability >= DEAL_PIPELINE_MIN_PROBABILITY;
}
