export const quoteWorkspaceSections = [
  "quotes",
  "archive",
  "invoices",
  "items",
  "conversions",
  "deliveryNotes",
  "sales",
] as const;

export type QuoteWorkspaceSection = (typeof quoteWorkspaceSections)[number];
export type QuoteWorkspaceSearch = {
  section?: QuoteWorkspaceSection;
  quote?: string;
  /** Opens that invoice's / delivery note's preview (global search deep links). */
  invoice?: string;
  deliveryNote?: string;
  opportunity?: string;
  organization?: string;
};

export function parseQuoteWorkspaceSearch(search: Record<string, unknown>): QuoteWorkspaceSearch {
  return {
    ...(quoteWorkspaceSections.includes(search.section as QuoteWorkspaceSection)
      ? { section: search.section as QuoteWorkspaceSection }
      : {}),
    ...(typeof search.quote === "string" ? { quote: search.quote } : {}),
    ...(typeof search.invoice === "string" ? { invoice: search.invoice } : {}),
    ...(typeof search.deliveryNote === "string" ? { deliveryNote: search.deliveryNote } : {}),
    ...(typeof search.opportunity === "string" ? { opportunity: search.opportunity } : {}),
    ...(typeof search.organization === "string" ? { organization: search.organization } : {}),
  };
}

export function resolveQuoteWorkspaceSection(
  section: QuoteWorkspaceSection | undefined,
  canReview: boolean,
): QuoteWorkspaceSection {
  return (section === "items" || section === "conversions") && !canReview
    ? "quotes"
    : (section ?? "quotes");
}
