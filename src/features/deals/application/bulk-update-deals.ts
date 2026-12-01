import type { DealProbability } from "@/features/deals/domain/deal";

export type BulkDealProbability = Exclude<DealProbability, 0>;

/** The manual customer-approval step: deals at 50% (quote approved) move to 80%. */
export const CUSTOMER_APPROVAL = { from: 50, to: 80 } as const satisfies {
  from: BulkDealProbability;
  to: BulkDealProbability;
};

export async function updateDealClassificationsInBatches(
  dealIds: readonly string[],
  probability: BulkDealProbability,
  updateBatch: (
    batchDealIds: string[],
    batchProbability: BulkDealProbability,
  ) => Promise<{ changed: number; unchanged: number; skipped?: number }>,
) {
  const uniqueDealIds = Array.from(new Set(dealIds));
  let changed = 0;
  let unchanged = 0;
  let skipped = 0;

  for (let index = 0; index < uniqueDealIds.length; index += 100) {
    const result = await updateBatch(uniqueDealIds.slice(index, index + 100), probability);
    changed += result.changed;
    unchanged += result.unchanged;
    skipped += result.skipped ?? 0;
  }

  return { changed, unchanged, skipped };
}
