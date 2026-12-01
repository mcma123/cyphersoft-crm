export type OpportunityProbability = 0 | 10 | 20 | 40 | 50 | 80 | 100;
// Every step, including 0% to undo a contact or demo when a lead backs out. 80% (Proforma invoice)
// and 100% (Closed won) are left out: they come only from the invoice and its payment.
export type BulkOpportunityProbability = OpportunityProbability;

export const bulkOpportunityClassifications = [
  { value: 0, label: "Uncontacted (0%)" },
  { value: 10, label: "Contacted (10%)" },
  { value: 20, label: "Demo given (20%)" },
  { value: 40, label: "Quote awaiting approval (40%)" },
  { value: 50, label: "Quote approved (50%)" },
] as const satisfies ReadonlyArray<{
  value: BulkOpportunityProbability;
  label: string;
}>;

export function findBulkOpportunityClassification(value: string) {
  return bulkOpportunityClassifications.find((option) => String(option.value) === value) ?? null;
}

export async function classifyLeadOpportunitiesInBatches(
  leadIds: readonly string[],
  probability: OpportunityProbability,
  classifyBatch: (
    batchLeadIds: string[],
    batchProbability: OpportunityProbability,
  ) => Promise<{ changed: number; unchanged: number }>,
) {
  const uniqueLeadIds = Array.from(new Set(leadIds));
  let changed = 0;
  let unchanged = 0;

  for (let index = 0; index < uniqueLeadIds.length; index += 100) {
    const result = await classifyBatch(uniqueLeadIds.slice(index, index + 100), probability);
    changed += result.changed;
    unchanged += result.unchanged;
  }

  return { changed, unchanged };
}
