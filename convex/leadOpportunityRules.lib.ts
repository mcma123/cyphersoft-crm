export const activeOpportunityLeadStatuses = new Set(["New", "Working", "Qualified", "Converted"]);

// Last Contact Date is set only by real contact (email, logged call, WhatsApp; crmActivity.lib.ts),
// so a filled-in Last Contact Date means the lead was contacted.
export function hasLeadContactEvidence(lead: {
  numberOfTimesContacted?: number;
  firstContactDate?: string;
  lastContactDate?: string;
}) {
  return (
    (lead.numberOfTimesContacted ?? 0) > 0 ||
    Boolean(lead.firstContactDate?.trim()) ||
    Boolean(lead.lastContactDate?.trim())
  );
}

export function choosePrimaryLeadOpportunity<
  T extends { probability: number; updatedAt: string; createdAt: string },
>(deals: readonly T[]) {
  return (
    [...deals].sort(
      (left, right) =>
        right.probability - left.probability ||
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt),
    )[0] ?? null
  );
}
