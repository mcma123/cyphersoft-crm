import type { DealStage } from "@/features/deals/domain/deal";
import { DEAL_STAGES } from "@/features/deals/domain/deal";
import type { DealRepository } from "@/features/deals/ports/deal-repository";

export function listDealsOverview(dealRepository: DealRepository) {
  const deals = dealRepository.list();

  return {
    deals,
    summary: {
      totalDeals: deals.length,
      totalPipelineValue: deals.reduce((sum, deal) => sum + deal.value, 0),
      openDeals: deals.filter((deal) => deal.status !== "Closed Won" && deal.status !== "Closed Lost")
        .length,
    },
    stages: DEAL_STAGES.map((stage) => buildStageOverview(stage, deals)),
  };
}

function buildStageOverview(stage: DealStage, deals: ReturnType<DealRepository["list"]>) {
  const items = deals.filter((deal) => deal.stage === stage);
  return {
    id: stage.toLowerCase().replace(/\s+/g, "-"),
    name: stage,
    deals: items,
    totalValue: items.reduce((sum, deal) => sum + deal.value, 0),
  };
}
