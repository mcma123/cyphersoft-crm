import {
  classificationForStage,
  classificationForStatus,
  normalizeDealStage,
  normalizeDealStatus,
  normalizeProbability,
  type DealStage,
  type DealStatus,
  type UpsertDealCommand,
} from "@/features/deals/domain/deal";
import { parseCurrency } from "@/core/utils/money";
import type { DealRepository } from "@/features/deals/ports/deal-repository";

export function updateDeal(id: string, command: UpsertDealCommand, dealRepository: DealRepository) {
  const existing = dealRepository.getById(id);
  if (!existing) {
    throw new Error("Deal not found.");
  }

  const name = command.name.trim();
  const account = command.account.trim();

  if (!name || !account) {
    throw new Error("Deal name and account are required.");
  }

  const stage = normalizeDealStage(command.stage);
  const status = normalizeDealStatus(command.status, stage);

  const nextDeal = {
    ...existing,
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
    productId: command.productId?.trim() || null,
    quantity: Math.max(1, Number.parseInt(command.quantity ?? "1", 10) || 1),
  };

  dealRepository.save(nextDeal);
  return nextDeal;
}

export function updateDealStage(id: string, stage: DealStage, dealRepository: DealRepository) {
  const existing = dealRepository.getById(id);
  if (!existing) {
    throw new Error("Deal not found.");
  }

  const classification = classificationForStage(stage, existing.status);

  const nextDeal = {
    ...existing,
    ...classification,
  };

  dealRepository.save(nextDeal);
  return nextDeal;
}

export function updateDealStatus(id: string, status: DealStatus, dealRepository: DealRepository) {
  const existing = dealRepository.getById(id);
  if (!existing) {
    throw new Error("Deal not found.");
  }

  const classification = classificationForStatus(status, existing.stage);
  const nextDeal = {
    ...existing,
    ...classification,
  };

  dealRepository.save(nextDeal);
  return nextDeal;
}
