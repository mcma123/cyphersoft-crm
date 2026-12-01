import type { DealRepository } from "@/features/deals/ports/deal-repository";

export function deleteDeal(id: string, dealRepository: DealRepository) {
  const existing = dealRepository.getById(id);
  if (!existing) {
    throw new Error("Deal not found.");
  }

  dealRepository.delete(id);
  return existing;
}
