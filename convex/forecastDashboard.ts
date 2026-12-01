import { ConvexError, v } from "convex/values";
import { chosenSalesperson, listSalespeople } from "./salespeople";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { requireForecastViewer } from "./forecastAccess";
import { normalizeForecastRecipientEmail } from "./forecastEmailSuppression";
import { canonicalDealStage } from "./forecastShared";
import { leadProbabilityMap } from "./leadProbability.lib";
import {
  dateKeyFromIso,
  localDateKey,
  paginateRecords,
  preferredLeadSource,
  reconcileForecastDemoCount,
  resolveEmailHealth,
  subtractDays,
} from "./forecastDashboard.lib";

const DASHBOARD_VERSION = 1;
const PAGE_SIZE = 30;

const widgetKeys = [
  "lifecycle_funnel",
  "lead_buckets",
  "completed_demos",
  "email_health",
  "invoices_by_account",
  "leads_by_source",
  "pipeline_probability",
  "deals_stage_status",
  "quote_status",
  "invoice_status",
  "invoice_revenue_trend",
  "demo_performance",
  "owner_performance",
  "lead_creation_trend",
] as const;

const visualizations = [
  "kpi",
  "funnel",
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
type WidgetSize = "small" | "medium" | "full";
type Viewer = Doc<"users">;

const allowedVisualizations: Record<WidgetKey, readonly Visualization[]> = {
  lifecycle_funnel: ["funnel", "bar", "table"],
  lead_buckets: ["kpi", "bar", "table"],
  completed_demos: ["kpi", "bar", "table"],
  email_health: ["donut", "pie", "bar", "table"],
  invoices_by_account: ["horizontal_bar", "stacked_bar", "table"],
  leads_by_source: ["pie", "donut", "bar", "table"],
  pipeline_probability: ["bar", "horizontal_bar", "table"],
  deals_stage_status: ["bar", "pie", "table"],
  quote_status: ["donut", "pie", "bar", "table"],
  invoice_status: ["pie", "bar", "table"],
  invoice_revenue_trend: ["line", "area", "bar", "table"],
  demo_performance: ["bar", "pie", "table"],
  owner_performance: ["stacked_bar", "bar", "table"],
  lead_creation_trend: ["line", "area", "bar", "table"],
};

const defaultWidgets: Array<{
  key: WidgetKey;
  visualization: Visualization;
  size: WidgetSize;
}> = [
  { key: "lifecycle_funnel", visualization: "funnel", size: "full" },
  { key: "lead_buckets", visualization: "kpi", size: "medium" },
  { key: "completed_demos", visualization: "kpi", size: "small" },
  { key: "email_health", visualization: "donut", size: "medium" },
  { key: "invoices_by_account", visualization: "horizontal_bar", size: "medium" },
  { key: "leads_by_source", visualization: "pie", size: "medium" },
];

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

function firstToken(value: string) {
  return value.trim().split(/\s+/)[0] ?? value.trim();
}

function canSeeAllRecords(viewer: Viewer) {
  return viewer.profileKey === "admin" || viewer.profileKey === "sales_manager";
}

function matchesViewer(viewer: Viewer, ownerName?: string, ownerUserId?: string) {
  if (canSeeAllRecords(viewer)) return true;
  return matchesUser(viewer, ownerName, ownerUserId);
}

function matchesUser(viewer: Viewer, ownerName?: string, ownerUserId?: string) {
  if (ownerUserId) return ownerUserId === viewer._id;
  if (!ownerName) return false;
  const identities = new Set([
    normalizeIdentity(viewer.fullName),
    normalizeIdentity(firstToken(viewer.fullName)),
    normalizeIdentity(viewer.username),
  ]);
  return identities.has(normalizeIdentity(ownerName));
}

function monthKey(value: string) {
  return value.slice(0, 7);
}

function recentMonths(todayKey: string, count = 12) {
  const [year, month] = todayKey.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - count + index, 1));
    const key = date.toISOString().slice(0, 7);
    return {
      key,
      name: new Intl.DateTimeFormat("en", { month: "short", year: "2-digit" }).format(date),
    };
  });
}

