// Quotes list filter matching the Forecast ladder: an active quote that is not approved at its
// current revision holds its deal at 40%; an approved current revision lifts it to 50%. "No deal
// linked" lists quotes Forecast ignores because they have no live deal (opportunity).
export const QUOTE_APPROVAL_FILTERS = [
  { value: "all", label: "All quotes" },
  { value: "unapproved", label: "Not yet approved (40%)" },
  { value: "approved", label: "Approved (50%)" },
  { value: "unlinked", label: "No deal linked" },
] as const;

export type QuoteApprovalFilter = (typeof QUOTE_APPROVAL_FILTERS)[number]["value"];

type ApprovalRow = {
  status: string;
  isApproved: boolean;
  archivedAt: string | null;
  hasInvoice: boolean;
  opportunityLinked?: boolean;
};

export function quoteApprovalBucket(quote: ApprovalRow): "unapproved" | "approved" | null {
  if (quote.archivedAt || quote.hasInvoice || quote.status === "Declined") return null;
  return quote.isApproved ? "approved" : "unapproved";
}

export function filterQuotesByApproval<T extends ApprovalRow>(quotes: T[], filter: QuoteApprovalFilter) {
  if (filter === "all") return quotes;
  // Quotes Forecast cannot see because they have no live opportunity to supply value to.
  if (filter === "unlinked") return quotes.filter((quote) => quote.opportunityLinked === false);
  return quotes.filter((quote) => quoteApprovalBucket(quote) === filter);
}

export function isQuoteApprovalFilter(value: string): value is QuoteApprovalFilter {
  return QUOTE_APPROVAL_FILTERS.some((option) => option.value === value);
}

const SKIP_LABELS: Record<string, string> = {
  already_pending: "already awaiting approval",
  already_approved: "already approved",
  not_yours: "not your quote",
  not_salesperson: "not submittable by your role",
  archived: "archived",
  converted: "already invoiced",
  declined: "declined",
  no_items: "without line items",
};

export function describeSkippedSubmissions(skipped: Record<string, number>) {
  return Object.entries(skipped)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${count} ${SKIP_LABELS[reason] ?? reason}`)
    .join(" · ");
}
