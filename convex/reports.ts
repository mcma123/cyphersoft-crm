import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { chosenSalesperson, listSalespeople } from "./salespeople";
import {
  buildDemoConversions,
  buildProductSalesBreakdown,
  isDateInReportRange,
  resolveReportDateRange,
  type ReportDatePreset,
} from "./reports.lib";
import { buildMetaAdConversions } from "./metaAdReport.lib";

type Viewer = Doc<"users">;
type Lead = Doc<"crm_leads">;
type Deal = Doc<"crm_deals">;

const DASHBOARD_VERSION = 1;
const widgetKeys = [
  "invoice_revenue",
  "lead_conversion",
  "lead_demo_conversion",
  "demo_win_conversion",
  "open_pipeline",
  "top_performer",
  "revenue_trend",
  "conversion_funnel",
  "rep_performance",
  "product_sales_breakdown",
] as const;
const visualizations = [
  "kpi",
  "bar",
  "horizontal_bar",
  "stacked_bar",
  "line",
  "area",
  "pie",
  "donut",
  "table",
] as const;
type WidgetKey = (typeof widgetKeys)[number];
type Visualization = (typeof visualizations)[number];

const allowedVisualizations: Record<WidgetKey, readonly Visualization[]> = {
  invoice_revenue: ["kpi"],
  lead_conversion: ["kpi"],
  lead_demo_conversion: ["kpi"],
  demo_win_conversion: ["kpi"],
  open_pipeline: ["kpi"],
  top_performer: ["kpi"],
  revenue_trend: ["area", "line", "bar", "table"],
  conversion_funnel: ["horizontal_bar", "bar", "table"],
  rep_performance: ["stacked_bar", "bar", "table"],
  product_sales_breakdown: ["horizontal_bar", "bar", "pie", "donut", "table"],
};

const defaultWidgets = [
  { key: "invoice_revenue", visualization: "kpi", size: "small" },
  { key: "lead_conversion", visualization: "kpi", size: "small" },
  { key: "lead_demo_conversion", visualization: "kpi", size: "small" },
  { key: "demo_win_conversion", visualization: "kpi", size: "small" },
  { key: "open_pipeline", visualization: "kpi", size: "small" },
  { key: "top_performer", visualization: "kpi", size: "small" },
  { key: "revenue_trend", visualization: "area", size: "medium" },
  { key: "conversion_funnel", visualization: "horizontal_bar", size: "medium" },
  { key: "rep_performance", visualization: "stacked_bar", size: "full" },
  { key: "product_sales_breakdown", visualization: "horizontal_bar", size: "full" },
] as const;

const datePresetValidator = v.union(
  v.literal("year_to_date"),
  v.literal("last_30_days"),
  v.literal("last_90_days"),
  v.literal("last_6_months"),
  v.literal("last_12_months"),
  v.literal("all_time"),
  v.literal("custom"),
);

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

function firstToken(value: string) {
  return value.trim().split(/\s+/)[0] ?? value.trim();
}

