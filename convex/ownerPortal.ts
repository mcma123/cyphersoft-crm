// Owner Portal (/owner): the whole business on one screen for admins (the owner of each company).
// Figures come from convex/ownerPortal.lib.ts. Reads every record of the tables involved, like
// Reports and the Dashboard do; that suits small-business volumes.
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdminViewer } from "./adminSettings";
import { resolveChatModelId } from "./ai/settings.lib";
import { getWorkspaceTimeZone } from "./demoScheduling";
import {
  OWNER_PRESETS,
  addMonths,
  buildOwnerOverview,
  firstOfMonth,
  snapshotFor,
  summaryFacts,
  weeklyDigestFigures,
  type OwnerData,
  type OwnerPreset,
  type OwnerTargets,
} from "./ownerPortal.lib";

type Ctx = QueryCtx | MutationCtx;

export const ownerPresetValidator = v.union(
  ...(OWNER_PRESETS.map((preset) => v.literal(preset)) as [
    ReturnType<typeof v.literal<OwnerPreset>>,
    ReturnType<typeof v.literal<OwnerPreset>>,
    ...ReturnType<typeof v.literal<OwnerPreset>>[],
  ]),
);

/** Emails to customers (not the CRM's own notifications to staff). */
const CUSTOMER_EMAIL_KINDS = new Set<Doc<"crm_email_log">["kind"]>([
  "bulk",
  "lead",
  "deal",
  "contact",
  "organization",
  "quote",
  "invoice",
  "demo_confirmation",
  "forecast_campaign",
  "calendar_meeting",
]);

