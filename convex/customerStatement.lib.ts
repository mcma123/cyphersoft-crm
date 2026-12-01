import type { CompanyProfile } from "./brand.lib.ts";

// Customer statement maths (pure; no database). A statement shows what one customer (organization) was
// charged and paid over a date range: a Balance Forward for everything before `from`, then each
// invoice (+) and payment (−) inside the range with a running balance, and an ageing summary of
// what is still owed at `to`. Draft and Cancelled invoices never appear; proforma invoices do.

export type StatementInvoice = {
  id: string;
  invoiceNumber: string;
  invoiceDate: string; // YYYY-MM-DD
  status: string;
  grandTotalZar: number;
  paidAt?: string | null; // ISO; dates a legacy Paid invoice that has no payment rows
};

export type StatementPayment = { amountZar: number; paymentDate: string; note?: string | null };

export type StatementRow = {
  date: string;
  kind: "invoice" | "payment";
  description: string;
  amountZar: number;
  balanceZar: number;
};

export type StatementAgeing = {
  currentZar: number;
  days1To30Zar: number;
  days31To60Zar: number;
  days61To90Zar: number;
  days90PlusZar: number;
};

export type CustomerStatement = {
  fromDate: string;
  toDate: string;
  balanceForwardDate: string;
  openingBalanceZar: number;
  rows: StatementRow[];
  closingBalanceZar: number;
  ageing: StatementAgeing;
};

export function roundCents(value: number) {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function isStatementDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(fromKey: string, toKey: string) {
  return Math.round(
    (Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86_400_000,
  );
}

/** Invoices that belong on a statement: everything except Draft and Cancelled (proforma included). */
export function countsOnStatement(status: string) {
  return status !== "Draft" && status !== "Cancelled";
}

/** Payment rows for an invoice; a legacy Paid invoice without rows was paid in full on `paidAt`. */
function effectivePayments(invoice: StatementInvoice, payments: ReadonlyArray<StatementPayment>) {
  if (payments.length || invoice.status !== "Paid" || invoice.grandTotalZar <= 0) return payments;
  const paymentDate = invoice.paidAt?.slice(0, 10);
  return [
    {
      amountZar: invoice.grandTotalZar,
      paymentDate: paymentDate && isStatementDate(paymentDate) ? paymentDate : invoice.invoiceDate,
      note: null,
    },
  ];
}

export function buildCustomerStatement(input: {
  invoices: ReadonlyArray<StatementInvoice>;
  paymentsByInvoice: ReadonlyMap<string, ReadonlyArray<StatementPayment>>;
  fromDate: string;
  toDate: string;
}): CustomerStatement {
  const { fromDate, toDate } = input;
  type Event = Omit<StatementRow, "balanceZar"> & { order: number };
  const events: Event[] = [];
  const ageing: StatementAgeing = {
    currentZar: 0,
    days1To30Zar: 0,
    days31To60Zar: 0,
    days61To90Zar: 0,
    days90PlusZar: 0,
  };

  for (const invoice of input.invoices) {
    if (!countsOnStatement(invoice.status)) continue;
    const total = roundCents(invoice.grandTotalZar);
    if (invoice.invoiceDate <= toDate) {
      events.push({
        date: invoice.invoiceDate,
        kind: "invoice",
        description: `Invoice No.${invoice.invoiceNumber}`,
        amountZar: total,
        order: 0,
      });
    }
    let paidByTo = 0;
    for (const payment of effectivePayments(invoice, input.paymentsByInvoice.get(invoice.id) ?? [])) {
      if (payment.paymentDate > toDate) continue;
      paidByTo += payment.amountZar;
      const note = payment.note?.trim();
      events.push({
        date: payment.paymentDate,
        kind: "payment",
        description: `Payment - ${invoice.invoiceNumber}${note ? ` (${note})` : ""}`,
        amountZar: -roundCents(payment.amountZar),
        order: 1,
      });
    }
    // Ageing at `to`: what is still owed on this invoice, by days since the invoice date.
    if (invoice.invoiceDate > toDate) continue;
    const outstanding = roundCents(total - paidByTo);
    if (outstanding === 0) continue;
    const age = daysBetween(invoice.invoiceDate, toDate);
    const bucket: keyof StatementAgeing =
      age <= 0
        ? "currentZar"
        : age <= 30
          ? "days1To30Zar"
          : age <= 60
            ? "days31To60Zar"
            : age <= 90
              ? "days61To90Zar"
              : "days90PlusZar";
    ageing[bucket] = roundCents(ageing[bucket] + outstanding);
  }

  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.order - b.order || a.description.localeCompare(b.description),
  );

  let balance = 0;
  const rows: StatementRow[] = [];
  for (const event of events) {
    balance = roundCents(balance + event.amountZar);
    if (event.date < fromDate) continue;
    const { order: _order, ...row } = event;
    rows.push({ ...row, balanceZar: balance });
  }
  const openingBalanceZar = roundCents(
    events.filter((event) => event.date < fromDate).reduce((sum, event) => sum + event.amountZar, 0),
  );

  return {
    fromDate,
    toDate,
    balanceForwardDate: addDays(fromDate, -1),
    openingBalanceZar,
    rows,
    closingBalanceZar: balance,
    ageing,
  };
}

/** Customer key: invoices of the same organization (by id, or by name when the id is missing). */
export function normalizeCustomerName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Company block printed at the top of every statement (same details as the invoice). */
export type StatementCompany = {
  name: string;
  legalName: string;
  addressLines: string[];
  phone: string;
  email: string;
  vatNumber: string;
  registrationNumber: string;
  /** Uploaded company logo, or null to print none. */
  logoUrl: string | null;
};

/** Everything a statement preview or PDF needs. `statementNumber` is null until it is issued. */
export type CustomerStatementDocument = CustomerStatement & {
  statementNumber: string | null;
  statementDate: string;
  company: StatementCompany;
  customer: { name: string; contactName: string | null; addressLines: string[] };
};

/** The statement's company block from the live Company Profile. */
export function statementCompany(profile: CompanyProfile, logoUrl: string | null = null): StatementCompany {
  return {
    name: profile.companyName,
    legalName: profile.legalName,
    addressLines: [...profile.addressLines],
    phone: profile.phone,
    email: profile.email,
    vatNumber: profile.vatNumber,
    registrationNumber: profile.registrationNumber,
    logoUrl,
  };
}

/** "30/11/2026" from "2026-11-30". */
export function formatStatementDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

/** "221,232.95" (negative amounts keep their minus sign). */
export function formatStatementMoney(value: number) {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(roundCents(value))
    .replaceAll(" ", " ");
}

export function statementFilename(document: Pick<CustomerStatementDocument, "statementNumber" | "customer">) {
  const safe = (value: string) => value.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "");
  return `statement-${safe(document.statementNumber ?? "preview")}-${safe(document.customer.name) || "customer"}.pdf`;
}