function increment(map: Map<string, number>, key: string, amount = 1) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function mapCounts(map: Map<string, number>) {
  return Array.from(map, ([name, value]) => ({ name, value })).sort(
    (left, right) => right.value - left.value || left.name.localeCompare(right.name),
  );
}

async function loadScopedData(ctx: QueryCtx, salespersonUserId?: Id<"users">) {
  const viewer = await requireForecastViewer(ctx);
  // Admins and Sales Managers may narrow to one salesperson; everyone else stays on their own work.
  const subject = await chosenSalesperson(ctx, canSeeAllRecords(viewer), salespersonUserId);
  const owns = (ownerName?: string, ownerUserId?: string) =>
    subject ? matchesUser(subject, ownerName, ownerUserId) : matchesViewer(viewer, ownerName, ownerUserId);
  const timeZone = await getWorkspaceTimeZone(ctx);
  const [
    leads,
    demos,
    deals,
    quotes,
    invoices,
    accounts,
    organizations,
    leadActivities,
    activities,
    suppressions,
  ] = await Promise.all([
    ctx.db.query("crm_leads").collect(),
    ctx.db.query("crm_demos").collect(),
    ctx.db.query("crm_deals").collect(),
    ctx.db.query("crm_quotes").collect(),
    ctx.db.query("crm_invoices").collect(),
    ctx.db.query("crm_accounts").collect(),
    ctx.db.query("crm_organizations").collect(),
    ctx.db.query("crm_lead_activity_entries").collect(),
    ctx.db.query("crm_forecast_email_activities").collect(),
    ctx.db.query("crm_forecast_email_suppressions").collect(),
  ]);

  const scopedLeads = leads.filter((lead) =>
    owns(lead.ownerName, lead.ownerUserId),
  );
  const scopedDemos = demos.filter((demo) =>
    owns(demo.salespersonName, demo.salespersonUserId),
  );
  const scopedDeals = deals.filter((deal) =>
    owns(deal.ownerName, String(deal.createdByUserId)),
  );
  // Web Shop documents belong to no salesperson (createdByUserId is the acting manager).
  const scopedQuotes = quotes.filter(
    (quote) => quote.salesChannel !== "webshop" && owns(quote.ownerName, String(quote.createdByUserId)),
  );
  const scopedInvoices = invoices.filter(
    (invoice) =>
      invoice.salesChannel !== "webshop" && owns(invoice.ownerName, String(invoice.createdByUserId)),
  );
  const dealIds = new Set(scopedDeals.map((deal) => String(deal._id)));
  const leadIds = new Set(scopedLeads.map((lead) => String(lead._id)));

  return {
    viewer,
    subject,
    timeZone,
    leads: scopedLeads,
    demos: scopedDemos,
    deals: scopedDeals,
    // Every deal: a lead's opportunity may have been created by someone else (e.g. the bucket).
    allDeals: deals,
    quotes: scopedQuotes,
    invoices: scopedInvoices,
    accounts,
    organizations,
    leadActivities: leadActivities.filter((activity) => leadIds.has(String(activity.leadId))),
    activities: activities.filter((activity) => dealIds.has(String(activity.dealId))),
    suppressions,
  };
}

function buildEmailHealthRows(data: Awaited<ReturnType<typeof loadScopedData>>) {
  const activitiesByEmail = new Map<string, Doc<"crm_forecast_email_activities">[]>();
  for (const activity of data.activities) {
    const email = normalizeForecastRecipientEmail(activity.recipientEmail);
    const items = activitiesByEmail.get(email) ?? [];
    items.push(activity);
    activitiesByEmail.set(email, items);
  }
  const suppressionByEmail = new Map(
    data.suppressions.map((item) => [normalizeForecastRecipientEmail(item.recipientEmail), item]),
  );
  const knownLeadEmails = new Set<string>();
  const rows = data.leads.map((lead) => {
    const email = normalizeForecastRecipientEmail(lead.email);
    if (email) knownLeadEmails.add(email);
    const health = resolveEmailHealth(
      email,
      activitiesByEmail.get(email) ?? [],
      suppressionByEmail.get(email),
    );
    return {
      id: String(lead._id),
      group: health.label,
      statusKey: health.key,
      primary: lead.name || lead.company,
      secondary: lead.company,
      detail: email || "No email address",
      status: health.label,
      date: lead.createdAt,
      amount: null as number | null,
      source: "Lead",
    };
  });

  for (const [email, activities] of activitiesByEmail) {
    if (!email || knownLeadEmails.has(email)) continue;
    const latest = [...activities].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const deal = data.deals.find((item) => item._id === latest.dealId);
    const health = resolveEmailHealth(email, activities, suppressionByEmail.get(email));
    rows.push({
      id: `campaign:${email}`,
      group: health.label,
      statusKey: health.key,
      primary: deal?.contactName || email,
      secondary: deal?.account || "Campaign recipient",
      detail: email,
      status: health.label,
      date: latest.createdAt,
      amount: null,
      source: "Campaign-only",
    });
  }
  return rows.sort((left, right) => right.date.localeCompare(left.date));
}

