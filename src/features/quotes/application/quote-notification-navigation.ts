export type QuoteNotificationKind =
  | "review_requested"
  | "review_approved"
  | "changes_requested"
  | "conversion_requested"
  | "conversion_approved"
  | "conversion_returned";

export type QuoteNotificationSearch =
  | { section: "items"; quote: string }
  | { section: "conversions"; quote: undefined }
  | { section: "invoices"; quote: undefined }
  | { section: "quotes"; quote: undefined }
  | { section: undefined; quote: string };

export function quoteNotificationSearch(
  kind: QuoteNotificationKind,
  quoteId: string,
): QuoteNotificationSearch {
  if (kind === "review_requested") {
    return { section: "items", quote: quoteId };
  }
  if (kind === "conversion_requested") {
    return { section: "conversions", quote: undefined };
  }
  if (kind === "conversion_approved") {
    return { section: "invoices", quote: undefined };
  }
  if (kind === "review_approved") {
    return { section: "quotes", quote: undefined };
  }
  return { section: undefined, quote: quoteId };
}