export async function workspaceTodayKey(ctx: Ctx) {
  const timeZone = await getWorkspaceTimeZone(ctx);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The earliest day any owner figure looks at (two years back covers every period and its comparison). */
function earliestDay(todayKey: string) {
  return addMonths(firstOfMonth(todayKey), -24);
}

async function loadOwnerData(ctx: Ctx, todayKey: string): Promise<OwnerData> {
  const from = earliestDay(todayKey);
  const fromMs = Date.parse(`${from}T00:00:00.000Z`);
  const [leads, deals, quotes, invoices, payments, invoiceItems, products, demos, tasks] = await Promise.all([
    ctx.db.query("crm_leads").collect(),
    ctx.db.query("crm_deals").collect(),
    ctx.db.query("crm_quotes").collect(),
    ctx.db.query("crm_invoices").collect(),
    ctx.db.query("crm_invoice_payments").collect(),
    ctx.db.query("crm_invoice_items").collect(),
    ctx.db.query("crm_products").collect(),
    ctx.db
      .query("crm_demos")
      .withIndex("by_status", (q) => q.eq("status", "Completed"))
      .collect(),
    ctx.db.query("crm_tasks").collect(),
  ]);
  const [emails, whatsappSent, published, partial, snapshots] = await Promise.all([
    ctx.db
      .query("crm_email_log")
      .withIndex("by_status_dayKey", (q) => q.eq("status", "sent").gte("dayKey", from))
      .collect(),
    ctx.db.query("crm_whatsapp_sent_log").collect(),
    ctx.db
      .query("social_posts")
      .withIndex("by_status_and_sortAt", (q) => q.eq("status", "published").gte("sortAt", fromMs))
      .collect(),
    ctx.db
      .query("social_posts")
      .withIndex("by_status_and_sortAt", (q) => q.eq("status", "partial").gte("sortAt", fromMs))
      .collect(),
    ctx.db
      .query("owner_metric_snapshots")
      // Past days only: today is always worked out live.
      .withIndex("by_dayKey", (q) => q.gte("dayKey", from).lt("dayKey", todayKey))
      .collect(),
  ]);

  return {
    leads: leads.map((lead) => ({
      createdAt: lead.createdAt,
      status: lead.status,
      score: lead.score,
      source: lead.source,
      leadSource: lead.leadSource,
      ownerName: lead.ownerName,
    })),
    deals: deals.map((deal) => ({
      id: deal._id,
      name: deal.name,
      account: deal.account,
      status: deal.status,
      value: deal.value,
      closeDate: deal.closeDate,
      createdAt: deal.createdAt,
      updatedAt: deal.updatedAt,
      lastActivityAt: deal.lastActivityAt,
      ownerName: deal.ownerName,
      archivedAt: deal.archivedAt,
    })),
    quotes: quotes.map((quote) => ({
      id: quote._id,
      quoteNumber: quote.quoteNumber,
      organizationName: quote.organizationName,
      status: quote.status,
      quoteDate: quote.quoteDate,
      lastSentAt: quote.lastSentAt,
      totalZar: quote.totalZar,
      archivedAt: quote.archivedAt,
    })),
    invoices: invoices.map((invoice) => ({
      id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      organizationName: invoice.organizationName,
      status: invoice.status,
      invoiceDate: invoice.invoiceDate,
      paidAt: invoice.paidAt,
      amountPaidZar: invoice.amountPaidZar,
      totalZar: invoice.totalZar,
      ownerName: invoice.ownerName,
      updatedAt: invoice.updatedAt,
    })),
    payments: payments.map((payment) => ({
      invoiceId: payment.invoiceId,
      amountZar: payment.amountZar,
      paymentDate: payment.paymentDate,
    })),
    invoiceItems: invoiceItems.map((item) => ({
      invoiceId: item.invoiceId,
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      lineTotalZar: item.lineTotalZar,
    })),
    products: products.map((product) => ({
      id: product._id,
      name: product.name,
      sku: product.sku,
      status: product.status,
      stockMode: product.stockMode,
      stockQuantity: product.stockQuantity,
      lowStockThreshold: product.lowStockThreshold,
      priceZar: product.priceZar,
    })),
    demos: demos.map((demo) => ({ completedDate: demo.completedDate, salespersonName: demo.salespersonName })),
    tasks: tasks.map((task) => ({
      id: task._id,
      title: task.title,
      status: task.status,
      dueDate: task.dueDate,
      ownerName: task.ownerName,
      archivedAt: task.archivedAt,
    })),
    emails: emails
      .filter((email) => CUSTOMER_EMAIL_KINDS.has(email.kind))
      .map((email) => ({ dayKey: email.dayKey, senderName: email.senderName })),
    whatsappSent: whatsappSent.map((row) => ({ sentAt: row.sentAt })),
    socialPublished: [...published, ...partial].map((post) => ({
      dayKey: new Date(post.sortAt).toISOString().slice(0, 10),
    })),
    snapshots: snapshots.map((row) => ({
      dayKey: row.dayKey,
      openPipelineValue: row.openPipelineValue,
      openDealCount: row.openDealCount,
      outstandingZar: row.outstandingZar,
      overdueZar: row.overdueZar,
    })),
  };
}

async function loadTargets(ctx: Ctx, monthKey: string): Promise<OwnerTargets | null> {
  const row = await ctx.db
    .query("owner_targets")
    .withIndex("by_monthKey", (q) => q.eq("monthKey", monthKey))
    .unique();
  return row ? { revenueZar: row.revenueZar, newLeads: row.newLeads, dealsWon: row.dealsWon } : null;
}

async function overviewFor(ctx: Ctx, preset: OwnerPreset) {
  const todayKey = await workspaceTodayKey(ctx);
  const [data, targets] = await Promise.all([
    loadOwnerData(ctx, todayKey),
    loadTargets(ctx, todayKey.slice(0, 7)),
  ]);
  return buildOwnerOverview({ data, preset, todayKey, targets });
}

function summaryKey(preset: OwnerPreset, todayKey: string) {
  return `${preset}:${todayKey}`;
}

// ---------------------------------------------------------------------------------------------------
// Owner Portal page

export const getOverview = query({
  args: { preset: ownerPresetValidator },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);
    const overview = await overviewFor(ctx, args.preset);
    const summary = await ctx.db
      .query("owner_ai_summaries")
      .withIndex("by_periodKey", (q) => q.eq("periodKey", summaryKey(args.preset, overview.todayKey)))
      .unique();
    return {
      ...overview,
      generatedAt: new Date().toISOString(),
      aiSummary: summary ? { text: summary.text, generatedAt: summary.generatedAt } : null,
    };
  },
});

