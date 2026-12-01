// Salesperson filter for the Quotes workspace (Admins and Sales Managers): narrows quotes, the
// archive, invoices, delivery notes, and the review/approval queues to one owner's documents.
// Matches the document's owner name (the Owner column), like the other modules' owner filters.
// Dependency-free so node tests can load it.

export const ALL_SALESPEOPLE = "all";

type Owned = { owner?: string | null };

export function filterBySalesperson<T extends Owned>(rows: readonly T[], salesperson: string): T[] {
  if (!salesperson || salesperson === ALL_SALESPEOPLE) return [...rows];
  const wanted = salesperson.trim().toLowerCase();
  return rows.filter((row) => (row.owner ?? "").trim().toLowerCase() === wanted);
}

/** Distinct owner names across the given lists, sorted (first spelling kept). */
export function salespersonOptions(lists: ReadonlyArray<readonly Owned[]>) {
  const byKey = new Map<string, string>();
  for (const rows of lists) {
    for (const row of rows) {
      const name = row.owner?.trim();
      if (name && !byKey.has(name.toLowerCase())) byKey.set(name.toLowerCase(), name);
    }
  }
  return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
}

/** The workspace header summary for a filtered set (mirrors quotes.getWorkspace `summary`). */
export function salespersonSummary(
  quotes: ReadonlyArray<{ total: number; status: string; opportunityLinked?: boolean }>,
  invoices: ReadonlyArray<{ total: number }>,
  deliveryNotes: readonly unknown[],
) {
  const linked = quotes.filter((quote) => quote.opportunityLinked);
  return {
    totalQuotes: quotes.length,
    totalValue: quotes.reduce((sum, quote) => sum + quote.total, 0),
    linkedValue: linked.reduce((sum, quote) => sum + quote.total, 0),
    unlinkedQuotes: quotes.length - linked.length,
    liveValue: quotes
      .filter((quote) => quote.status === "Sent" || quote.status === "Accepted")
      .reduce((sum, quote) => sum + quote.total, 0),
    totalInvoices: invoices.length,
    invoiceValue: invoices.reduce((sum, invoice) => sum + invoice.total, 0),
    totalDeliveryNotes: deliveryNotes.length,
  };
}
