import { isQuoteReviewer } from "./quoteReview.lib.ts";

// Who may see which quote documents. Shared by the Quotes workspace (quotes.ts) and the app-shell
// global search (globalSearch.ts) so both always agree.

const QUOTE_VIEWER_PROFILES = [
  "sales_only",
  "sales_plus_development",
  "sales_manager",
  "admin",
  "product_stock_manager",
];

export function canViewQuotes(profileKey: string) {
  return QUOTE_VIEWER_PROFILES.includes(profileKey);
}

/** Profiles that may create, change, and email quotes. */
export function canWriteQuotes(profileKey: string) {
  return ["sales_only", "sales_plus_development", "sales_manager", "admin"].includes(profileKey);
}

/** Sales Managers and Admins see every quote, invoice, and delivery note. */
export function canSeeAllQuotes(profileKey: string) {
  return isQuoteReviewer(profileKey);
}

type QuoteViewer = { _id: string; profileKey: string };

/** Everyone else sees only the quotes they created. */
export function canAccessQuote(user: QuoteViewer, quote: { createdByUserId: string }) {
  return canSeeAllQuotes(user.profileKey) || quote.createdByUserId === user._id;
}

/** An invoice is visible when its source quote is, or (without one) when the user created it. */
export function isInvoiceVisible(
  user: QuoteViewer,
  invoice: { sourceQuoteId?: string | null; createdByUserId: string },
  visibleQuoteIds: ReadonlySet<string>,
) {
  return (
    canSeeAllQuotes(user.profileKey) ||
    (Boolean(invoice.sourceQuoteId) && visibleQuoteIds.has(String(invoice.sourceQuoteId))) ||
    (!invoice.sourceQuoteId && invoice.createdByUserId === user._id)
  );
}

/** A delivery note is visible when its source quote is. */
export function isDeliveryNoteVisible(
  user: QuoteViewer,
  note: { sourceQuoteId?: string | null },
  visibleQuoteIds: ReadonlySet<string>,
) {
  return (
    canSeeAllQuotes(user.profileKey) ||
    (Boolean(note.sourceQuoteId) && visibleQuoteIds.has(String(note.sourceQuoteId)))
  );
}