async function requireViewer(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

function canSeeAllRecords(viewer: Viewer) {
  return viewer.profileKey === "admin" || viewer.profileKey === "sales_manager";
}

function matchesViewer(viewer: Viewer, ownerName?: string, ownerUserId?: string) {
  if (!ownerName && !ownerUserId) return false;
  if (ownerUserId) return ownerUserId === viewer._id;
  const viewerKeys = new Set([
    normalizeIdentity(viewer.fullName),
    normalizeIdentity(firstToken(viewer.fullName)),
    normalizeIdentity(viewer.username),
  ]);
  return ownerName ? viewerKeys.has(normalizeIdentity(ownerName)) : false;
}

/**
 * Salespeople see their own records. Admins and Sales Managers see everyone's, or only the
 * chosen salesperson's (`subject`) when they filter by one.
 */
function scopeRecords<T extends { ownerName?: string; ownerUserId?: string }>(
  viewer: Viewer,
  records: T[],
  subject: Viewer | null = null,
) {
  const owner = canSeeAllRecords(viewer) ? subject : viewer;
  return owner ? records.filter((record) => matchesViewer(owner, record.ownerName, record.ownerUserId)) : records;
}

function localTodayKey(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function monthKey(value: string) {
  return value.slice(0, 7);
}

function monthLabel(key: string) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

function buildMonthKeys(startDate: string | null, endDate: string | null, invoiceDates: string[]) {
  let start = startDate;
  let end = endDate;
  if (!start || !end) {
    const valid = invoiceDates
      .map((date) => date.slice(0, 10))
      .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
      .sort();
    start = valid[0] ?? localTodayKey("UTC");
    end = valid.at(-1) ?? start;
  }
  const cursor = new Date(`${start.slice(0, 7)}-01T00:00:00.000Z`);
  const last = new Date(`${end.slice(0, 7)}-01T00:00:00.000Z`);
  const result: string[] = [];
  while (cursor <= last && result.length < 120) {
    result.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}

function isQualifiedLead(lead: Lead) {
  return lead.score >= 75 && lead.status !== "Disqualified";
}
function isProposalStage(deal: Deal) {
  return ["Quote Sent", "Approved", "Proposal", "Negotiation", "Closing", "Closed Won"].includes(
    deal.stage,
  );
}
function isNegotiationStage(deal: Deal) {
  return ["Approved", "Negotiation", "Closing", "Closed Won"].includes(deal.stage);
}
function isWonDeal(deal: Deal) {
  return deal.status === "Closed Won";
}
function isOpenDeal(deal: Deal) {
  return deal.status !== "Closed Won" && deal.status !== "Closed Lost";
}

export const getOverview = query({
  args: {
    dateRange: v.object({
      preset: datePresetValidator,
      startDate: v.optional(v.string()),
      endDate: v.optional(v.string()),
    }),
    // Admins and Sales Managers: show one salesperson's work (ignored for everyone else).
    salespersonUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const subject = await chosenSalesperson(ctx, canSeeAllRecords(viewer), args.salespersonUserId);
    const timeZone = await getWorkspaceTimeZone(ctx);
    let range;
    try {
      range = resolveReportDateRange(
        args.dateRange.preset as ReportDatePreset,
        localTodayKey(timeZone),
        args.dateRange.startDate,
        args.dateRange.endDate,
      );
    } catch (error) {
      throw new ConvexError(
        error instanceof Error ? error.message : "The report date range is invalid.",
      );
    }

    const allLeads = await ctx.db.query("crm_leads").collect();
    const allDeals = await ctx.db.query("crm_deals").collect();
    const leads = scopeRecords(viewer, allLeads, subject).filter((record) =>
      isDateInReportRange(record.createdAt, range),
    );
    const deals = scopeRecords(
      viewer,
      allDeals.map((record) => ({
        ...record,
        ownerUserId: record.createdByUserId,
      })),
      subject,
    ).filter((record) => isDateInReportRange(record.closeDate, range));
    const invoices = scopeRecords(
      viewer,
      (await ctx.db.query("crm_invoices").collect())
        .filter((record) => record.status !== "Cancelled")
        .map((record) => ({ ...record, ownerUserId: record.createdByUserId })),
      subject,
    ).filter((record) => isDateInReportRange(record.invoiceDate, range));

    const invoiceIds = new Set(invoices.map((invoice) => String(invoice._id)));
    const invoiceItems = (await ctx.db.query("crm_invoice_items").collect()).filter((item) =>
      invoiceIds.has(String(item.invoiceId)),
    );
    const productSales = buildProductSalesBreakdown(invoices, invoiceItems);
    // Demo conversions: leads reaching a completed demo, and completed demos (credited to the
    // demo's salesperson, on its completed date) whose opportunity was won.
    const completedDemos = await ctx.db
      .query("crm_demos")
      .withIndex("by_status", (index) => index.eq("status", "Completed"))
      .collect();
    const periodDemos = scopeRecords(
      viewer,
      completedDemos.map((demo) => ({
        ...demo,
        ownerName: demo.salespersonName,
        ownerUserId: demo.salespersonUserId,
      })),
      subject,
    ).filter((demo) => isDateInReportRange(demo.completedDate, range));
    const demoConversions = buildDemoConversions({
      leads,
      allLeads,
      allCompletedDemos: completedDemos,
      periodDemos,
      deals: allDeals,
    });
    const qualifiedLeads = leads.filter(isQualifiedLead);
    const proposalDeals = deals.filter(isProposalStage);
    const negotiationDeals = deals.filter(isNegotiationStage);
    const wonDeals = deals.filter(isWonDeal);
    const openDeals = deals.filter(isOpenDeal);

    const monthKeys = buildMonthKeys(
      range.startDate,
      range.endDate,
      invoices.map((invoice) => invoice.invoiceDate),
    );
    const revenueMap = new Map(monthKeys.map((key) => [key, 0]));
    for (const invoice of invoices) {
      const key = monthKey(invoice.invoiceDate);
      if (revenueMap.has(key)) revenueMap.set(key, (revenueMap.get(key) ?? 0) + invoice.totalZar);
    }

    const reps = new Map<
      string,
      { rep: string; closed: number; pipeline: number; wonRevenue: number }
    >();
    for (const deal of deals) {
      const rep = deal.ownerName.trim() || "Unassigned";
      const current = reps.get(rep) ?? { rep, closed: 0, pipeline: 0, wonRevenue: 0 };
      if (isWonDeal(deal)) {
        current.closed += 1;
        current.wonRevenue += deal.value;
      } else if (isOpenDeal(deal)) current.pipeline += 1;
      reps.set(rep, current);
    }
    const repPerformance = Array.from(reps.values()).sort(
      (left, right) =>
        right.closed - left.closed ||
        right.pipeline - left.pipeline ||
        right.wonRevenue - left.wonRevenue ||
        left.rep.localeCompare(right.rep),
    );
    const topPerformer = repPerformance[0] ?? null;

    return {
      generatedAt: new Date().toISOString(),
      timeZone,
      viewerScope: canSeeAllRecords(viewer) ? "organization" : "personal",
      salespeople: canSeeAllRecords(viewer) ? await listSalespeople(ctx) : [],
      salespersonUserId: subject?._id ?? null,
      dateRange: range,
      summary: {
        invoiceRevenue: invoices.reduce((sum, invoice) => sum + invoice.totalZar, 0),
        conversionRate: leads.length > 0 ? wonDeals.length / leads.length : 0,
        leadCount: leads.length,
        wonDealCount: wonDeals.length,
        leadToDemoRate: demoConversions.leadToDemo.rate,
        leadsWithDemoCount: demoConversions.leadToDemo.leadsWithDemo,
        demoToWinRate: demoConversions.demoToWin.rate,
        wonDemoCount: demoConversions.demoToWin.wonDemos,
        completedDemoCount: demoConversions.demoToWin.demoCount,
        openPipelineCount: openDeals.length,
        openPipelineValue: openDeals.reduce((sum, deal) => sum + deal.value, 0),
        topPerformer: topPerformer ? { rep: topPerformer.rep, closed: topPerformer.closed } : null,
      },
      revenueTrend: monthKeys.map((key) => ({
        month: monthLabel(key),
        revenue: revenueMap.get(key) ?? 0,
      })),
      conversionFunnel: [
        { stage: "Leads", count: leads.length },
        { stage: "Qualified", count: qualifiedLeads.length },
        { stage: "Quote Sent", count: proposalDeals.length },
        { stage: "Approved", count: negotiationDeals.length },
        { stage: "Won", count: wonDeals.length },
      ],
      repPerformance: repPerformance.slice(0, 12),
      productSales,
      sourceTables: ["crm_leads", "crm_deals", "crm_demos", "crm_invoices", "crm_invoice_items"],
    };
  },
});

export const getDashboardPreferences = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const preference = await ctx.db
      .query("crm_reports_dashboard_preferences")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .unique();
    return {
      version: preference?.version ?? DASHBOARD_VERSION,
      datePreset: preference?.datePreset ?? "year_to_date",
      widgets: preference?.widgets ?? defaultWidgets,
      isDefault: !preference,
    };
  },
});

