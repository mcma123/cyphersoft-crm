import { DEFAULT_COMPANY_PROFILE } from "./brand.lib.ts";

/**
 * Banking lines printed on quotes and invoices, built from the document's own payment details and
 * terms (filled from the live Company Profile when the document is built). A detail with no value
 * is left out, never printed blank.
 */
export function quoteDocumentBankingLines(
  payment: { accountName?: string; bankName: string; branchName: string; accountNumber: string },
  terms: string | null | undefined,
) {
  return (
    [
      ["Name", payment.accountName ?? ""],
      ["Bank", payment.bankName],
      ["Branch", payment.branchName],
      ["Account Number", payment.accountNumber],
      ["Terms", terms ?? ""],
    ] as const
  )
    .filter(([, value]) => value.trim() !== "")
    .map(([label, value]) => `${label}: ${value.trim()}`);
}

/**
 * Presentation shared by previews and both PDF generators: quote and invoice headings print the
 * company name in capitals (a blank name falls back to the default company). Identity and banking
 * come from the document payload itself; delivery notes are returned unchanged.
 */
export function applyQuoteDocumentPolicy<
  T extends {
    kind: "quote" | "invoice" | "deliveryNote";
    from: { companyName: string };
  },
>(document: T): T {
  if (document.kind === "deliveryNote") return document;
  const companyName = document.from.companyName.trim() || DEFAULT_COMPANY_PROFILE.companyName;
  return {
    ...document,
    from: { ...document.from, companyName: companyName.toUpperCase() },
  };
}
