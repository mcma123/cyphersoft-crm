type DealViewCountRecord = {
  name: string;
  account: string;
  contactName: string;
  contactEmail: string;
  stage: string;
  status: string;
  value: number;
  probability: number;
  closeDate: string;
  ownerName: string;
  leadSource?: string;
  lastContactedAt?: string;
  lossReason?: string;
  description?: string;
  tag?: string;
  createdAt?: string;
  // Set by dealViews.getCounts when a view filters by Region (lead Region, else organization region).
  region?: string;
};

type DealViewCountFilter = {
  column: string;
  value: string;
};

function normalizeValue(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase();
}

function mapCountRecord(deal: DealViewCountRecord) {
  return {
    name: deal.name,
    account: deal.account,
    contactName: deal.contactName,
    contactEmail: deal.contactEmail,
    stage: deal.stage,
    status: deal.status,
    value: deal.value,
    probability: deal.probability,
    closeDate: deal.closeDate,
    owner: deal.ownerName,
    leadSource: deal.leadSource ?? "",
    lastContactedAt: deal.lastContactedAt ?? "",
    lossReason: deal.lossReason ?? "",
    description: deal.description ?? "",
    tag: deal.tag ?? "",
    region: deal.region ?? "",
  };
}

export function countDealsForView(
  deals: readonly DealViewCountRecord[],
  filters: readonly DealViewCountFilter[],
  search: string,
  // The view's "Date added" period resolved by the server (addedPeriod.ts); ISO bounds.
  addedRange?: { from: string; to?: string } | null,
) {
  const needle = normalizeValue(search);
  return deals
    .filter((deal) => {
      if (!addedRange) return true;
      const createdAt = deal.createdAt ?? "";
      return createdAt >= addedRange.from && (addedRange.to === undefined || createdAt < addedRange.to);
    })
    // Mirrors isDealPipelineVisible in dealVisibility.lib.ts (kept import-free for node tests;
    // tests/deal-views.test.ts checks the two agree).
    .filter((deal) =>
      deal.status === "Closed Lost"
        ? Number.isFinite(deal.value) && deal.value > 0
        : deal.probability >= 40,
    )
    .map(mapCountRecord)
    // Every column must match; a repeated Region matches when any of its values does.
    .filter((deal) => {
      const columns = new Set(filters.map((filter) => filter.column));
      return Array.from(columns).every((column) =>
        filters.some(
          (filter) =>
            filter.column === column &&
            normalizeValue(deal[filter.column as keyof typeof deal]) ===
              normalizeValue(filter.value),
        ),
      );
    })
    .filter((deal) => {
      if (!needle) return true;
      return [
        deal.name,
        deal.account,
        deal.contactName,
        deal.contactEmail,
        deal.owner,
        deal.stage,
        deal.status,
        deal.leadSource,
      ].some((value) => normalizeValue(value).includes(needle));
    }).length;
}
