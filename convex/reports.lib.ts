export type ReportDatePreset =
  | "year_to_date"
  | "last_30_days"
  | "last_90_days"
  | "last_6_months"
  | "last_12_months"
  | "all_time"
  | "custom";

export type ResolvedReportRange = {
  preset: ReportDatePreset;
  startDate: string | null;
  endDate: string | null;
};

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function parseDateKey(value: string | undefined | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || dateKey(parsed) !== value ? null : parsed;
}

function shiftDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function resolveReportDateRange(
  preset: ReportDatePreset,
  todayKey: string,
  customStart?: string,
  customEnd?: string,
): ResolvedReportRange {
  const today = parseDateKey(todayKey);
  if (!today) throw new Error("The current report date is invalid.");
  if (preset === "all_time") return { preset, startDate: null, endDate: null };
  if (preset === "custom") {
    const start = parseDateKey(customStart);
    const end = parseDateKey(customEnd);
    if (!start || !end) throw new Error("Choose a valid report start and end date.");
    if (start > end) throw new Error("The report start date cannot be after the end date.");
    return { preset, startDate: dateKey(start), endDate: dateKey(end) };
  }

  let start = today;
  if (preset === "year_to_date") start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  if (preset === "last_30_days") start = shiftDays(today, -29);
  if (preset === "last_90_days") start = shiftDays(today, -89);
  if (preset === "last_6_months") {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));
  }
  if (preset === "last_12_months") {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  }
  return { preset, startDate: dateKey(start), endDate: todayKey };
}

export function recordDateKey(value: string | undefined | null) {
  if (!value) return null;
  const candidate = value.slice(0, 10);
  return parseDateKey(candidate) ? candidate : null;
}

export function isDateInReportRange(value: string | undefined | null, range: ResolvedReportRange) {
  const key = recordDateKey(value);
  if (!key) return false;
  if (range.startDate && key < range.startDate) return false;
  if (range.endDate && key > range.endDate) return false;
  return true;
}

export function buildProductSalesBreakdown<
  TInvoice extends { _id: unknown; status: string },
  TItem extends {
    invoiceId: unknown;
    productId: unknown;
    productName: string;
    quantity: number;
    lineTotalZar: number;
    createdAt: string;
  },
>(invoices: TInvoice[], items: TItem[]) {
  const paidInvoiceIds = new Set(
    invoices.filter((invoice) => invoice.status === "Paid").map((invoice) => String(invoice._id)),
  );
  const grouped = new Map<
    string,
    {
      productId: string;
      productName: string;
      revenue: number;
      units: number;
      invoiceIds: Set<string>;
      latestSnapshotAt: string;
    }
  >();

  for (const item of items) {
    const invoiceId = String(item.invoiceId);
    if (!paidInvoiceIds.has(invoiceId)) continue;
    const productId = String(item.productId);
    const current = grouped.get(productId) ?? {
      productId,
      productName: item.productName,
      revenue: 0,
      units: 0,
      invoiceIds: new Set<string>(),
      latestSnapshotAt: item.createdAt,
    };
    current.revenue += item.lineTotalZar;
    current.units += item.quantity;
    current.invoiceIds.add(invoiceId);
    if (item.createdAt >= current.latestSnapshotAt) {
      current.productName = item.productName;
      current.latestSnapshotAt = item.createdAt;
    }
    grouped.set(productId, current);
  }

  const totalRevenue = Array.from(grouped.values()).reduce((sum, item) => sum + item.revenue, 0);
  return Array.from(grouped.values())
    .map((item) => ({
      productId: item.productId,
      productName: item.productName,
      revenue: item.revenue,
      units: item.units,
      invoiceCount: item.invoiceIds.size,
      share: totalRevenue > 0 ? item.revenue / totalRevenue : 0,
    }))
    .sort(
      (left, right) =>
        right.revenue - left.revenue || left.productName.localeCompare(right.productName),
    );
}

type ConversionLead = { _id: string; primaryOpportunityId?: string };
type ConversionDeal = { _id: string; status: string; sourceLeadId?: string };
type ConversionDemo = {
  _id: string;
  status: string;
  completedDate?: string;
  sourceLeadId?: string;
  sourceDealId?: string;
};

/**
 * Lead-to-demo: leads in the period that have at least one completed demo (linked directly or
 * through a Deal's source Lead). Demo-to-win: completed demos in the period whose linked deal,
 * or the lead's opportunity, is Closed Won. `deals` must be the full deal list, not period-filtered.
 */
export function buildDemoConversions(input: {
  leads: ConversionLead[];
  /** Every lead (any period), used to find a demo's lead's primary opportunity. */
  allLeads: ConversionLead[];
  allCompletedDemos: ConversionDemo[];
  periodDemos: ConversionDemo[];
  deals: ConversionDeal[];
}) {
  const dealsById = new Map(input.deals.map((deal) => [String(deal._id), deal]));
  const wonLeadIds = new Set(
    input.deals
      .filter((deal) => deal.status === "Closed Won" && deal.sourceLeadId)
      .map((deal) => String(deal.sourceLeadId)),
  );
  const periodLeadIds = new Set(input.leads.map((lead) => String(lead._id)));
  const primaryByLeadId = new Map(
    input.allLeads.map((lead) => [String(lead._id), lead.primaryOpportunityId]),
  );
  const isCompleted = (demo: ConversionDemo) => demo.status === "Completed" && Boolean(demo.completedDate);
  const demoLeadId = (demo: ConversionDemo) => {
    if (demo.sourceLeadId) return String(demo.sourceLeadId);
    const deal = demo.sourceDealId ? dealsById.get(String(demo.sourceDealId)) : undefined;
    return deal?.sourceLeadId ? String(deal.sourceLeadId) : null;
  };

  const leadsWithDemo = new Set<string>();
  for (const demo of input.allCompletedDemos) {
    if (!isCompleted(demo)) continue;
    const leadId = demoLeadId(demo);
    if (leadId && periodLeadIds.has(leadId)) leadsWithDemo.add(leadId);
  }

  const completedDemos = input.periodDemos.filter(isCompleted);
  const wonDemos = completedDemos.filter((demo) => {
    const directDeal = demo.sourceDealId ? dealsById.get(String(demo.sourceDealId)) : undefined;
    if (directDeal?.status === "Closed Won") return true;
    const leadId = demoLeadId(demo);
    if (!leadId) return false;
    if (wonLeadIds.has(leadId)) return true;
    const primaryId = primaryByLeadId.get(leadId);
    return primaryId ? dealsById.get(String(primaryId))?.status === "Closed Won" : false;
  }).length;

  return {
    leadToDemo: {
      leadCount: input.leads.length,
      leadsWithDemo: leadsWithDemo.size,
      rate: input.leads.length > 0 ? leadsWithDemo.size / input.leads.length : 0,
    },
    demoToWin: {
      demoCount: completedDemos.length,
      wonDemos,
      rate: completedDemos.length > 0 ? wonDemos / completedDemos.length : 0,
    },
  };
}
