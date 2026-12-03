import { getAuthUserId } from "@convex-dev/auth/server";
import { addedRangeResolver } from "./addedPeriod";
import { isAddedInRange } from "./addedPeriod.lib";
import { ConvexError } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { canonicalDealStage } from "./forecastShared";
import { isDealPipelineVisible } from "./dealVisibility.lib";
import { isRecordArchived } from "./recordArchive.lib";
import { loadUpcomingMeetings } from "./calendar";

type Viewer = Doc<"users">;

function initialsFromName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

function firstToken(value: string) {
  return value.trim().split(/\s+/)[0] ?? value.trim();
}

async function requireViewer(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  return user;
}

export function canSeeAllRecords(viewer: Viewer) {
  return viewer.profileKey === "admin" || viewer.profileKey === "sales_manager";
}

function matchesViewer(viewer: Viewer, ownerName?: string, ownerUserId?: string) {
  if (!ownerName && !ownerUserId) {
    return false;
  }

  if (ownerUserId) {
    return ownerUserId === viewer._id;
  }

  const viewerKeys = new Set([
    normalizeIdentity(viewer.fullName),
    normalizeIdentity(firstToken(viewer.fullName)),
    normalizeIdentity(viewer.username),
  ]);

  return ownerName ? viewerKeys.has(normalizeIdentity(ownerName)) : false;
}

/** Dashboard visibility: admins and sales managers see every record, others only records they own. */
export function scopeRecords<T extends { ownerName?: string; ownerUserId?: string }>(
  viewer: Viewer,
  records: T[],
) {
  if (canSeeAllRecords(viewer)) {
    return records;
  }

  return records.filter((record) => matchesViewer(viewer, record.ownerName, record.ownerUserId));
}

function isQualifiedLead(input: { score: number; status: string; convertedDealId?: string }) {
  return input.score >= 75 && input.status !== "Disqualified" && !input.convertedDealId;
}

export function isOpenDeal(deal: Doc<"crm_deals">) {
  return deal.status !== "Closed Won" && deal.status !== "Closed Lost";
}

function isOverdueTask(task: Doc<"crm_tasks">, today: string) {
  if (!task.dueDate || task.status === "Done") {
    return false;
  }

  return task.dueDate < today || task.status === "Overdue";
}

