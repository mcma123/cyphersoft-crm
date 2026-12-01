import { DEFAULT_COMPANY_PROFILE } from "./brand.lib.ts";

/** Customer-facing identity shared by previews and both PDF generators. */
export const QUOTE_DOCUMENT_COMPANY_NAME = DEFAULT_COMPANY_PROFILE.companyName.toUpperCase();

export const QUOTE_DOCUMENT_BANKING = DEFAULT_COMPANY_PROFILE.banking;

/** Banking lines printed on quotes and invoices; a detail with no value is left out, never printed blank. */
export const QUOTE_DOCUMENT_BANKING_LINES = (
  [
    ["Name", QUOTE_DOCUMENT_BANKING.accountName],
    ["Bank", QUOTE_DOCUMENT_BANKING.bankName],
    ["Branch", QUOTE_DOCUMENT_BANKING.branchName],
    ["Account Number", QUOTE_DOCUMENT_BANKING.accountNumber],
    ["Terms", QUOTE_DOCUMENT_BANKING.terms],
  ] as const
)
  .filter(([, value]) => value.trim() !== "")
  .map(([label, value]) => `${label}: ${value}`);

/** Also corrects stale client data without changing delivery-note presentation. */
export function applyQuoteDocumentPolicy<
  T extends {
    kind: "quote" | "invoice" | "deliveryNote";
    from: { companyName: string };
    payment: { bankName: string; branchName: string; accountNumber: string };
    invoiceDetails?: { bankingTerms: string };
  },
>(document: T): T {
  if (document.kind === "deliveryNote") return document;
  return {
    ...document,
    from: { ...document.from, companyName: QUOTE_DOCUMENT_COMPANY_NAME },
    payment: {
      ...document.payment,
      accountName: QUOTE_DOCUMENT_BANKING.accountName,
      bankName: QUOTE_DOCUMENT_BANKING.bankName,
      branchName: QUOTE_DOCUMENT_BANKING.branchName,
      accountNumber: QUOTE_DOCUMENT_BANKING.accountNumber,
    },
    ...(document.invoiceDetails
      ? {
          invoiceDetails: {
            ...document.invoiceDetails,
            bankingTerms: QUOTE_DOCUMENT_BANKING.terms,
          },
        }
      : {}),
  };
}
