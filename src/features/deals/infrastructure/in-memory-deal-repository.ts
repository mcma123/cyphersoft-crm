import { deals as seedDeals } from "@/lib/mock-data";
import {
  normalizeDealStage,
  normalizeProbability,
  type Deal,
  type DealStatus,
} from "@/features/deals/domain/deal";
import type { DealRepository } from "@/features/deals/ports/deal-repository";

function inferStatus(stage: string): DealStatus {
  if (stage === "Closed Won") {
    return "Closed Won";
  }

  if (stage === "Closing" || stage === "Approved") {
    return "At Risk";
  }

  return "On Track";
}

export function createSeedDeals(): Deal[] {
  return seedDeals.map((deal) => {
    const stage = normalizeDealStage(deal.stage);
    const status = inferStatus(deal.stage);
    return {
      id: deal.id,
      name: deal.name,
      account: deal.account,
      contactName: "",
      contactEmail: "",
      stage,
      status,
      value: deal.value,
      probability: normalizeProbability(stage, status),
      closeDate: deal.close,
      owner: deal.owner,
      description: "",
      leadSource: "",
      lossReason: "",
      tag: "",
      productId: null,
      quantity: 1,
    };
  });
}

export class InMemoryDealRepository implements DealRepository {
  constructor(
    private readonly getDeals: () => Deal[],
    private readonly setDeals: (updater: (current: Deal[]) => Deal[]) => void,
  ) {}

  getById(id: string) {
    return this.getDeals().find((deal) => deal.id === id) ?? null;
  }

  list() {
    return this.getDeals();
  }

  save(deal: Deal) {
    this.setDeals((current) => {
      const existingIndex = current.findIndex((item) => item.id === deal.id);
      if (existingIndex === -1) {
        return [deal, ...current];
      }

      return current.map((item) => (item.id === deal.id ? deal : item));
    });
  }

  delete(id: string) {
    this.setDeals((current) => current.filter((deal) => deal.id !== id));
  }
}
