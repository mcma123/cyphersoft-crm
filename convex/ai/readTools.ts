// Read-only server functions behind the AI assistant's lookup tools. Each takes the server-derived
// user id, re-checks the tool and the module permission, and returns exactly what that user could see
// on the matching CRM screen (same visibility helpers), using bounded or indexed reads.

import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalQuery, type QueryCtx } from "../_generated/server";
import { loadActivityTotals } from "../activity";
import { canViewActivitySubject } from "../activityAccess.lib";
import {
  isCalendarProjection,
  personFilter,
  toCalendarEvent,
  toDemoCalendarEvent,
  toTaskCalendarEvent,
} from "../calendar";
import { toWorkspaceWallTime } from "../calendarIntegration.lib";
import { buildOverview } from "../dashboard";
import { canViewDeals } from "../dealAccess.lib";
import { isDealPipelineVisible } from "../dealVisibility.lib";
import { shouldProjectDemo } from "../demoBooking.lib";
import { getWorkspaceTimeZone } from "../demoScheduling";
import { canSeeAllEmailReports } from "../emailLog.lib";
import { canonicalDealStage } from "../forecastShared";
import { searchCrm } from "../globalSearch";
import { canViewLeads } from "../leadAccess.lib";
import { canAccessOrganizationManagementModule } from "../organizationManagementPolicy.lib";
import { canViewProductCatalog } from "../productAccess.lib";
import { canAccessQuote, canSeeAllQuotes, canViewQuotes, isInvoiceVisible } from "../quoteAccess.lib";
import { calculateStoredQuotePricing } from "../quoteReview.lib";
import { isRecordArchived } from "../recordArchive.lib";
import {
  addDays,
  agendaLink,
  calendarOwnerName,
  calendarTypeLabel,
  calendarWindow,
  inWindow,
  splitWallTime,
  type AgendaItem,
} from "./calendarRead.lib";
import { describeNow } from "./instructions.lib";
import { requireAssistantTool } from "./toolAccess";

const SCAN_LIMIT = 2000;
const MAX_ROWS = 25;

async function workspaceToday(ctx: QueryCtx) {
  const timeZone = await getWorkspaceTimeZone(ctx);
  return { timeZone, today: describeNow(new Date(), timeZone).localDate };
}

function viewerNames(user: Doc<"users">) {
  return new Set(
    [user.fullName, user.fullName.trim().split(/\s+/)[0], user.username].map((name) => name.trim().toLowerCase()),
  );
}

/** Owner filter: "me" matches the user (id or name), any other text matches the owner's name. */
function ownerMatcher(user: Doc<"users">, owner: string | undefined) {
  const value = owner?.trim().toLowerCase();
  if (!value || value === "all" || value === "everyone") return () => true;
  if (value === "me") {
    const names = viewerNames(user);
    return (ownerName?: string | null, ownerUserId?: string | null) =>
      (ownerUserId ? ownerUserId === user._id : false) || names.has((ownerName ?? "").trim().toLowerCase());
  }
  return (ownerName?: string | null) => (ownerName ?? "").toLowerCase().includes(value);
}

function moduleError(name: string): never {
  throw new ConvexError(`Your role can't open ${name}.`);
}

// ---------------------------------------------------------------------------------------------
// Calendar: the Calendar month view (everyone's events for calendar viewers, links/guests hidden
// unless admin/organizer/attendee), read by date window instead of whole tables.