export const saveDashboardPreferences = mutation({
  args: {
    version: v.number(),
    datePreset: datePresetValidator,
    widgets: v.array(
      v.object({
        key: v.string(),
        visualization: v.string(),
        size: v.union(v.literal("small"), v.literal("medium"), v.literal("full")),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (args.version !== DASHBOARD_VERSION)
      throw new ConvexError("Reports layout version is invalid.");
    if (args.datePreset === "custom")
      throw new ConvexError("Custom report dates are not persisted.");
    if (args.widgets.length > widgetKeys.length)
      throw new ConvexError("Reports contains too many widgets.");
    const seen = new Set<string>();
    for (const widget of args.widgets) {
      if (!widgetKeys.includes(widget.key as WidgetKey))
        throw new ConvexError("Reports widget is invalid.");
      if (seen.has(widget.key)) throw new ConvexError("Reports widgets cannot be duplicated.");
      seen.add(widget.key);
      if (
        !allowedVisualizations[widget.key as WidgetKey].includes(
          widget.visualization as Visualization,
        )
      ) {
        throw new ConvexError(`Visualization is not available for ${widget.key}.`);
      }
    }
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("crm_reports_dashboard_preferences")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        datePreset: args.datePreset,
        version: args.version,
        widgets: args.widgets,
        updatedAt: now,
      });
      return { id: existing._id };
    }
    const id = await ctx.db.insert("crm_reports_dashboard_preferences", {
      userId: viewer._id,
      datePreset: args.datePreset,
      version: args.version,
      widgets: args.widgets,
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  },
});

/** Shifts a YYYY-MM-DD key by whole days. */
function shiftDateKey(key: string, days: number) {
  const date = new Date(`${key}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Reports > Meta ads ROI (admins only): leads, completed demos and wins per Meta ad and per
 * salesperson, for Meta lead-form submissions made in the period (metaAdReport.lib.ts). Spend comes
 * from metaIntelligenceActions.getAdSpend for `spendRange`.
 */
export const getMetaAdConversions = query({
  args: {
    dateRange: v.object({
      preset: datePresetValidator,
      startDate: v.optional(v.string()),
      endDate: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    if (viewer.profileKey !== "admin") throw new ConvexError("Only administrators can view Meta ad ROI.");
    const timeZone = await getWorkspaceTimeZone(ctx);
    const todayKey = localTodayKey(timeZone);
    let range;
    try {
      range = resolveReportDateRange(
        args.dateRange.preset as ReportDatePreset,
        todayKey,
        args.dateRange.startDate,
        args.dateRange.endDate,
      );
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "The report date range is invalid.");
    }

    const allSubmissions = await ctx.db.query("meta_lead_form_submissions").withIndex("by_submittedAt").collect();
    const submissions = allSubmissions.filter((row) => isDateInReportRange(row.submittedAt, range));
    const [leads, deals, demos] = await Promise.all([
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_demos").withIndex("by_status", (index) => index.eq("status", "Completed")).collect(),
    ]);
    const conversions = buildMetaAdConversions({ submissions, leads, deals, demos });

    const trackingSince = allSubmissions[0]?.submittedAt.slice(0, 10) ?? null;
    const endDate = range.endDate && range.endDate < todayKey ? range.endDate : todayKey;
    // Meta insights accept at most 366 days; "All time" starts when ad tracking started.
    const earliest = shiftDateKey(endDate, -365);
    const wantedStart = range.startDate ?? trackingSince ?? endDate;
    const startDate = wantedStart < earliest ? earliest : wantedStart > endDate ? endDate : wantedStart;
    return {
      ...conversions,
      trackingSince,
      spendRange: { startDate, endDate },
      period: { startDate: range.startDate, endDate: range.endDate },
    };
  },
});
