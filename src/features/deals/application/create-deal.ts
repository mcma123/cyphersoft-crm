import { parseCurrency } from "@/core/utils/money";
import {
  normalizeDealStage,
  normalizeDealStatus,
  normalizeProbability,
  type UpsertDealCommand,
} from "@/features/deals/domain/deal";
import type { DealRepository } from "@/features/deals/ports/deal-repository";

function createDealId() {
  return `deal_${Math.random().toString(36).slice(2, 10)}`;
}

export function createDeal(command: UpsertDealCommand, dealRepository: DealRepository) {
  const name = command.name.trim();
  const account = command.account.trim();

  if (!name || !account) {
    throw new Error("Deal name and account are required.");
  }

  const stage = normalizeDealStage(command.stage);
  const status = normalizeDealStatus(command.status, stage);

  const deal = {
    id: createDealId(),
    name,
    account,
    contactName: command.contactName?.trim() ?? "",
    contactEmail: command.contactEmail?.trim() ?? "",
    stage,
    status,
    value: parseCurrency(command.value),
    probability: normalizeProbability(stage, status, command.probability),
    closeDate: command.closeDate?.trim() ?? "",
    owner: command.owner?.trim() || "Unassigned",
    description: command.description?.trim() ?? "",
    leadSource: command.leadSource?.trim() ?? "",
    lossReason: command.lossReason?.trim() ?? "",
    tag: command.tag?.trim() ?? "",
    productId: command.productId?.trim() || null,
    quantity: Math.max(1, Number.parseInt(command.quantity ?? "1", 10) || 1),
  };

  dealRepository.save(deal);
  return deal;
}