export const getCalendar = internalQuery({
  args: {
    userId: v.id("users"),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
    owner: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "get_calendar");
    if (!canAccessOrganizationManagementModule(user.profileKey, "calendar", "view")) moduleError("the Calendar");
    const { timeZone, today } = await workspaceToday(ctx);
    const window = calendarWindow(args.from, args.to, today);
    const ownerName = calendarOwnerName(args.owner, user.fullName);

    // Stored times mix UTC instants and wall times; read a day either side, then filter in wall time.
    const lower = addDays(window.from, -1);
    const upper = `${addDays(window.to, 1)}T99`;
    const [events, demos, tasks] = await Promise.all([
      ctx.db
        .query("crm_calendar_events")
        .withIndex("by_startAt", (q) => q.gte("startAt", lower).lte("startAt", upper))
        .take(SCAN_LIMIT),
      ctx.db
        .query("crm_demos")
        .withIndex("by_scheduledDate", (q) => q.gte("scheduledDate", lower).lte("scheduledDate", addDays(window.to, 1)))
        .take(SCAN_LIMIT),
      ctx.db
        .query("crm_tasks")
        .withIndex("by_dueDate", (q) => q.gte("dueDate", window.from).lte("dueDate", window.to))
        .take(SCAN_LIMIT),
    ]);

    const organizationMap = new Map<Id<"crm_organizations">, Doc<"crm_organizations">>();
    for (const demo of demos) {
      if (!organizationMap.has(demo.organizationId)) {
        const organization = await ctx.db.get(demo.organizationId);
        if (organization) organizationMap.set(demo.organizationId, organization);
      }
    }
    const local = <T extends { startAt: string; endAt: string | null }>(event: T): T => ({
      ...event,
      startAt: toWorkspaceWallTime(event.startAt, timeZone),
      endAt: event.endAt ? toWorkspaceWallTime(event.endAt, timeZone) : null,
    });
    const activeEventIds = new Set(
      events.filter((event) => event.eventStatus !== "cancelled").map((event) => String(event._id)),
    );
    const { involvesPerson } = await personFilter(ctx, ownerName);
    const items = [
      ...events
        .filter((event) => event.blockScope === "team" || involvesPerson(event.ownerName, event.attendeeUserIds))
        .map((event) => local(toCalendarEvent(event, user))),
      ...demos
        .filter((demo) => shouldProjectDemo(demo, activeEventIds))
        .filter((demo) => involvesPerson(demo.salespersonName, demo.attendeeUserIds))
        .map((demo) => local(toDemoCalendarEvent(demo, organizationMap))),
      ...tasks
        .filter((task) => task.status !== "Done" && !isRecordArchived(task))
        .map(toTaskCalendarEvent)
        .filter(isCalendarProjection)
        .filter((event) => involvesPerson(event.ownerName)),
    ]
      .filter((event) => event.eventStatus !== "cancelled")
      .filter((event) => inWindow(event.startAt, window))
      .sort((a, b) => a.startAt.localeCompare(b.startAt));

    const agenda: AgendaItem[] = items.slice(0, 200).map((event) => {
      const start = splitWallTime(event.startAt);
      const end = splitWallTime(event.endAt);
      // A task without a due time shows at 09:00 on the screen; say "all day" instead.
      const untimed = event.startAt.endsWith("T09:00:00.000Z");
      return {
        date: start.date,
        time: untimed ? "" : start.time,
        endTime: end.date === start.date ? end.time : "",
        title: event.title,
        type: calendarTypeLabel(event.sourceType),
        owner: event.ownerName,
        where: event.conferenceProvider === "google_meet" ? "Google Meet" : event.conferenceProvider === "zoom" ? "Zoom" : String(event.locationMode ?? ""),
        with: event.attendeeLabel ?? "",
        joinUrl: event.joinUrl ?? null,
        notes: event.notes ?? "",
        link: agendaLink(event.sourceType, event.sourceId ? String(event.sourceId) : null),
      };
    });
    return {
      from: window.from,
      to: window.to,
      truncated: window.truncated,
      whose: ownerName ? (ownerName === user.fullName ? "Your calendar" : `${ownerName}'s calendar`) : "Everyone's calendar",
      timeZone,
      count: items.length,
      items: agenda,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Search across modules: the app-shell search (searchCrm), with deep links.

const SEARCH_LINKS: Record<string, (id: string) => string> = {
  leads: (id) => `/leads?lead=${id}`,
  deals: (id) => `/deals?deal=${id}`,
  organizations: (id) => `/organizations?organization=${id}`,
  contacts: (id) => `/contacts?contact=${id}`,
  quotes: (id) => `/quotes?quote=${id}`,
  invoices: (id) => `/quotes?section=invoices&invoice=${id}`,
  deliveryNotes: (id) => `/quotes?section=deliveryNotes&deliveryNote=${id}`,
  tasks: (id) => `/tasks?task=${id}`,
  demos: (id) => `/demos?demo=${id}`,
  products: (id) => `/products?product=${id}`,
};

export const searchEverything = internalQuery({
  args: { userId: v.id("users"), query: v.string() },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "search_crm");
    const results = await searchCrm(ctx, user, args.query.slice(0, 100));
    const groups = Object.entries(results as Record<string, Array<{ id: string; title: string; subtitle?: string }>>)
      .filter(([, list]) => list.length)
      .map(([group, list]) => ({
        group,
        results: list.map((item) => ({
          id: String(item.id),
          title: item.title,
          detail: item.subtitle ?? "",
          link: SEARCH_LINKS[group]?.(String(item.id)) ?? "/",
        })),
      }));
    return { groups, note: groups.length ? undefined : "Nothing in the CRM matches that." };
  },
});

// ---------------------------------------------------------------------------------------------
// Lists per module.

export const LIST_MODULES = [
  "deals",
  "quotes",
  "invoices",
  "organizations",
  "contacts",
  "demos",
  "products",
  "stock",
  "emails",
  "whatsapp",
] as const;

type ListArgs = {
  status?: string;
  owner?: string;
  from?: string;
  to?: string;
  lowStockOnly?: boolean;
  limit?: number;
};

function textMatch(value: string | undefined | null, wanted: string | undefined) {
  return !wanted || (value ?? "").toLowerCase().includes(wanted.trim().toLowerCase());
}

async function visibleQuotes(ctx: QueryCtx, user: Doc<"users">) {
  const quotes = canSeeAllQuotes(user.profileKey)
    ? await ctx.db.query("crm_quotes").withIndex("by_updatedAt").order("desc").take(SCAN_LIMIT)
    : await ctx.db
        .query("crm_quotes")
        .withIndex("by_creator_createdAt", (q) => q.eq("createdByUserId", user._id))
        .order("desc")
        .take(SCAN_LIMIT);
  return quotes.filter((quote) => canAccessQuote(user, quote));
}

async function listModule(ctx: QueryCtx, user: Doc<"users">, module: (typeof LIST_MODULES)[number], args: ListArgs) {
  const limit = Math.min(Math.max(args.limit ?? 10, 1), MAX_ROWS);
  const ownerOk = ownerMatcher(user, args.owner);
  const { today } = await workspaceToday(ctx);

  switch (module) {
    case "deals": {
      if (!canViewDeals(user.profileKey)) moduleError("Deals");
      const [pipeline, lost] = await Promise.all([
        ctx.db.query("crm_deals").withIndex("by_probability", (q) => q.gte("probability", 40)).take(SCAN_LIMIT),
        ctx.db.query("crm_deals").withIndex("by_status", (q) => q.eq("status", "Closed Lost")).take(500),
      ]);
      const seen = new Set<string>();
      const deals = [...pipeline, ...lost]
        .filter((deal) => (seen.has(deal._id) ? false : (seen.add(deal._id), true)))
        .filter((deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal))
        .filter((deal) => textMatch(`${canonicalDealStage(deal.stage, deal.status)} ${deal.status}`, args.status))
        .filter((deal) => ownerOk(deal.ownerName))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        total: deals.length,
        totalValue: Math.round(deals.reduce((sum, deal) => sum + (deal.value || 0), 0)),
        rows: deals.slice(0, limit).map((deal) => ({
          id: deal._id,
          title: deal.name,
          detail: [deal.account, canonicalDealStage(deal.stage, deal.status), `R ${Math.round(deal.value).toLocaleString("en-ZA")}`, deal.ownerName].filter(Boolean).join(" · "),
          link: `/deals?deal=${deal._id}`,
        })),
      };
    }
    case "quotes": {
      if (!canViewQuotes(user.profileKey)) moduleError("Quotes");
      const quotes = (await visibleQuotes(ctx, user))
        .filter((quote) => !isRecordArchived(quote))
        .filter((quote) => textMatch(`${quote.status} ${quote.reviewStatus ?? ""}`, args.status))
        .filter((quote) => ownerOk(quote.ownerName, quote.createdByUserId));
      return {
        total: quotes.length,
        totalValue: Math.round(quotes.reduce((sum, quote) => sum + calculateStoredQuotePricing(quote).grandTotalZar, 0)),
        rows: quotes.slice(0, limit).map((quote) => ({
          id: quote._id,
          title: `${quote.quoteNumber} · ${quote.organizationName}`,
          detail: [quote.status, quote.quoteDate, `R ${Math.round(calculateStoredQuotePricing(quote).grandTotalZar).toLocaleString("en-ZA")} incl. VAT`, quote.ownerName].filter(Boolean).join(" · "),
          link: `/quotes?quote=${quote._id}`,
        })),
      };
    }
    case "invoices": {
      if (!canViewQuotes(user.profileKey)) moduleError("Invoices");
      const visibleQuoteIds = new Set((await visibleQuotes(ctx, user)).map((quote) => String(quote._id)));
      const invoices = (await ctx.db.query("crm_invoices").withIndex("by_updatedAt").order("desc").take(SCAN_LIMIT))
        .filter((invoice) => isInvoiceVisible(user, invoice, visibleQuoteIds))
        .filter((invoice) => textMatch(invoice.status, args.status))
        .filter((invoice) => ownerOk(invoice.ownerName, invoice.createdByUserId));
      return {
        total: invoices.length,
        totalValue: Math.round(invoices.reduce((sum, invoice) => sum + calculateStoredQuotePricing(invoice).grandTotalZar, 0)),
        rows: invoices.slice(0, limit).map((invoice) => ({
          id: invoice._id,
          title: `${invoice.invoiceNumber} · ${invoice.organizationName}`,
          detail: [invoice.status, invoice.invoiceDate, `R ${Math.round(calculateStoredQuotePricing(invoice).grandTotalZar).toLocaleString("en-ZA")}`].filter(Boolean).join(" · "),
          link: `/quotes?section=invoices&invoice=${invoice._id}`,
        })),
      };
    }
    case "organizations": {
      if (!canAccessOrganizationManagementModule(user.profileKey, "organizations", "view")) moduleError("Organizations");
      const organizations = (await ctx.db.query("crm_organizations").withIndex("by_updatedAt").order("desc").take(SCAN_LIMIT))
        .filter((organization) => !isRecordArchived(organization))
        .filter((organization) => textMatch(organization.status, args.status))
        .filter((organization) => ownerOk(organization.ownerName, organization.ownerUserId));
      return {
        total: organizations.length,
        rows: organizations.slice(0, limit).map((organization) => ({
          id: organization._id,
          title: organization.name,
          detail: [organization.type, organization.status, organization.region, organization.ownerName].filter(Boolean).join(" · "),
          link: `/organizations?organization=${organization._id}`,
        })),
      };
    }
    case "contacts": {
      if (!canAccessOrganizationManagementModule(user.profileKey, "contacts", "view")) moduleError("Contacts");
      const contacts = (await ctx.db.query("crm_contacts").order("desc").take(SCAN_LIMIT))
        .filter((contact) => !isRecordArchived(contact))
        .filter((contact) => ownerOk(contact.ownerName, contact.ownerUserId));
      return {
        total: contacts.length,
        rows: contacts.slice(0, limit).map((contact) => ({
          id: contact._id,
          title: contact.fullName,
          detail: [contact.title || contact.position, contact.email, contact.mobile || contact.phone].filter(Boolean).join(" · "),
          link: `/contacts?contact=${contact._id}`,
        })),
      };
    }
    case "demos": {
      if (!canAccessOrganizationManagementModule(user.profileKey, "demos", "view")) moduleError("Demos");
      const window = calendarWindow(args.from ?? today, args.to ?? addDays(args.from ?? today, 29), today);
      const demos = (
        await ctx.db
          .query("crm_demos")
          .withIndex("by_scheduledDate", (q) => q.gte("scheduledDate", window.from).lte("scheduledDate", window.to))
          .take(SCAN_LIMIT)
      )
        .filter((demo) => textMatch(`${demo.status} ${demo.outcome ?? ""}`, args.status))
        .filter((demo) => ownerOk(demo.salespersonName, demo.salespersonUserId))
        .sort((a, b) => `${a.scheduledDate}${a.scheduledTime}`.localeCompare(`${b.scheduledDate}${b.scheduledTime}`));
      const names = new Map<string, string>();
      for (const demo of demos.slice(0, limit)) {
        if (!names.has(demo.organizationId)) names.set(demo.organizationId, (await ctx.db.get(demo.organizationId))?.name ?? "");
      }
      return {
        total: demos.length,
        from: window.from,
        to: window.to,
        rows: demos.slice(0, limit).map((demo) => ({
          id: demo._id,
          title: `${names.get(demo.organizationId) || "Demo"} · ${demo.productLabel || demo.type}`,
          detail: [`${demo.scheduledDate} ${demo.scheduledTime}`, demo.type, demo.status, demo.salespersonName].filter(Boolean).join(" · "),
          link: `/demos?demo=${demo._id}`,
        })),
      };
    }
    case "products":
    case "stock": {
      if (!canViewProductCatalog(user.profileKey)) moduleError("Products");
      const products = (await ctx.db.query("crm_products").take(SCAN_LIMIT))
        .filter((product) => product.status !== "Archived")
        .filter((product) => (module === "stock" ? product.stockMode === "Tracked" : true))
        .filter((product) => textMatch(product.status, args.status))
        .map((product) => {
          const quantity = product.stockQuantity ?? 0;
          const threshold = product.lowStockThreshold ?? 0;
          const stockState =
            product.stockMode !== "Tracked" ? "Not tracked" : quantity <= 0 ? "Out of stock" : quantity <= threshold ? "Low stock" : "In stock";
          return { product, stockState };
        })
        .filter((entry) => (args.lowStockOnly ? entry.stockState === "Low stock" || entry.stockState === "Out of stock" : true))
        .sort((a, b) => a.product.name.localeCompare(b.product.name));
      return {
        total: products.length,
        rows: products.slice(0, limit).map(({ product, stockState }) => ({
          id: product._id,
          title: product.name,
          detail: [product.sku, `R ${Math.round(product.priceZar).toLocaleString("en-ZA")}`, product.stockMode === "Tracked" ? `${product.stockQuantity ?? 0} in stock (${stockState})` : stockState].filter(Boolean).join(" · "),
          link: module === "stock" ? "/stock" : `/products?product=${product._id}`,
        })),
      };
    }
    case "emails": {
      const window = calendarWindow(args.from ?? addDays(today, -29), args.to ?? today, today);
      const all = canSeeAllEmailReports(user.profileKey);
      const rows = all
        ? await ctx.db
            .query("crm_email_log")
            .withIndex("by_dayKey", (q) => q.gte("dayKey", window.from).lte("dayKey", window.to))
            .order("desc")
            .take(SCAN_LIMIT)
        : await ctx.db
            .query("crm_email_log")
            .withIndex("by_sender_dayKey", (q) => q.eq("senderUserId", user._id).gte("dayKey", window.from).lte("dayKey", window.to))
            .order("desc")
            .take(SCAN_LIMIT);
      const emails = rows.filter((row) => textMatch(row.status, args.status)).filter((row) => (all ? ownerOk(row.senderName, row.senderUserId) : true));
      return {
        total: emails.length,
        from: window.from,
        to: window.to,
        scope: all ? "Everyone's emails" : "Emails you sent",
        rows: emails.slice(0, limit).map((row) => ({
          id: row._id,
          title: row.subject || "(no subject)",
          detail: [row.status, row.recipientName || row.recipientEmail, row.targetLabel, row.dayKey, all ? row.senderName : ""].filter(Boolean).join(" · "),
          link: "/emails",
        })),
      };
    }
    case "whatsapp": {
      const window = calendarWindow(args.from ?? addDays(today, -29), args.to ?? today, today);
      const all = user.profileKey === "admin" || user.profileKey === "sales_manager";
      const rows = all
        ? await ctx.db.query("crm_whatsapp_messages").withIndex("by_createdAt").order("desc").take(SCAN_LIMIT)
        : await ctx.db
            .query("crm_whatsapp_messages")
            .withIndex("by_actor_createdAt", (q) => q.eq("actorUserId", user._id))
            .order("desc")
            .take(SCAN_LIMIT);
      const messages = rows
        .filter((row) => (row.dayKey ?? "") >= window.from && (row.dayKey ?? "") <= window.to)
        .filter((row) => textMatch(row.status, args.status));
      return {
        total: messages.length,
        from: window.from,
        to: window.to,
        scope: all ? "Everyone's WhatsApp messages" : "WhatsApp messages you sent",
        rows: messages.slice(0, limit).map((row) => ({
          id: row._id,
          title: row.recipientName || row.phone,
          detail: [row.company, row.templateName, row.status, row.dayKey, row.replyText ? `Replied: ${row.replyText.slice(0, 80)}` : ""].filter(Boolean).join(" · "),
          link: "/whatsapp",
        })),
      };
    }
  }
}