function sortByValueDesc<T extends { value: number }>(items: T[]) {
  return [...items].sort((left, right) => right.value - left.value);
}

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireViewer(ctx);
    const today = new Date().toISOString().slice(0, 10);

    const allLeads = await ctx.db.query("crm_leads").collect();
    const allDeals = await ctx.db.query("crm_deals").collect();
    const allTasks = await ctx.db.query("crm_tasks").collect();
    const allInvoices = await ctx.db.query("crm_invoices").collect();
    const allInvoiceItems = await ctx.db.query("crm_invoice_items").collect();
    const allProducts = await ctx.db.query("crm_products").collect();

    const leads = scopeRecords(viewer, allLeads);
    // Same deals as the Deals module: quote stage and later (40%+), not archived. Earlier lead
    // opportunities carry the organization's imported revenue, not a deal amount, so they stay out of
    // Active Deals and Pipeline Value.
    const deals = scopeRecords(viewer, allDeals).filter(
      (deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal),
    );
    const tasks = scopeRecords(viewer, allTasks);
    const invoices = scopeRecords(viewer, allInvoices);

    const invoiceIds = new Set(invoices.map((invoice) => invoice._id));
    const invoiceItems = allInvoiceItems.filter((item) => invoiceIds.has(item.invoiceId));

    const activeDeals = deals.filter(isOpenDeal);
    const wonDeals = deals.filter((deal) => deal.status === "Closed Won");
    const lostDeals = deals.filter((deal) => deal.status === "Closed Lost");
    const qualifiedLeads = leads.filter((lead) =>
      isQualifiedLead({
        score: lead.score,
        status: lead.status,
        convertedDealId: lead.convertedDealId,
      }),
    );
    // Same tasks as the Tasks page's active Overdue filter, which the card opens.
    const overdueTasks = tasks.filter(
      (task) => !isRecordArchived(task) && isOverdueTask(task, today),
    );
    // Same list as the Calendar's Upcoming meetings, which the card opens.
    const upcomingMeetings = await loadUpcomingMeetings(ctx, viewer);
    // New-lead cards count every active Lead (not owner-scoped), exactly what Leads shows for the
    // Date added period each card opens (workspace time zone).
    const rangeFor = await addedRangeResolver(ctx);
    const activeLeads = allLeads.filter((lead) => !isRecordArchived(lead));
    const countAdded = (period: "today" | "90d") => {
      const range = rangeFor(period);
      return activeLeads.filter((lead) => isAddedInRange(lead.createdAt, range)).length;
    };

    const dealsByStage = Array.from(
      activeDeals.reduce((map, deal) => {
        const stage = canonicalDealStage(deal.stage, deal.status);
        const existing = map.get(stage) ?? { stage, count: 0 };
        existing.count += 1;
        map.set(stage, existing);
        return map;
      }, new Map<string, { stage: string; count: number }>()),
    )
      .map(([, value]) => value)
      .sort((left, right) => right.count - left.count || left.stage.localeCompare(right.stage));

    const leadsBySource = Array.from(
      leads.reduce((map, lead) => {
        const source = lead.source.trim() || "Unknown";
        map.set(source, (map.get(source) ?? 0) + 1);
        return map;
      }, new Map<string, number>()),
    )
      .map(([name, value]) => ({ name, value }))
      .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name))
      .slice(0, 5);

    const revenueByProduct = Array.from(
      invoiceItems.reduce((map, item) => {
        const productName = item.productName.trim() || "Unknown";
        map.set(productName, (map.get(productName) ?? 0) + item.lineTotalZar);
        return map;
      }, new Map<string, number>()),
    )
      .map(([product, revenue]) => ({ product, revenue: Math.round(revenue / 1000) }))
      .sort(
        (left, right) => right.revenue - left.revenue || left.product.localeCompare(right.product),
      )
      .slice(0, 6);

    const leadStatusBreakdown = Array.from(
      leads.reduce((map, lead) => {
        map.set(lead.status, (map.get(lead.status) ?? 0) + 1);
        return map;
      }, new Map<string, number>()),
    )
      .map(([label, count]) => ({ label, count }))
      .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));

    const hotLeads = leads
      .filter((lead) => lead.status !== "Disqualified" && lead.status !== "Converted")
      .sort((left, right) => right.score - left.score || right.value - left.value)
      .slice(0, 3)
      .map((lead) => ({
        id: lead._id,
        title: lead.company,
        meta: `${lead.source} · R ${Math.round(lead.value / 1000)}k`,
        tag: lead.status,
        ownerInitials: initialsFromName(lead.ownerName),
        statusLabel: `${lead.score}% score`,
      }));

    const openDealsPreview = sortByValueDesc(activeDeals)
      .slice(0, 3)
      .map((deal) => ({
        id: deal._id,
        title: deal.name,
        meta: `${canonicalDealStage(deal.stage, deal.status)} · R ${Math.round(deal.value / 1000)}k`,
        tag: deal.status,
        ownerInitials: initialsFromName(deal.ownerName),
        statusLabel: `${deal.probability}% probability`,
      }));

    const myTasks = tasks
      .filter((task) => matchesViewer(viewer, task.ownerName, task.ownerUserId))
      .sort((left, right) => {
        const leftDue = left.dueDate || "9999-12-31";
        const rightDue = right.dueDate || "9999-12-31";
        return leftDue.localeCompare(rightDue) || right.updatedAt.localeCompare(left.updatedAt);
      })
      .slice(0, 3)
      .map((task) => ({
        id: task._id,
        title: task.title,
        meta: `${task.dueDate || "No due date"} · ${task.priority}`,
        tag: task.type,
        ownerInitials: initialsFromName(task.ownerName),
        statusLabel: task.status,
      }));

    const trackedProducts = allProducts.filter((product) => product.stockMode === "Tracked");
    const lowStockProducts = trackedProducts.filter(
      (product) => product.stockQuantity > 0 && product.stockQuantity <= product.lowStockThreshold,
    );
    const outOfStockProducts = allProducts.filter(
      (product) =>
        product.stockMode === "Out of stock" ||
        (product.stockMode === "Tracked" && product.stockQuantity <= 0),
    );
    const latestProductUpdate = allProducts.reduce(
      (latest, product) => (product.updatedAt > latest ? product.updatedAt : latest),
      "",
    );

    return {
      viewer: {
        id: viewer._id,
        profileKey: viewer.profileKey,
        fullName: viewer.fullName,
      },
      summary: {
        totalLeads: leads.length,
        qualifiedLeads: qualifiedLeads.length,
        activeDeals: activeDeals.length,
        pipelineValue: activeDeals.reduce((sum, deal) => sum + deal.value, 0),
        wonDeals: wonDeals.length,
        lostDeals: lostDeals.length,
        upcomingMeetings: upcomingMeetings.length,
        overdueTasks: overdueTasks.length,
        newLeadsToday: countAdded("today"),
        newLeads90d: countAdded("90d"),
      },
      dealsByStage,
      leadsBySource,
      revenueByProduct,
      leadStatusBreakdown,
      highlights: {
        hotLeads,
        openDeals: openDealsPreview,
        myTasks,
      },
      productSummary: {
        activeProducts: allProducts.filter((product) => product.status === "Active").length,
        trackedProducts: trackedProducts.length,
        trackedUnits: trackedProducts.reduce((sum, product) => sum + product.stockQuantity, 0),
        lowStockCount: lowStockProducts.length,
        outOfStockCount: outOfStockProducts.length,
        nonTrackedCount: allProducts.filter((product) => product.stockMode !== "Tracked").length,
        inventoryValue: trackedProducts.reduce(
          (sum, product) => sum + product.stockQuantity * product.priceZar,
          0,
        ),
        updatedAt: latestProductUpdate,
      },
    };
  },
});
