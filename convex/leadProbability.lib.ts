// A Lead's probability is its primary opportunity's (crm_deals) position on the Forecast ladder
// (forecastRules.lib.ts). Shared by the Leads list/filters, saved-view counts, Emails > Send, the
// browser, and tests, so it stays import-free (Node's test runner loads it directly).

export const PROBABILITY_LABELS: Record<number, string> = {
  0: "Uncontacted",
  10: "Contacted",
  20: "Demo given",
  40: "Quote created",
  50: "Quote approved",
  80: "Proforma invoice",
  100: "Closed won",
};

/** Filter values for the Probability column, in ladder order (stored as plain numbers, e.g. "10"). */
export const PROBABILITY_FILTER_VALUES = Object.keys(PROBABILITY_LABELS)
  .map(Number)
  .sort((left, right) => left - right)
  .map(String);

/** "10% · Contacted"; values off the ladder show as "35%". */
export function formatProbability(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  const label = PROBABILITY_LABELS[numeric];
  return label ? `${numeric}% · ${label}` : `${numeric}%`;
}

type ProbabilityLead = { _id: string; primaryOpportunityId?: string | null };
type ProbabilityDeal = {
  _id: string;
  sourceLeadId?: string | null;
  probability: number;
  updatedAt: string;
  createdAt: string;
};

/**
 * Lead id -> probability of its primary opportunity, chosen like resolvePrimaryLeadOpportunity:
 * the `primaryOpportunityId` deal while it still points back to the lead, otherwise the best of the
 * lead's linked deals. Leads without an opportunity are left out, so they match no probability.
 */
export function leadProbabilityMap(leads: readonly ProbabilityLead[], deals: readonly ProbabilityDeal[]) {
  const byId = new Map<string, ProbabilityDeal>();
  const byLead = new Map<string, ProbabilityDeal[]>();
  for (const deal of deals) {
    byId.set(String(deal._id), deal);
    if (!deal.sourceLeadId) continue;
    const key = String(deal.sourceLeadId);
    const linked = byLead.get(key);
    if (linked) linked.push(deal);
    else byLead.set(key, [deal]);
  }
  const result = new Map<string, number>();
  for (const lead of leads) {
    const leadId = String(lead._id);
    const linked = lead.primaryOpportunityId ? byId.get(String(lead.primaryOpportunityId)) : undefined;
    const primary =
      linked && String(linked.sourceLeadId) === leadId
        ? linked
        : choosePrimary(byLead.get(leadId) ?? []);
    if (primary) result.set(leadId, primary.probability);
  }
  return result;
}

// Same order as choosePrimaryLeadOpportunity (leadOpportunityRules.lib.ts); tests keep them in step.
function choosePrimary(deals: readonly ProbabilityDeal[]) {
  return (
    [...deals].sort(
      (left, right) =>
        right.probability - left.probability ||
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt),
    )[0] ?? null
  );
}

export function hasProbabilityFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "probability");
}