export const listRecords = internalQuery({
  args: {
    userId: v.id("users"),
    module: v.union(...LIST_MODULES.map((module) => v.literal(module))),
    status: v.optional(v.string()),
    owner: v.optional(v.string()),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
    lowStockOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { userId, module, ...args }) => {
    const user = await requireAssistantTool(ctx, userId, "list_records");
    return { module, ...(await listModule(ctx, user, module, args)) };
  },
});

// ---------------------------------------------------------------------------------------------
// One record, any module.

export const RECORD_TYPES = ["deal", "quote", "invoice", "organization", "contact", "demo", "product", "task", "lead"] as const;

function money(value: number | undefined) {
  return value === undefined ? "" : `R ${Math.round(value).toLocaleString("en-ZA")}`;
}

export const getRecord = internalQuery({
  args: { userId: v.id("users"), type: v.union(...RECORD_TYPES.map((type) => v.literal(type))), id: v.string() },
  handler: async (ctx, { userId, type, id }) => {
    const user = await requireAssistantTool(ctx, userId, "get_record");
    const notFound = () => {
      throw new ConvexError(`That ${type} was not found.`);
    };
    switch (type) {
      case "deal": {
        if (!canViewDeals(user.profileKey)) moduleError("Deals");
        const recordId = ctx.db.normalizeId("crm_deals", id);
        const deal = recordId ? await ctx.db.get(recordId) : null;
        if (!deal) return notFound();
        return {
          type,
          title: deal.name,
          link: `/deals?deal=${deal._id}`,
          fields: {
            Account: deal.account,
            Contact: deal.contactName,
            Stage: canonicalDealStage(deal.stage, deal.status),
            Status: deal.status,
            Value: money(deal.value),
            Probability: `${deal.probability}%`,
            "Close date": deal.closeDate,
            Owner: deal.ownerName,
            Source: deal.leadSource,
            "Loss reason": deal.lossReason,
            Archived: isRecordArchived(deal) ? "Yes" : "",
          },
        };
      }
      case "quote": {
        if (!canViewQuotes(user.profileKey)) moduleError("Quotes");
        const recordId = ctx.db.normalizeId("crm_quotes", id);
        const quote = recordId ? await ctx.db.get(recordId) : null;
        if (!quote || !canAccessQuote(user, quote)) return notFound();
        const pricing = calculateStoredQuotePricing(quote);
        return {
          type,
          title: `${quote.quoteNumber} · ${quote.organizationName}`,
          link: `/quotes?quote=${quote._id}`,
          fields: {
            Status: quote.status,
            Review: quote.reviewStatus ?? "",
            Date: quote.quoteDate,
            Lines: String(quote.lineCount),
            Subtotal: money(pricing.subtotalZar),
            VAT: money(pricing.taxZar),
            Shipping: money(pricing.shippingZar),
            Total: money(pricing.grandTotalZar),
            Owner: quote.ownerName,
            "Last sent": quote.lastSentAt ?? "",
          },
        };
      }
      case "invoice": {
        if (!canViewQuotes(user.profileKey)) moduleError("Invoices");
        const recordId = ctx.db.normalizeId("crm_invoices", id);
        const invoice = recordId ? await ctx.db.get(recordId) : null;
        if (!invoice) return notFound();
        const sourceQuote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
        const visibleQuoteIds = new Set(sourceQuote && canAccessQuote(user, sourceQuote) ? [String(sourceQuote._id)] : []);
        if (!isInvoiceVisible(user, invoice, visibleQuoteIds)) return notFound();
        const pricing = calculateStoredQuotePricing(invoice);
        return {
          type,
          title: `${invoice.invoiceNumber} · ${invoice.organizationName}`,
          link: `/quotes?section=invoices&invoice=${invoice._id}`,
          fields: {
            Status: invoice.status,
            Date: invoice.invoiceDate,
            Total: money(pricing.grandTotalZar),
            Paid: invoice.paidAt ?? "",
            "Ship via": invoice.shipVia ?? "",
            Tracking: invoice.trackingNumber ?? "",
            Owner: invoice.ownerName,
          },
        };
      }
      case "organization": {
        if (!canAccessOrganizationManagementModule(user.profileKey, "organizations", "view")) moduleError("Organizations");
        const recordId = ctx.db.normalizeId("crm_organizations", id);
        const organization = recordId ? await ctx.db.get(recordId) : null;
        if (!organization) return notFound();
        return {
          type,
          title: organization.name,
          link: `/organizations?organization=${organization._id}`,
          fields: {
            Type: organization.type,
            Status: organization.status,
            Region: organization.region,
            Location: organization.location,
            Website: organization.website,
            Phone: organization.phone,
            Email: organization.email,
            Owner: organization.ownerName,
            Contact: organization.contactName,
            "Open deals": String(organization.openDeals ?? ""),
            "Total value": money(organization.totalValueZar),
            "Last contact": organization.lastContactAt ?? "",
            "Next follow-up": organization.nextFollowUpAt ?? "",
          },
        };
      }
      case "contact": {
        if (!canAccessOrganizationManagementModule(user.profileKey, "contacts", "view")) moduleError("Contacts");
        const recordId = ctx.db.normalizeId("crm_contacts", id);
        const contact = recordId ? await ctx.db.get(recordId) : null;
        if (!contact) return notFound();
        const organization = contact.organizationId ? await ctx.db.get(contact.organizationId) : null;
        return {
          type,
          title: contact.fullName,
          link: `/contacts?contact=${contact._id}`,
          fields: {
            Title: contact.title || contact.position,
            Organization: organization?.name ?? "",
            Email: contact.email,
            Phone: contact.phone,
            Mobile: contact.mobile,
            WhatsApp: contact.whatsapp,
            Owner: contact.ownerName,
            "Decision role": contact.decisionRole ?? "",
          },
        };
      }
      case "demo": {
        if (!canAccessOrganizationManagementModule(user.profileKey, "demos", "view")) moduleError("Demos");
        const recordId = ctx.db.normalizeId("crm_demos", id);
        const demo = recordId ? await ctx.db.get(recordId) : null;
        if (!demo) return notFound();
        const organization = await ctx.db.get(demo.organizationId);
        return {
          type,
          title: `${organization?.name ?? "Demo"} · ${demo.productLabel || demo.type}`,
          link: `/demos?demo=${demo._id}`,
          fields: {
            When: `${demo.scheduledDate} ${demo.scheduledTime}`,
            Type: demo.type,
            Status: demo.status,
            Outcome: demo.outcome ?? "",
            Salesperson: demo.salespersonName,
            Attendees: demo.attendees.join(", "),
            "Next action": demo.nextAction ?? "",
            "Follow-up date": demo.followUpDate ?? "",
            Notes: (demo.notes ?? "").slice(0, 500),
          },
        };
      }
      case "product": {
        if (!canViewProductCatalog(user.profileKey)) moduleError("Products");
        const recordId = ctx.db.normalizeId("crm_products", id);
        const product = recordId ? await ctx.db.get(recordId) : null;
        if (!product) return notFound();
        return {
          type,
          title: product.name,
          link: `/products?product=${product._id}`,
          fields: {
            SKU: product.sku,
            Category: product.category,
            Price: money(product.priceZar),
            Status: product.status,
            Stock: product.stockMode === "Tracked" ? `${product.stockQuantity ?? 0} (low at ${product.lowStockThreshold ?? 0})` : "Not tracked",
            Description: (product.description ?? "").slice(0, 500),
          },
        };
      }
      case "task": {
        if (!canAccessOrganizationManagementModule(user.profileKey, "tasks", "view")) moduleError("Tasks");
        const recordId = ctx.db.normalizeId("crm_tasks", id);
        const task = recordId ? await ctx.db.get(recordId) : null;
        if (!task) return notFound();
        return {
          type,
          title: task.title,
          link: `/tasks?task=${task._id}`,
          fields: {
            Due: [task.dueDate, task.dueTime].filter(Boolean).join(" at "),
            Status: task.status,
            Priority: task.priority,
            Type: task.type,
            Owner: task.ownerName,
            "Linked to": task.linkedEntityType === "internal" ? "" : task.linkedEntityLabel,
            Details: (task.description ?? "").slice(0, 500),
          },
        };
      }
      case "lead": {
        if (!canViewLeads(user.profileKey)) moduleError("Leads");
        const recordId = ctx.db.normalizeId("crm_leads", id);
        const lead = recordId ? await ctx.db.get(recordId) : null;
        if (!lead) return notFound();
        return {
          type,
          title: lead.company,
          link: `/leads?lead=${lead._id}`,
          fields: {
            Contact: [lead.firstName, lead.lastName].filter(Boolean).join(" "),
            Email: lead.email,
            Phone: lead.mobile || lead.phone,
            Status: lead.leadStatus ?? lead.status,
            Owner: lead.ownerName,
            Source: lead.leadSource ?? "",
            Region: lead.state ?? "",
          },
        };
      }
    }
  },
});