function cleanTarget(value: number | undefined) {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < 0) throw new ConvexError("Targets must be zero or more.");
  return value > 0 ? Math.round(value * 100) / 100 : undefined;
}

/** This month's targets (blank or 0 clears one). */
export const saveTargets = mutation({
  args: {
    revenueZar: v.optional(v.number()),
    newLeads: v.optional(v.number()),
    dealsWon: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdminViewer(ctx);
    const monthKey = (await workspaceTodayKey(ctx)).slice(0, 7);
    const values = {
      revenueZar: cleanTarget(args.revenueZar),
      newLeads: cleanTarget(args.newLeads),
      dealsWon: cleanTarget(args.dealsWon),
    };
    const existing = await ctx.db
      .query("owner_targets")
      .withIndex("by_monthKey", (q) => q.eq("monthKey", monthKey))
      .unique();
    const row = { monthKey, ...values, updatedAt: new Date().toISOString(), updatedByUserId: admin._id };
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("owner_targets", row);
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------
// AI summary (ownerPortalActions.generateSummary)

export const checkAdmin = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    return Boolean(user && user.profileKey === "admin" && user.status === "active");
  },
});

export const summaryInput = internalQuery({
  args: { preset: ownerPresetValidator },
  handler: async (ctx, args) => {
    const overview = await overviewFor(ctx, args.preset);
    const company = await ctx.db.query("ai_settings").first();
    return {
      periodKey: summaryKey(args.preset, overview.todayKey),
      facts: summaryFacts(overview),
      modelId: resolveChatModelId(company, null),
    };
  },
});

export const saveSummary = internalMutation({
  args: { periodKey: v.string(), text: v.string(), modelId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("owner_ai_summaries")
      .withIndex("by_periodKey", (q) => q.eq("periodKey", args.periodKey))
      .unique();
    const row = { ...args, generatedAt: new Date().toISOString() };
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("owner_ai_summaries", row);
    // Keep the cache small: drop summaries older than 60 days.
    const cutoff = new Date(Date.now() - 60 * 86_400_000).toISOString();
    const old = (await ctx.db.query("owner_ai_summaries").take(200)).filter((r) => r.generatedAt < cutoff);
    for (const row of old) await ctx.db.delete(row._id);
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------
// Nightly snapshot (crons.ts) and weekly digest (notificationEmailActions.sendOwnerDigest)

/** Saves today's balances so later trends show what was really open and owed on the day. */
export const writeDailySnapshot = internalMutation({
  args: {},
  handler: async (ctx) => {
    const todayKey = await workspaceTodayKey(ctx);
    const data = await loadOwnerData(ctx, todayKey);
    const snapshot = snapshotFor(data, todayKey);
    const existing = await ctx.db
      .query("owner_metric_snapshots")
      .withIndex("by_dayKey", (q) => q.eq("dayKey", todayKey))
      .unique();
    const row = { ...snapshot, createdAt: new Date().toISOString() };
    if (existing) await ctx.db.replace(existing._id, row);
    else await ctx.db.insert("owner_metric_snapshots", row);
    return null;
  },
});

export const digestInput = internalQuery({
  args: {},
  handler: async (ctx) => {
    const todayKey = await workspaceTodayKey(ctx);
    const admins = (
      await ctx.db
        .query("users")
        .withIndex("by_profileKey", (q) => q.eq("profileKey", "admin"))
        .collect()
    ).filter((user) => user.status === "active");
    if (!admins.length) return null;
    const [data, targets] = await Promise.all([
      loadOwnerData(ctx, todayKey),
      loadTargets(ctx, todayKey.slice(0, 7)),
    ]);
    return {
      todayKey,
      adminIds: admins.map((admin) => admin._id),
      figures: weeklyDigestFigures(data, todayKey, targets),
    };
  },
});
