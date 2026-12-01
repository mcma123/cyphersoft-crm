import {
  DEFAULT_LIST_SORT,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  sortRecords,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Client-side sort options for the Quotes workspace lists. getWorkspace and listSales already load every
// accessible record, so sorting happens in the browser after any filtering.

const ORGANIZATION_OPTION: SortOption = { key: "organization", label: "Organization A–Z", kind: "text", defaultDir: "asc" };
const TOTAL_OPTION: SortOption = { key: "total", label: "Total", kind: "number", defaultDir: "desc" };

// Structural shapes of the getWorkspace rows (dates are ISO strings, so they compare lexically).
export type SortableQuote = {
  id: string;
  quoteNumber: string;
  organization: string;
  date: string;
  total: number;
  createdAt?: string | null;
  updatedAt: string;
  archivedAt?: string | null;
};

export type SortableInvoice = {
  id: string;
  invoiceNumber: string;
  organization: string;
  date: string;
  total: number;
  paidAt?: string | null;
  createdAt?: string | null;
  updatedAt: string;
};

export type SortableDeliveryNote = {
  id: string;
  deliveryNoteNumber: string;
  organization: string;
  date: string;
  createdAt: string;
  updatedAt: string;
};

export type SortableSale = {
  id: string;
  transactionDate: string;
  invoiceReceiptNo: string;
  customer: string;
  productDescription: string;
  qtySold: number;
  updatedAt?: string;
};

export const QUOTE_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "date", label: "Quote date", kind: "date", defaultDir: "desc" },
  TOTAL_OPTION,
  { key: "number", label: "Quote number", kind: "text", defaultDir: "desc" },
  ORGANIZATION_OPTION,
];
export const DEFAULT_QUOTE_SORT: ListSort = DEFAULT_LIST_SORT;

const quoteAccessors: SortAccessors<SortableQuote> = {
  updatedAt: (quote) => quote.updatedAt,
  createdAt: (quote) => quote.createdAt,
  date: (quote) => quote.date,
  total: (quote) => quote.total,
  number: (quote) => quote.quoteNumber,
  organization: (quote) => quote.organization,
  archivedAt: (quote) => quote.archivedAt,
};

export function sortQuotes<T extends SortableQuote>(quotes: readonly T[], sort: ListSort): T[] {
  return sortRecords(quotes, sort, QUOTE_SORT_OPTIONS, quoteAccessors as SortAccessors<T>);
}

// Archive keeps "Recently archived" as its default, matching the server order.
export const ARCHIVED_QUOTE_SORT_OPTIONS: readonly SortOption[] = [
  { key: "archivedAt", label: "Recently archived", kind: "date", defaultDir: "desc" },
  ...QUOTE_SORT_OPTIONS,
];
export const DEFAULT_ARCHIVED_QUOTE_SORT: ListSort = { key: "archivedAt", dir: "desc" };

export function sortArchivedQuotes<T extends SortableQuote>(quotes: readonly T[], sort: ListSort): T[] {
  return sortRecords(quotes, sort, ARCHIVED_QUOTE_SORT_OPTIONS, quoteAccessors as SortAccessors<T>);
}

export const INVOICE_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "date", label: "Invoice date", kind: "date", defaultDir: "desc" },
  TOTAL_OPTION,
  { key: "number", label: "Invoice number", kind: "text", defaultDir: "desc" },
  ORGANIZATION_OPTION,
  { key: "paidAt", label: "Paid date", kind: "date", defaultDir: "desc" },
];
export const DEFAULT_INVOICE_SORT: ListSort = DEFAULT_LIST_SORT;

const invoiceAccessors: SortAccessors<SortableInvoice> = {
  updatedAt: (invoice) => invoice.updatedAt,
  createdAt: (invoice) => invoice.createdAt,
  date: (invoice) => invoice.date,
  total: (invoice) => invoice.total,
  number: (invoice) => invoice.invoiceNumber,
  organization: (invoice) => invoice.organization,
  paidAt: (invoice) => invoice.paidAt,
};

export function sortInvoices<T extends SortableInvoice>(invoices: readonly T[], sort: ListSort): T[] {
  return sortRecords(invoices, sort, INVOICE_SORT_OPTIONS, invoiceAccessors as SortAccessors<T>);
}

export const DELIVERY_NOTE_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  { key: "date", label: "Delivery date", kind: "date", defaultDir: "desc" },
  { key: "number", label: "Delivery note number", kind: "text", defaultDir: "desc" },
  ORGANIZATION_OPTION,
];
export const DEFAULT_DELIVERY_NOTE_SORT: ListSort = DEFAULT_LIST_SORT;

const deliveryNoteAccessors: SortAccessors<SortableDeliveryNote> = {
  updatedAt: (note) => note.updatedAt,
  createdAt: (note) => note.createdAt,
  date: (note) => note.date,
  number: (note) => note.deliveryNoteNumber,
  organization: (note) => note.organization,
};

export function sortDeliveryNotes<T extends SortableDeliveryNote>(notes: readonly T[], sort: ListSort): T[] {
  return sortRecords(notes, sort, DELIVERY_NOTE_SORT_OPTIONS, deliveryNoteAccessors as SortAccessors<T>);
}

// Sales is a transaction ledger: the default keeps the existing newest-sale-first order. listSales does
// not expose createdAt, so there is no "Date added" option.
export const SALE_SORT_OPTIONS: readonly SortOption[] = [
  { key: "transactionDate", label: "Sale date", kind: "date", defaultDir: "desc" },
  RECENTLY_UPDATED_OPTION,
  { key: "customer", label: "Customer A–Z", kind: "text", defaultDir: "asc" },
  { key: "productDescription", label: "Product A–Z", kind: "text", defaultDir: "asc" },
  { key: "qtySold", label: "Qty sold", kind: "number", defaultDir: "desc" },
  { key: "invoiceReceiptNo", label: "Invoice / receipt number", kind: "text", defaultDir: "desc" },
];
export const DEFAULT_SALE_SORT: ListSort = { key: "transactionDate", dir: "desc" };

const saleAccessors: SortAccessors<SortableSale> = {
  transactionDate: (sale) => sale.transactionDate,
  updatedAt: (sale) => sale.updatedAt,
  customer: (sale) => sale.customer,
  productDescription: (sale) => sale.productDescription,
  qtySold: (sale) => sale.qtySold,
  invoiceReceiptNo: (sale) => sale.invoiceReceiptNo,
};

export function sortSales<T extends SortableSale>(sales: readonly T[], sort: ListSort): T[] {
  return sortRecords(sales, sort, SALE_SORT_OPTIONS, saleAccessors as SortAccessors<T>);
}