function accountName(
  invoice: Doc<"crm_invoices">,
  accountById: Map<string, string>,
  organizationById: Map<string, string>,
) {
  return (
    (invoice.sourceAccountId && accountById.get(String(invoice.sourceAccountId))) ||
    (invoice.organizationId && organizationById.get(String(invoice.organizationId))) ||
    invoice.organizationName.trim() ||
    "Unknown account"
  );
}

export const getDashboardOverview = query({
  args: { salespersonUserId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const data = await loadScopedData(ctx, args.salespersonUserId);
    const today = localDateKey(new Date(), data.timeZone);
    const sevenDayStart = subtractDays(today, 6);
    const activeDemos = data.demos.filter((demo) => demo.status !== "Cancelled");
    const loggedDemosGiven = data.leadActivities.reduce(
      (total, activity) => total + activity.demosGiven,
      0,
    );
    const forecastDemoCount = reconcileForecastDemoCount(activeDemos.length, loggedDemosGiven);
    const sentInvoices = data.invoices.filter(
      (invoice) => invoice.status === "Sent" || invoice.status === "Paid",
    );
    const completedDemos = data.demos.filter((demo) => demo.status === "Completed");
    // Uncontacted = active leads whose opportunity sits at 0%, matching the Leads page 0% filter.
    const leadProbabilities = leadProbabilityMap(data.leads, data.allDeals);
    const uncontactedLeads = data.leads.filter(
      (lead) => !lead.archivedAt && leadProbabilities.get(String(lead._id)) === 0,
    );
    const todaysLeads = data.leads.filter(
      (lead) => dateKeyFromIso(lead.createdAt, data.timeZone) === today,
    );
    const newLeads = data.leads.filter((lead) => {
      const key = dateKeyFromIso(lead.createdAt, data.timeZone);
      return key >= sevenDayStart && key <= today;
    });

    const leadsBySource = new Map<string, number>();
    const probability = new Map<string, number>();
    const dealStages = new Map<string, number>();
    const dealStatuses = new Map<string, number>();
    const quoteStatuses = new Map<string, number>();
    const invoiceStatuses = new Map<string, number>();
    const demoTypes = new Map<string, number>();
    const demoOutcomes = new Map<string, number>();
    for (const lead of data.leads) increment(leadsBySource, preferredLeadSource(lead));
    for (const deal of data.deals) {
      increment(probability, `${deal.probability}%`);
      increment(dealStages, canonicalDealStage(deal.stage, deal.status));
      increment(dealStatuses, deal.status);
    }
    for (const quote of data.quotes) increment(quoteStatuses, quote.status);
    for (const invoice of data.invoices) increment(invoiceStatuses, invoice.status);
    for (const demo of data.demos) {
      increment(demoTypes, demo.type);
      increment(demoOutcomes, demo.outcome || "No outcome");
    }

    const accountById = new Map(data.accounts.map((item) => [String(item._id), item.name]));
    const organizationById = new Map(data.organizations.map((item) => [String(item._id), item.name]));
    const invoiceAccounts = new Map<
      string,
      { name: string; value: number; count: number; paid: number; outstanding: number }
    >();
    for (const invoice of data.invoices.filter((item) => item.status !== "Cancelled")) {
      const name = accountName(invoice, accountById, organizationById);
      const item = invoiceAccounts.get(name) ?? {
        name,
        value: 0,
        count: 0,
        paid: 0,
        outstanding: 0,
      };
      item.count += 1;
      item.value += invoice.totalZar;
      if (invoice.status === "Paid") item.paid += invoice.totalZar;
      if (invoice.status === "Sent") item.outstanding += invoice.totalZar;
      // Part payments: what came in counts as paid, the rest as outstanding.
      if (invoice.status === "Partially Paid") {
        const paid = Math.min(invoice.amountPaidZar ?? 0, invoice.totalZar);
        item.paid += paid;
        item.outstanding += invoice.totalZar - paid;
      }
      invoiceAccounts.set(name, item);
    }

    const emailRows = buildEmailHealthRows(data);
    const emailHealth = new Map<string, number>();
    for (const row of emailRows) increment(emailHealth, row.status);

    const ownerPerformance = new Map<
      string,
      { name: string; value: number; leads: number; demos: number; open: number; won: number }
    >();
    function ownerRow(name: string) {
      const key = name.trim() || "Unassigned";
      const row = ownerPerformance.get(key) ?? {
        name: key,
        value: 0,
        leads: 0,
        demos: 0,
        open: 0,
        won: 0,
      };
      ownerPerformance.set(key, row);
      return row;
    }
    for (const lead of data.leads) ownerRow(lead.ownerName).leads += 1;
    for (const demo of data.demos) ownerRow(demo.salespersonName).demos += 1;
    for (const deal of data.deals) {
      const row = ownerRow(deal.ownerName);
      if (deal.status === "Closed Won") row.won += 1;
      else if (deal.status !== "Closed Lost") {
        row.open += 1;
        row.value += deal.value;
      }
    }

    const months = recentMonths(today);
    const invoiceTrend = new Map(months.map((item) => [item.key, 0]));
    const leadTrend = new Map(months.map((item) => [item.key, 0]));
    for (const invoice of data.invoices.filter((item) => item.status !== "Cancelled")) {
      const key = monthKey(invoice.invoiceDate);
      if (invoiceTrend.has(key)) increment(invoiceTrend, key, invoice.totalZar);
    }
    for (const lead of data.leads) {
      const key = monthKey(dateKeyFromIso(lead.createdAt, data.timeZone));
      if (leadTrend.has(key)) increment(leadTrend, key);
    }

    return {
      generatedAt: new Date().toISOString(),
      timeZone: data.timeZone,
      viewer: {
        id: data.viewer._id,
        profileKey: data.viewer.profileKey,
        scope: canSeeAllRecords(data.viewer) ? ("organization" as const) : ("assigned" as const),
      },
      salespeople: canSeeAllRecords(data.viewer) ? await listSalespeople(ctx) : [],
      salespersonUserId: data.subject?._id ?? null,
      funnel: [
        { name: "Leads", value: data.leads.length },
        { name: "Demos", value: forecastDemoCount },
        { name: "Deals created", value: data.deals.length },
        { name: "Quotes generated", value: data.quotes.length },
        { name: "Invoices sent", value: sentInvoices.length },
        {
          name: "Closed won",
          value: data.deals.filter((item) => item.status === "Closed Won").length,
        },
        {
          name: "Closed lost",
          value: data.deals.filter((item) => item.status === "Closed Lost").length,
        },
      ],
      leadBuckets: [
        { name: "Uncontacted leads", value: uncontactedLeads.length },
        { name: "Today's leads", value: todaysLeads.length },
        { name: "New leads (7 days)", value: newLeads.length },
      ],
      completedDemos: [{ name: "Completed demos", value: completedDemos.length }],
      emailHealth: mapCounts(emailHealth),
      invoicesByAccount: Array.from(invoiceAccounts.values()).sort(
        (left, right) => right.value - left.value || left.name.localeCompare(right.name),
      ),
      leadsBySource: mapCounts(leadsBySource),
      pipelineProbability: mapCounts(probability),
      dealsStageStatus: {
        stages: mapCounts(dealStages),
        statuses: mapCounts(dealStatuses),
      },
      quoteStatus: mapCounts(quoteStatuses),
      invoiceStatus: mapCounts(invoiceStatuses),
      invoiceRevenueTrend: months.map((month) => ({
        name: month.name,
        value: invoiceTrend.get(month.key) ?? 0,
      })),
      demoPerformance: {
        types: mapCounts(demoTypes),
        outcomes: mapCounts(demoOutcomes),
      },
      ownerPerformance: Array.from(ownerPerformance.values()).sort(
        (left, right) =>
          right.won - left.won || right.open - left.open || left.name.localeCompare(right.name),
      ),
      leadCreationTrend: months.map((month) => ({
        name: month.name,
        value: leadTrend.get(month.key) ?? 0,
      })),
    };
  },
});

