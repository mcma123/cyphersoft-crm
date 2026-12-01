export type DealQuoteLink = {
  id: string;
  sourceDealId: string;
  quoteNumber: string;
  // The invoice made from this quote, if any: unpaid = proforma invoice (80%), Paid = invoice.
  invoiceNumber?: string | null;
  invoiceStatus?: string | null;
  organization: string;
  status: string;
  date: string;
  total: number;
  owner: string;
  updatedAt: string;
  // False when the viewer may only preview the quote (it belongs to another user's deal).
  canEdit?: boolean;
};

export type DealQuoteAction =
  | { kind: "unavailable" }
  | { kind: "direct"; quote: DealQuoteLink }
  | { kind: "choose"; quotes: DealQuoteLink[] };

export function groupDealQuoteLinks(links: readonly DealQuoteLink[]) {
  const grouped = new Map<string, DealQuoteLink[]>();

  for (const link of links) {
    const dealLinks = grouped.get(link.sourceDealId) ?? [];
    dealLinks.push(link);
    grouped.set(link.sourceDealId, dealLinks);
  }

  return grouped;
}

export function resolveDealQuoteAction(quotes: readonly DealQuoteLink[]): DealQuoteAction {
  if (quotes.length === 0) return { kind: "unavailable" };
  if (quotes.length === 1) return { kind: "direct", quote: quotes[0] };
  return { kind: "choose", quotes: [...quotes] };
}

/** What a deal's linked document is called: its invoice once one exists, else the quote. */
export function linkedDocumentLabel(link: Pick<DealQuoteLink, "invoiceNumber" | "invoiceStatus">) {
  if (!link.invoiceNumber) return "quote";
  return link.invoiceStatus === "Paid" ? "invoice" : "proforma invoice";
}

/** Button text for a deal's linked documents, e.g. "View proforma invoice" or "View quotes (2)". */
export function viewLinkedDocumentsLabel(links: readonly DealQuoteLink[]) {
  if (links.length === 1) return `View ${linkedDocumentLabel(links[0])}`;
  return `View documents (${links.length})`;
}

/** The number shown for a link: the invoice number once invoiced, else the quote number. */
export function linkedDocumentNumber(link: Pick<DealQuoteLink, "quoteNumber" | "invoiceNumber">) {
  return link.invoiceNumber ?? link.quoteNumber;
}
