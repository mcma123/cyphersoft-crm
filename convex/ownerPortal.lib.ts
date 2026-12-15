// Owner Portal figures (convex/ownerPortal.ts, the weekly owner digest and the AI summary).
// Pure: rows in, numbers out. No Convex imports, so tests can run it directly.
//
// Money rules:
// - Revenue = invoices that are not Draft or Cancelled, on their invoice date.
// - Cash = recorded payments on their payment date; a Paid invoice without (enough) payment rows
//   counts its remainder on its paid date.
// - Outstanding at a day = invoiced up to that day minus cash up to that day. Invoices are due
//   PAYMENT_TERMS_DAYS after their invoice date; after that the balance is overdue.

export const PAYMENT_TERMS_DAYS = 30;
export const STALE_DEAL_DAYS = 14;
export const QUOTE_FOLLOW_UP_DAYS = 7;
export const ALERT_LIST_LIMIT = 5;

export const OWNER_PRESETS = [
  "this_month",
  "last_month",
  "this_quarter",
  "year_to_date",
  "last_12_months",
] as const;
export type OwnerPreset = (typeof OWNER_PRESETS)[number];

export type Period = { start: string; end: string };

// ---------------------------------------------------------------------------------------------------
// Dates (UTC day keys "YYYY-MM-DD")

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function dayKeyOf(value: string | undefined | null): string | null {
  if (!value) return null;
  const key = value.slice(0, 10);
  if (!DAY_KEY.test(key)) return null;
  const parsed = new Date(`${key}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== key ? null : key;
}

function toDate(key: string) {
  return new Date(`${key}T00:00:00.000Z`);
}

function fromDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(key: string, days: number) {
  const date = toDate(key);
  date.setUTCDate(date.getUTCDate() + days);
  return fromDate(date);
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** Moves a day by whole months, keeping the day of the month where it exists (31 Mar - 1 month = 28/29 Feb). */
export function addMonths(key: string, months: number) {
  const [year, month, day] = key.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = daysInMonth(target.getUTCFullYear(), target.getUTCMonth());
  target.setUTCDate(Math.min(day, lastDay));
  return fromDate(target);
}

export function firstOfMonth(key: string) {
  return `${key.slice(0, 7)}-01`;
}

export function lastOfMonth(key: string) {
  const [year, month] = key.split("-").map(Number);
  return `${key.slice(0, 7)}-${String(daysInMonth(year, month - 1)).padStart(2, "0")}`;
}

export function daysBetween(fromKey: string, toKey: string) {
  return Math.round((toDate(toKey).getTime() - toDate(fromKey).getTime()) / 86_400_000);
}

export function inPeriod(value: string | undefined | null, period: Period) {
  const key = dayKeyOf(value);
  return key !== null && key >= period.start && key <= period.end;
}

/** The chosen period and the one it is compared with (the same stretch of days, one step earlier). */
export function resolveOwnerPeriods(preset: OwnerPreset, todayKey: string) {
  const monthStart = firstOfMonth(todayKey);
  let current: Period;
  let previous: Period;
  switch (preset) {
    case "this_month":
      current = { start: monthStart, end: todayKey };
      previous = { start: addMonths(monthStart, -1), end: addMonths(todayKey, -1) };
      break;
    case "last_month": {
      const start = addMonths(monthStart, -1);
      const before = addMonths(monthStart, -2);
      current = { start, end: lastOfMonth(start) };
      previous = { start: before, end: lastOfMonth(before) };
      break;
    }
    case "this_quarter": {
      const [year, month] = todayKey.split("-").map(Number);
      const quarterMonth = Math.floor((month - 1) / 3) * 3 + 1;
      const start = `${year}-${String(quarterMonth).padStart(2, "0")}-01`;
      current = { start, end: todayKey };
      previous = { start: addMonths(start, -3), end: addMonths(todayKey, -3) };
      break;
    }
    case "year_to_date": {
      const start = `${todayKey.slice(0, 4)}-01-01`;
      current = { start, end: todayKey };
      previous = { start: addMonths(start, -12), end: addMonths(todayKey, -12) };
      break;
    }
    case "last_12_months": {
      const start = addMonths(monthStart, -11);
      current = { start, end: todayKey };
      previous = { start: addMonths(start, -12), end: addMonths(todayKey, -12) };
      break;
    }
  }
  return { preset, current, previous };
}

/** The 12 month keys ("YYYY-MM") ending with the month of `todayKey`. */
export function lastTwelveMonths(todayKey: string) {
  const months: string[] = [];
  for (let i = 11; i >= 0; i--) months.push(addMonths(firstOfMonth(todayKey), -i).slice(0, 7));
  return months;
}

/** Last week (Monday to Sunday before `todayKey`) and the week before it. */
export function previousWeeks(todayKey: string) {
  const weekday = (toDate(todayKey).getUTCDay() + 6) % 7; // Monday = 0
  const thisMonday = addDays(todayKey, -weekday);
  const lastWeek = { start: addDays(thisMonday, -7), end: addDays(thisMonday, -1) };
  const weekBefore = { start: addDays(thisMonday, -14), end: addDays(thisMonday, -8) };
  return { lastWeek, weekBefore };
}

// ---------------------------------------------------------------------------------------------------
// Input rows (only the fields the figures need)

export type OwnerLead = {
  createdAt: string;
  status: string;
  score: number;
  source?: string;
  leadSource?: string;
  ownerName: string;
};
export type OwnerDeal = {
  id: string;
  name: string;
  account: string;
  status: string;
  value: number;
  closeDate: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt?: string;
  ownerName: string;
  archivedAt?: string;
};
export type OwnerQuote = {
  id: string;
  quoteNumber?: string;
  organizationName: string;
  status: string;
  quoteDate: string;
  lastSentAt?: string;
  totalZar: number;
  archivedAt?: string;
};
export type OwnerInvoice = {
  id: string;
  invoiceNumber: string;
  organizationName: string;
  status: string;
  invoiceDate: string;
  paidAt?: string;
  amountPaidZar?: number;
  totalZar: number;
  ownerName: string;
  updatedAt: string;
};
export type OwnerPayment = { invoiceId: string; amountZar: number; paymentDate: string };
export type OwnerInvoiceItem = {
  invoiceId: string;
  productId: string;
  productName: string;
  quantity: number;
  lineTotalZar: number;
};
export type OwnerProduct = {
  id: string;
  name: string;
  sku: string;
  status: string;
  stockMode: string;
  stockQuantity: number;
  lowStockThreshold: number;
  priceZar: number;
};
export type OwnerTask = {
  id: string;
  title: string;
  status: string;
  dueDate: string;
  ownerName: string;
  archivedAt?: string;
};
export type OwnerSnapshot = {
  dayKey: string;
  openPipelineValue: number;
  openDealCount: number;
  outstandingZar: number;
  overdueZar: number;
};

export type OwnerData = {
  leads: OwnerLead[];
  deals: OwnerDeal[];
  quotes: OwnerQuote[];
  invoices: OwnerInvoice[];
  payments: OwnerPayment[];
  invoiceItems: OwnerInvoiceItem[];
  products: OwnerProduct[];
  /** Completed demos only. */
  demos: Array<{ completedDate?: string; salespersonName: string }>;
  tasks: OwnerTask[];
  /** Customer emails that were sent (dayKey), with the sender. */
  emails: Array<{ dayKey: string; senderName: string }>;
  whatsappSent: Array<{ sentAt: string }>;
  /** Social posts that went out (published or partly published). */
  socialPublished: Array<{ dayKey: string }>;
  snapshots: OwnerSnapshot[];
};

// ---------------------------------------------------------------------------------------------------
// Money

const CENT = 0.005;

function isBilled(invoice: OwnerInvoice) {
  return invoice.status !== "Draft" && invoice.status !== "Cancelled";
}

/** Every amount of cash received, with its day. */
export function cashEvents(invoices: OwnerInvoice[], payments: OwnerPayment[]) {
  const paidByInvoice = new Map<string, number>();
  const events: Array<{ invoiceId: string; dayKey: string; amount: number }> = [];
  const billed = new Map(invoices.filter(isBilled).map((invoice) => [invoice.id, invoice]));
  for (const payment of payments) {
    const invoice = billed.get(payment.invoiceId);
    const dayKey = dayKeyOf(payment.paymentDate);
    if (!invoice || !dayKey || payment.amountZar <= 0) continue;
    events.push({ invoiceId: invoice.id, dayKey, amount: payment.amountZar });
    paidByInvoice.set(invoice.id, (paidByInvoice.get(invoice.id) ?? 0) + payment.amountZar);
  }
  for (const invoice of billed.values()) {
    const recorded = paidByInvoice.get(invoice.id) ?? 0;
    const paid = invoice.status === "Paid" ? invoice.totalZar : (invoice.amountPaidZar ?? 0);
    const remainder = paid - recorded;
    if (remainder <= CENT) continue;
    const dayKey =
      dayKeyOf(invoice.paidAt) ?? dayKeyOf(invoice.updatedAt) ?? dayKeyOf(invoice.invoiceDate);
    if (dayKey) events.push({ invoiceId: invoice.id, dayKey, amount: remainder });
  }
  return events;
}

export type OpenInvoice = {
  id: string;
  invoiceNumber: string;
  organizationName: string;
  invoiceDate: string;
  balance: number;
  ageDays: number;
};

/** Invoices with money still owed at the end of `dayKey`. */
export function openInvoicesAt(
  invoices: OwnerInvoice[],
  events: ReturnType<typeof cashEvents>,
  dayKey: string,
): OpenInvoice[] {
  const paid = new Map<string, number>();
  for (const event of events) {
    if (event.dayKey <= dayKey) paid.set(event.invoiceId, (paid.get(event.invoiceId) ?? 0) + event.amount);
  }
  const result: OpenInvoice[] = [];
  for (const invoice of invoices) {
    const invoiceDate = dayKeyOf(invoice.invoiceDate);
    if (!isBilled(invoice) || !invoiceDate || invoiceDate > dayKey) continue;
    const balance = invoice.totalZar - (paid.get(invoice.id) ?? 0);
    if (balance <= CENT) continue;
    result.push({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      organizationName: invoice.organizationName,
      invoiceDate,
      balance,
      ageDays: daysBetween(invoiceDate, dayKey),
    });
  }
  return result;
}

function sum<T>(rows: T[], pick: (row: T) => number) {
  return rows.reduce((total, row) => total + pick(row), 0);
}

function isOpenDeal(deal: OwnerDeal) {
  return deal.status !== "Closed Won" && deal.status !== "Closed Lost";
}

/** Point-in-time balances. Live figures, unless a saved daily snapshot exists for that (past) day. */
export function balancesAt(data: OwnerData, events: ReturnType<typeof cashEvents>, dayKey: string) {
  const snapshot = data.snapshots.find((row) => row.dayKey === dayKey);
  if (snapshot) {
    return {
      openPipelineValue: snapshot.openPipelineValue,
      openDealCount: snapshot.openDealCount,
      outstandingZar: snapshot.outstandingZar,
      overdueZar: snapshot.overdueZar,
    };
  }
  const open = openInvoicesAt(data.invoices, events, dayKey);
  // Open at that day: created by then and not closed by then (closed deals carry their close date).
  const openDeals = data.deals.filter((deal) => {
    const created = dayKeyOf(deal.createdAt);
    if (!created || created > dayKey) return false;
    if (isOpenDeal(deal)) return !deal.archivedAt || (dayKeyOf(deal.archivedAt) ?? "") > dayKey;
    const closed = dayKeyOf(deal.closeDate);
    return closed !== null && closed > dayKey;
  });
  return {
    openPipelineValue: sum(openDeals, (deal) => deal.value),
    openDealCount: openDeals.length,
    outstandingZar: sum(open, (row) => row.balance),
    overdueZar: sum(
      open.filter((row) => row.ageDays > PAYMENT_TERMS_DAYS),
      (row) => row.balance,
    ),
  };
}

// ---------------------------------------------------------------------------------------------------
// Period figures

export function isQualifiedLead(lead: OwnerLead) {
  return lead.score >= 75 && lead.status !== "Disqualified";
}

function isSentQuote(quote: OwnerQuote) {
  return quote.status !== "Draft";
}

export function periodFigures(data: OwnerData, events: ReturnType<typeof cashEvents>, period: Period) {
  const leads = data.leads.filter((lead) => inPeriod(lead.createdAt, period));
  const won = data.deals.filter(
    (deal) => deal.status === "Closed Won" && inPeriod(deal.closeDate, period),
  );
  const lost = data.deals.filter(
    (deal) => deal.status === "Closed Lost" && inPeriod(deal.closeDate, period),
  );
  const quotes = data.quotes.filter(
    (quote) => isSentQuote(quote) && inPeriod(quote.lastSentAt ?? quote.quoteDate, period),
  );
  const wonValue = sum(won, (deal) => deal.value);
  return {
    revenue: sum(
      data.invoices.filter((invoice) => isBilled(invoice) && inPeriod(invoice.invoiceDate, period)),
      (invoice) => invoice.totalZar,
    ),
    cash: sum(
      events.filter((event) => event.dayKey >= period.start && event.dayKey <= period.end),
      (event) => event.amount,
    ),
    newLeads: leads.length,
    qualifiedLeads: leads.filter(isQualifiedLead).length,
    dealsCreated: data.deals.filter((deal) => inPeriod(deal.createdAt, period)).length,
    dealsWon: won.length,
    dealsWonValue: wonValue,
    dealsLost: lost.length,
    winRate: won.length + lost.length > 0 ? won.length / (won.length + lost.length) : null,
    averageDealSize: won.length > 0 ? wonValue / won.length : null,
    quotesSent: quotes.length,
    quotesSentValue: sum(quotes, (quote) => quote.totalZar),
    demosCompleted: data.demos.filter((demo) => inPeriod(demo.completedDate, period)).length,
    emailsSent: data.emails.filter((email) => inPeriod(email.dayKey, period)).length,
    whatsappSent: data.whatsappSent.filter((row) => inPeriod(row.sentAt, period)).length,
    socialPosts: data.socialPublished.filter((row) => inPeriod(row.dayKey, period)).length,
  };
}
export type PeriodFigures = ReturnType<typeof periodFigures>;

/** Relative change, or null when there is nothing to compare with. */
export function change(current: number | null, previous: number | null) {
  if (current === null || previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

// ---------------------------------------------------------------------------------------------------
// Trends

export function monthlyTrend(data: OwnerData, events: ReturnType<typeof cashEvents>, todayKey: string) {
  return lastTwelveMonths(todayKey).map((month) => {
    const start = `${month}-01`;
    const monthEnd = lastOfMonth(start);
    const end = monthEnd < todayKey ? monthEnd : todayKey;
    const figures = periodFigures(data, events, { start, end });
    const balances = balancesAt(data, events, end);
    return {
      month,
      revenue: figures.revenue,
      cash: figures.cash,
      newLeads: figures.newLeads,
      dealsWon: figures.dealsWon,
      dealsWonValue: figures.dealsWonValue,
      quotesSentValue: figures.quotesSentValue,
      openPipelineValue: balances.openPipelineValue,
      outstandingZar: balances.outstandingZar,
    };
  });
}
export type MonthlyTrendRow = ReturnType<typeof monthlyTrend>[number];

// ---------------------------------------------------------------------------------------------------
// Breakdowns

export function agedReceivables(open: OpenInvoice[]) {
  const buckets = [
    { label: "0–30 days", min: 0, max: 30, amount: 0, count: 0 },
    { label: "31–60 days", min: 31, max: 60, amount: 0, count: 0 },
    { label: "61–90 days", min: 61, max: 90, amount: 0, count: 0 },
    { label: "90+ days", min: 91, max: Number.POSITIVE_INFINITY, amount: 0, count: 0 },
  ];
  for (const row of open) {
    const bucket = buckets.find((b) => row.ageDays >= b.min && row.ageDays <= b.max) ?? buckets[0];
    bucket.amount += row.balance;
    bucket.count += 1;
  }
  return buckets.map(({ label, amount, count }) => ({ label, amount, count }));
}

export function topDebtors(open: OpenInvoice[], limit = 5) {
  const byCustomer = new Map<string, { name: string; amount: number; invoices: number; oldestDays: number }>();
  for (const row of open) {
    const name = row.organizationName.trim() || "Unknown customer";
    const key = name.toLowerCase();
    const current = byCustomer.get(key) ?? { name, amount: 0, invoices: 0, oldestDays: 0 };
    current.amount += row.balance;
    current.invoices += 1;
    current.oldestDays = Math.max(current.oldestDays, row.ageDays);
    byCustomer.set(key, current);
  }
  return [...byCustomer.values()].sort((a, b) => b.amount - a.amount).slice(0, limit);
}

/** Products sold on invoices in the period that are paid or partly paid (pre-tax line totals). */
export function topProducts(data: OwnerData, period: Period, limit = 8) {
  const counted = new Set(
    data.invoices
      .filter(
        (invoice) =>
          (invoice.status === "Paid" || invoice.status === "Partially Paid") &&
          inPeriod(invoice.invoiceDate, period),
      )
      .map((invoice) => invoice.id),
  );
  const byProduct = new Map<string, { productId: string; name: string; revenue: number; units: number }>();
  for (const item of data.invoiceItems) {
    if (!counted.has(item.invoiceId)) continue;
    const current = byProduct.get(item.productId) ?? {
      productId: item.productId,
      name: item.productName,
      revenue: 0,
      units: 0,
    };
    current.revenue += item.lineTotalZar;
    current.units += item.quantity;
    byProduct.set(item.productId, current);
  }
  return [...byProduct.values()].sort((a, b) => b.revenue - a.revenue || b.units - a.units).slice(0, limit);
}

export function leadSources(data: OwnerData, period: Period, limit = 6) {
  const counts = new Map<string, { source: string; count: number }>();
  for (const lead of data.leads) {
    if (!inPeriod(lead.createdAt, period)) continue;
    const source = (lead.leadSource || lead.source || "").trim() || "Unknown";
    const key = source.toLowerCase();
    const current = counts.get(key) ?? { source, count: 0 };
    current.count += 1;
    counts.set(key, current);
  }
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count);
  if (sorted.length <= limit) return sorted;
  const rest = sorted.slice(limit - 1);
  return [...sorted.slice(0, limit - 1), { source: "Other", count: sum(rest, (row) => row.count) }];
}

export function funnel(figures: PeriodFigures) {
  return [
    { stage: "New leads", count: figures.newLeads },
    { stage: "Qualified", count: figures.qualifiedLeads },
    { stage: "Demos given", count: figures.demosCompleted },
    { stage: "Deals opened", count: figures.dealsCreated },
    { stage: "Deals won", count: figures.dealsWon },
  ];
}

function isOverdueTask(task: OwnerTask, todayKey: string) {
  if (task.archivedAt || task.status === "Done") return false;
  const due = dayKeyOf(task.dueDate);
  return task.status === "Overdue" || (due !== null && due < todayKey);
}

/** One row per salesperson (matched by name, ignoring case). */
export function teamRows(data: OwnerData, period: Period, todayKey: string) {
  type Row = {
    name: string;
    dealsWon: number;
    dealsWonValue: number;
    revenue: number;
    newLeads: number;
    emailsSent: number;
    overdueTasks: number;
  };
  const rows = new Map<string, Row>();
  const row = (rawName: string) => {
    const name = rawName.trim() || "Unassigned";
    const key = name.toLowerCase();
    let current = rows.get(key);
    if (!current) {
      current = { name, dealsWon: 0, dealsWonValue: 0, revenue: 0, newLeads: 0, emailsSent: 0, overdueTasks: 0 };
      rows.set(key, current);
    }
    return current;
  };
  for (const deal of data.deals) {
    if (deal.status === "Closed Won" && inPeriod(deal.closeDate, period)) {
      const r = row(deal.ownerName);
      r.dealsWon += 1;
      r.dealsWonValue += deal.value;
    }
  }
  for (const invoice of data.invoices) {
    if (isBilled(invoice) && inPeriod(invoice.invoiceDate, period)) row(invoice.ownerName).revenue += invoice.totalZar;
  }
  for (const lead of data.leads) if (inPeriod(lead.createdAt, period)) row(lead.ownerName).newLeads += 1;
  for (const email of data.emails) if (inPeriod(email.dayKey, period)) row(email.senderName).emailsSent += 1;
  for (const task of data.tasks) if (isOverdueTask(task, todayKey)) row(task.ownerName).overdueTasks += 1;
  return [...rows.values()]
    .filter((r) => r.dealsWon || r.revenue || r.newLeads || r.emailsSent || r.overdueTasks)
    .sort(
      (a, b) =>
        b.revenue - a.revenue ||
        b.dealsWonValue - a.dealsWonValue ||
        b.newLeads - a.newLeads ||
        a.name.localeCompare(b.name),
    );
}

export function lowStockProducts(products: OwnerProduct[]) {
  return products
    .filter(
      (product) =>
        product.status === "Active" &&
        (product.stockMode === "Out of stock" ||
          (product.stockMode === "Tracked" && product.stockQuantity <= product.lowStockThreshold)),
    )
    .map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      stockQuantity: product.stockMode === "Out of stock" ? 0 : product.stockQuantity,
      lowStockThreshold: product.lowStockThreshold,
    }))
    .sort((a, b) => a.stockQuantity - b.stockQuantity || a.name.localeCompare(b.name));
}

export function stockValue(products: OwnerProduct[]) {
  return sum(
    products.filter((p) => p.status === "Active" && p.stockMode === "Tracked" && p.stockQuantity > 0),
    (p) => p.stockQuantity * p.priceZar,
  );
}

// ---------------------------------------------------------------------------------------------------
// Needs attention

export type AlertKind = "overdue_invoice" | "stale_deal" | "quote_waiting" | "low_stock" | "overdue_task";
export type AlertItem = { id: string; title: string; detail: string; amount?: number };
export type AlertGroup = { kind: AlertKind; label: string; total: number; amount: number; items: AlertItem[] };

const RAND = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 0 });
export function formatZar(value: number) {
  return RAND.format(Math.round(value));
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

export function attentionGroups(data: OwnerData, open: OpenInvoice[], todayKey: string): AlertGroup[] {
  const overdueInvoices = open
    .filter((row) => row.ageDays > PAYMENT_TERMS_DAYS)
    .sort((a, b) => b.balance - a.balance);
  const staleDeals = data.deals
    .filter((deal) => isOpenDeal(deal) && !deal.archivedAt)
    .map((deal) => {
      const last = dayKeyOf(deal.lastActivityAt) ?? dayKeyOf(deal.updatedAt) ?? dayKeyOf(deal.createdAt);
      return { deal, idleDays: last ? daysBetween(last, todayKey) : 0 };
    })
    .filter((row) => row.idleDays >= STALE_DEAL_DAYS)
    .sort((a, b) => b.deal.value - a.deal.value || b.idleDays - a.idleDays);
  const waitingQuotes = data.quotes
    .filter((quote) => quote.status === "Sent" && !quote.archivedAt)
    .map((quote) => {
      const sent = dayKeyOf(quote.lastSentAt) ?? dayKeyOf(quote.quoteDate);
      return { quote, waitingDays: sent ? daysBetween(sent, todayKey) : 0 };
    })
    .filter((row) => row.waitingDays >= QUOTE_FOLLOW_UP_DAYS)
    .sort((a, b) => b.quote.totalZar - a.quote.totalZar);
  const lowStock = lowStockProducts(data.products);
  const overdueTasks = data.tasks
    .filter((task) => isOverdueTask(task, todayKey))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const groups: AlertGroup[] = [
    {
      kind: "overdue_invoice",
      label: "Overdue invoices",
      total: overdueInvoices.length,
      amount: sum(overdueInvoices, (row) => row.balance),
      items: overdueInvoices.slice(0, ALERT_LIST_LIMIT).map((row) => ({
        id: row.id,
        title: `${row.invoiceNumber} · ${row.organizationName}`,
        detail: `${formatZar(row.balance)} owed, invoiced ${plural(row.ageDays, "day")} ago`,
        amount: row.balance,
      })),
    },
    {
      kind: "stale_deal",
      label: `Deals with no activity for ${STALE_DEAL_DAYS}+ days`,
      total: staleDeals.length,
      amount: sum(staleDeals, (row) => row.deal.value),
      items: staleDeals.slice(0, ALERT_LIST_LIMIT).map(({ deal, idleDays }) => ({
        id: deal.id,
        title: `${deal.name} · ${deal.account}`,
        detail: `${formatZar(deal.value)} · ${deal.ownerName || "Unassigned"} · quiet for ${plural(idleDays, "day")}`,
        amount: deal.value,
      })),
    },
    {
      kind: "quote_waiting",
      label: `Quotes waiting for a reply (${QUOTE_FOLLOW_UP_DAYS}+ days)`,
      total: waitingQuotes.length,
      amount: sum(waitingQuotes, (row) => row.quote.totalZar),
      items: waitingQuotes.slice(0, ALERT_LIST_LIMIT).map(({ quote, waitingDays }) => ({
        id: quote.id,
        title: `${quote.quoteNumber ?? "Quote"} · ${quote.organizationName}`,
        detail: `${formatZar(quote.totalZar)} · sent ${plural(waitingDays, "day")} ago`,
        amount: quote.totalZar,
      })),
    },
    {
      kind: "low_stock",
      label: "Low or out-of-stock products",
      total: lowStock.length,
      amount: 0,
      items: lowStock.slice(0, ALERT_LIST_LIMIT).map((product) => ({
        id: product.id,
        title: product.name,
        detail:
          product.stockQuantity <= 0
            ? "Out of stock"
            : `${product.stockQuantity} left (reorder at ${product.lowStockThreshold})`,
      })),
    },
    {
      kind: "overdue_task",
      label: "Overdue tasks",
      total: overdueTasks.length,
      amount: 0,
      items: overdueTasks.slice(0, ALERT_LIST_LIMIT).map((task) => ({
        id: task.id,
        title: task.title,
        detail: `${task.ownerName || "Unassigned"} · due ${task.dueDate.slice(0, 10)}`,
      })),
    },
  ];
  return groups;
}

// ---------------------------------------------------------------------------------------------------
// Targets

export type OwnerTargets = { revenueZar?: number; newLeads?: number; dealsWon?: number };

/** Progress against a monthly target, with the pace expected by today. */
export function targetPace(target: number | undefined, actual: number, monthKey: string, todayKey: string) {
  if (!target || target <= 0) return null;
  const monthStart = `${monthKey}-01`;
  const monthDays = daysBetween(monthStart, lastOfMonth(monthStart)) + 1;
  const elapsed =
    todayKey < monthStart ? 0 : todayKey.slice(0, 7) > monthKey ? monthDays : daysBetween(monthStart, todayKey) + 1;
  const expected = (target * elapsed) / monthDays;
  const progress = actual / target;
  const status: "achieved" | "on_pace" | "behind" =
    actual >= target ? "achieved" : actual >= expected ? "on_pace" : "behind";
  return {
    target,
    actual,
    progress,
    expected,
    gap: Math.max(0, expected - actual),
    status,
    daysLeft: monthDays - elapsed,
  };
}

// ---------------------------------------------------------------------------------------------------
// Whole overview

export function buildOwnerOverview(input: {
  data: OwnerData;
  preset: OwnerPreset;
  todayKey: string;
  targets: OwnerTargets | null;
}) {
  const { data, preset, todayKey } = input;
  const periods = resolveOwnerPeriods(preset, todayKey);
  const events = cashEvents(data.invoices, data.payments);
  const current = periodFigures(data, events, periods.current);
  const previous = periodFigures(data, events, periods.previous);
  const balancesNow = balancesAt(data, events, periods.current.end);
  const balancesBefore = balancesAt(data, events, periods.previous.end);
  const openNow = openInvoicesAt(data.invoices, events, todayKey);
  const monthKey = todayKey.slice(0, 7);
  const thisMonth = periodFigures(data, events, { start: `${monthKey}-01`, end: todayKey });

  const kpis = {
    revenue: { value: current.revenue, previous: previous.revenue },
    cash: { value: current.cash, previous: previous.cash },
    outstanding: {
      value: balancesNow.outstandingZar,
      previous: balancesBefore.outstandingZar,
      overdue: balancesNow.overdueZar,
    },
    dealsWon: {
      value: current.dealsWon,
      previous: previous.dealsWon,
      amount: current.dealsWonValue,
      previousAmount: previous.dealsWonValue,
    },
    winRate: { value: current.winRate, previous: previous.winRate },
    newLeads: { value: current.newLeads, previous: previous.newLeads },
    quotesSent: {
      value: current.quotesSent,
      previous: previous.quotesSent,
      amount: current.quotesSentValue,
      previousAmount: previous.quotesSentValue,
    },
    averageDealSize: { value: current.averageDealSize, previous: previous.averageDealSize },
    openPipeline: {
      value: balancesNow.openPipelineValue,
      previous: balancesBefore.openPipelineValue,
      count: balancesNow.openDealCount,
    },
  };

  return {
    todayKey,
    preset,
    period: periods.current,
    previousPeriod: periods.previous,
    kpis,
    targets: {
      monthKey,
      revenue: targetPace(input.targets?.revenueZar, thisMonth.revenue, monthKey, todayKey),
      newLeads: targetPace(input.targets?.newLeads, thisMonth.newLeads, monthKey, todayKey),
      dealsWon: targetPace(input.targets?.dealsWon, thisMonth.dealsWon, monthKey, todayKey),
      saved: input.targets ?? {},
    },
    trend: monthlyTrend(data, events, todayKey),
    funnel: funnel(current),
    receivables: {
      buckets: agedReceivables(openNow),
      topDebtors: topDebtors(openNow),
      total: sum(openNow, (row) => row.balance),
    },
    products: {
      top: topProducts(data, periods.current),
      lowStock: lowStockProducts(data.products).slice(0, 8),
      stockValue: stockValue(data.products),
    },
    team: teamRows(data, periods.current, todayKey),
    activity: {
      current: {
        emailsSent: current.emailsSent,
        whatsappSent: current.whatsappSent,
        socialPosts: current.socialPosts,
        demosCompleted: current.demosCompleted,
      },
      previous: {
        emailsSent: previous.emailsSent,
        whatsappSent: previous.whatsappSent,
        socialPosts: previous.socialPosts,
        demosCompleted: previous.demosCompleted,
      },
      leadSources: leadSources(data, periods.current),
    },
    attention: attentionGroups(data, openNow, todayKey),
  };
}
export type OwnerOverview = ReturnType<typeof buildOwnerOverview>;

/** The day's balances saved by the nightly snapshot. */
export function snapshotFor(data: OwnerData, dayKey: string) {
  const events = cashEvents(data.invoices, data.payments);
  const live = balancesAt({ ...data, snapshots: [] }, events, dayKey);
  return { dayKey, ...live, stockValueZar: stockValue(data.products) };
}

// ---------------------------------------------------------------------------------------------------
// Weekly digest and AI summary inputs

export function weeklyDigestFigures(data: OwnerData, todayKey: string, targets: OwnerTargets | null) {
  const { lastWeek, weekBefore } = previousWeeks(todayKey);
  const events = cashEvents(data.invoices, data.payments);
  const monthKey = todayKey.slice(0, 7);
  const thisMonth = periodFigures(data, events, { start: `${monthKey}-01`, end: todayKey });
  const open = openInvoicesAt(data.invoices, events, todayKey);
  return {
    lastWeek,
    current: periodFigures(data, events, lastWeek),
    previous: periodFigures(data, events, weekBefore),
    balances: balancesAt(data, events, todayKey),
    revenueTarget: targetPace(targets?.revenueZar, thisMonth.revenue, monthKey, todayKey),
    monthRevenue: thisMonth.revenue,
    attention: attentionGroups(data, open, todayKey).filter((group) => group.total > 0),
  };
}
export type WeeklyDigestFigures = ReturnType<typeof weeklyDigestFigures>;

function pct(value: number | null) {
  return value === null ? "n/a" : `${value >= 0 ? "+" : ""}${Math.round(value * 100)}%`;
}

/**
 * The numbers the AI summary is written from: totals only, no customer or contact details.
 */
export function summaryFacts(overview: OwnerOverview) {
  const k = overview.kpis;
  const lines = [
    `Period: ${overview.period.start} to ${overview.period.end}, compared with ${overview.previousPeriod.start} to ${overview.previousPeriod.end}.`,
    `Revenue invoiced: ${formatZar(k.revenue.value)} (${pct(change(k.revenue.value, k.revenue.previous))}).`,
    `Cash collected: ${formatZar(k.cash.value)} (${pct(change(k.cash.value, k.cash.previous))}).`,
    `Outstanding: ${formatZar(k.outstanding.value)}, of which overdue ${formatZar(k.outstanding.overdue)}.`,
    `Deals won: ${k.dealsWon.value} worth ${formatZar(k.dealsWon.amount)} (count ${pct(change(k.dealsWon.value, k.dealsWon.previous))}).`,
    `Win rate: ${k.winRate.value === null ? "n/a" : `${Math.round(k.winRate.value * 100)}%`} (before: ${k.winRate.previous === null ? "n/a" : `${Math.round(k.winRate.previous * 100)}%`}).`,
    `New leads: ${k.newLeads.value} (${pct(change(k.newLeads.value, k.newLeads.previous))}).`,
    `Quotes sent: ${k.quotesSent.value} worth ${formatZar(k.quotesSent.amount)}.`,
    `Open pipeline: ${k.openPipeline.count} deals worth ${formatZar(k.openPipeline.value)}.`,
    `Average deal size: ${k.averageDealSize.value === null ? "n/a" : formatZar(k.averageDealSize.value)}.`,
  ];
  const t = overview.targets;
  if (t.revenue) {
    lines.push(
      `This month's revenue target ${formatZar(t.revenue.target)}: ${formatZar(t.revenue.actual)} so far, ${t.revenue.status.replace("_", " ")}.`,
    );
  }
  const top = overview.products.top.slice(0, 3).map((p) => `${p.name} (${formatZar(p.revenue)})`);
  if (top.length) lines.push(`Top products: ${top.join(", ")}.`);
  for (const group of overview.attention) {
    if (group.total > 0) {
      lines.push(`${group.label}: ${group.total}${group.amount > 0 ? ` (${formatZar(group.amount)})` : ""}.`);
    }
  }
  return lines.join("\n");
}