// ---------------------------------------------------------------------------------------------
// Overview and activity.

export const getOverview = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const user = await requireAssistantTool(ctx, userId, "get_overview");
    const overview = await buildOverview(ctx, user);
    return {
      scope: user.profileKey === "admin" || user.profileKey === "sales_manager" ? "Whole team" : "Your records",
      summary: overview.summary,
    };
  },
});

export const getActivity = internalQuery({
  args: {
    userId: v.id("users"),
    from: v.optional(v.string()),
    to: v.optional(v.string()),
    person: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "get_activity");
    const { timeZone, today } = await workspaceToday(ctx);
    const window = calendarWindow(args.from ?? `${today.slice(0, 8)}01`, args.to ?? today, today);
    let subject: Doc<"users"> = user;
    if (args.person && args.person.trim().toLowerCase() !== "me") {
      const wanted = args.person.trim().toLowerCase();
      const match = (await ctx.db.query("users").withIndex("by_status", (q) => q.eq("status", "active")).take(500)).find(
        (candidate) => candidate.fullName.toLowerCase() === wanted || candidate.username.toLowerCase() === wanted,
      );
      if (!match) throw new ConvexError(`No active user called ${args.person}.`);
      subject = match;
    }
    if (!canViewActivitySubject({ id: user._id, profileKey: user.profileKey }, subject._id)) {
      throw new ConvexError("Only administrators can see other people's activity.");
    }
    const { totals, recordTotals } = await loadActivityTotals(ctx, subject._id, window.from, window.to, timeZone);
    return { person: subject.fullName, from: window.from, to: window.to, truncated: window.truncated, totals, recordTotals };
  },
});