export const getDashboardPreferences = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireForecastViewer(ctx);
    const preference = await ctx.db
      .query("crm_forecast_dashboard_preferences")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .unique();
    return {
      version: preference?.version ?? DASHBOARD_VERSION,
      widgets: preference?.widgets ?? defaultWidgets,
      isDefault: !preference,
    };
  },
});

export const saveDashboardPreferences = mutation({
  args: {
    version: v.number(),
    widgets: v.array(
      v.object({
        key: v.string(),
        visualization: v.string(),
        size: v.union(v.literal("small"), v.literal("medium"), v.literal("full")),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireForecastViewer(ctx);
    if (args.version !== DASHBOARD_VERSION)
      throw new ConvexError("Dashboard layout version is invalid.");
    if (args.widgets.length > widgetKeys.length)
      throw new ConvexError("Dashboard contains too many widgets.");
    const seen = new Set<string>();
    for (const widget of args.widgets) {
      if (!widgetKeys.includes(widget.key as WidgetKey))
        throw new ConvexError("Dashboard widget is invalid.");
      if (seen.has(widget.key)) throw new ConvexError("Dashboard widgets cannot be duplicated.");
      seen.add(widget.key);
      const allowed = allowedVisualizations[widget.key as WidgetKey];
      if (!allowed.includes(widget.visualization as Visualization)) {
        throw new ConvexError(`Visualization is not available for ${widget.key}.`);
      }
    }
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("crm_forecast_dashboard_preferences")
      .withIndex("by_userId", (index) => index.eq("userId", viewer._id))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        version: args.version,
        widgets: args.widgets,
        updatedAt: now,
      });
      return { id: existing._id };
    }
    const id = await ctx.db.insert("crm_forecast_dashboard_preferences", {
      userId: viewer._id,
      version: args.version,
      widgets: args.widgets,
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  },
});

export const listDashboardRecords = query({
  args: {
    widgetKey: v.union(
      v.literal("leads_by_source"),
      v.literal("email_health"),
      v.literal("invoices_by_account"),
    ),
    group: v.optional(v.string()),
    cursor: v.optional(v.string()),
    salespersonUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const data = await loadScopedData(ctx, args.salespersonUserId);
    const accountById = new Map(data.accounts.map((item) => [String(item._id), item.name]));
    const organizationById = new Map(data.organizations.map((item) => [String(item._id), item.name]));
    let records: Array<{
      id: string;
      group: string;
      primary: string;
      secondary: string;
      detail: string;
      status: string;
      date: string;
      amount: number | null;
      source: string;
    }>;

    if (args.widgetKey === "email_health") {
      records = buildEmailHealthRows(data);
    } else if (args.widgetKey === "invoices_by_account") {
      records = data.invoices
        .filter((invoice) => invoice.status !== "Cancelled")
        .map((invoice) => {
          const group = accountName(invoice, accountById, organizationById);
          return {
            id: String(invoice._id),
            group,
            primary: invoice.invoiceNumber,
            secondary: group,
            detail: invoice.ownerName,
            status: invoice.status,
            date: invoice.invoiceDate,
            amount: invoice.totalZar,
            source: "Invoice",
          };
        })
        .sort((left, right) => right.date.localeCompare(left.date));
    } else {
      records = data.leads
        .map((lead) => ({
          id: String(lead._id),
          group: preferredLeadSource(lead),
          primary: lead.name || lead.company,
          secondary: lead.company,
          detail: lead.ownerName,
          status: lead.status,
          date: lead.createdAt,
          amount: null,
          source: preferredLeadSource(lead),
        }))
        .sort(
          (left, right) =>
            left.group.localeCompare(right.group) || right.date.localeCompare(left.date),
        );
    }

    const group = args.group?.trim();
    if (group)
      records = records.filter((record) => record.group === group || record.status === group);
    return paginateRecords(records, args.cursor, PAGE_SIZE);
  },
});
