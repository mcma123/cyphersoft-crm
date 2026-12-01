import { resolveQuoteLineUnitPrice } from "./productPricing.lib";
import { quoteDueDate } from "./quoteDueDate.lib";
import { quoteLinkedRecipientEmail, recipientNamesByEmail, searchQuoteEmailRecipients } from "./quoteEmailRecipients.lib";
import { canViewLeads } from "./leadAccess.lib";
import { canViewDeals } from "./dealAccess.lib";
import { canAccessOrganizationManagementModule } from "./organizationManagementAccess";
import { getQuoteShipTo, resolveQuoteLead } from "./quoteShipping.lib";
import { QUOTE_DOCUMENT_BANKING, QUOTE_DOCUMENT_COMPANY_NAME } from "./quoteDocumentPolicy.lib";
import {
  buildCustomerStatement,
  countsOnStatement,
  isStatementDate,
  normalizeCustomerName,
  type CustomerStatementDocument,
} from "./customerStatement.lib";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  canAccessQuote,
  canSeeAllQuotes,
  canViewQuotes,
  canWriteQuotes,
  isDeliveryNoteVisible,
  isInvoiceVisible,
} from "./quoteAccess.lib";
import { scheduleApprovalEmail } from "./approvalEmails";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { resolveQuoteAllocation, type QuoteAllocation } from "./quoteAllocation.lib";
import { isAssignableOwner } from "./ownerSelection.lib";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import { deductTrackedStockForDelivery, restoreTrackedStockForDelivery } from "./productStock.lib";
import {
  formatDocumentNumber,
  parseDocumentNumber,
  type DocumentNumberKind,
} from "./documentNumbers.lib";
import {
  calculateStoredQuotePricing,
  calculateQuoteTotals,
  effectiveReviewStatus,
  isApprovedRevision,
  isQuoteReviewer,
  isSalesManager,
  isSalesperson,
  quoteApprovalBucket,
  reviewStatusAfterQuoteEdit,
  reviewSubmissionBlocker,
  type QuoteAdjustment,
  type ReviewSubmissionBlocker,
} from "./quoteReview.lib";
import { requireForecastEditor } from "./forecastAccess";
import {
  choosePrimaryLeadOpportunity,
  reclassifyDealOpportunity,
  loadDealEvidence,
  upgradeLinkedDealOpportunity,
  writeDealProbability,
} from "./leadOpportunity.lib";
import { evidenceProbability } from "./forecastRules.lib";
import { syncQuoteOpportunity } from "./quoteOpportunitySync";
import { recordDealActivity, successfulSendRecorded } from "./crmActivity.lib";
import { stageForProbability, type ForecastProbability } from "./forecastShared";
import { isRecordArchived } from "./recordArchive.lib";
import {
  legacyProductAliasSku,
  legacyProductSkuSeed,
  legacyOrganizationNameScore,
  normalizeLegacyImportKey,
} from "./quoteImport.lib";
import { DEFAULT_COMPANY_PROFILE } from "./brand.lib";

const quoteStatuses = ["Draft", "Sent", "Accepted", "Declined"] as const;
type QuoteStatus = (typeof quoteStatuses)[number];
const invoiceStatuses = ["Draft", "Approved", "Sent", "Partially Paid", "Paid", "Cancelled"] as const;
type InvoiceStatus = (typeof invoiceStatuses)[number];
const allocationValidator = v.union(
  v.object({ kind: v.literal("user"), userId: v.id("users") }),
  v.object({ kind: v.literal("webshop") }),
);

// Managers/Admins may allocate a quote to a team member or the Web Shop; others own their own.
async function resolveAllocation(
  ctx: MutationCtx,
  actor: Doc<"users">,
  allocation: QuoteAllocation<Id<"users">> | undefined,
) {
  const allocatedUser = allocation?.kind === "user" ? await ctx.db.get(allocation.userId) : null;
  try {
    return resolveQuoteAllocation({
      actor,
      actorCanAllocate: isQuoteReviewer(actor.profileKey),
      allocation,
      allocatedUser,
      allocatedUserEligible: Boolean(allocatedUser && isAssignableOwner(allocatedUser)),
    });
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "Choose who the quote is for.");
  }
}

const adjustmentValidator = v.object({
  id: v.string(),
  label: v.string(),
  kind: v.union(v.literal("fee"), v.literal("discount")),
  amountZar: v.number(),
  percent: v.optional(v.number()),
});
const approvedPdfQuoteItemValidator = v.object({
  sourceDescription: v.string(),
  quantity: v.number(),
  unitPriceZar: v.number(),
});

async function validateSourceDeal(
  ctx: QueryCtx | MutationCtx,
  sourceDealId?: Id<"crm_deals"> | null,
) {
  if (!sourceDealId) return undefined;
  const deal = await ctx.db.get(sourceDealId);
  if (!deal || deal.status === "Closed Lost") {
    throw new ConvexError("Select an active opportunity.");
  }
  return deal;
}

// Which linked deal ids still exist, and which of those are active (not archived) opportunities.
async function existingActiveDealIds(
  ctx: QueryCtx | MutationCtx,
  dealIds: Iterable<Id<"crm_deals"> | null | undefined>,
) {
  const exists = new Set<string>();
  const active = new Set<string>();
  for (const dealId of new Set(dealIds)) {
    if (!dealId) continue;
    const deal = await ctx.db.get(dealId);
    if (!deal) continue;
    exists.add(String(dealId));
    if (!deal.archivedAt) active.add(String(dealId));
  }
  return { exists, active };
}

async function upgradeQuoteOpportunity(
  ctx: MutationCtx,
  quote: Pick<Doc<"crm_quotes">, "sourceDealId">,
  viewer: Pick<Doc<"users">, "_id" | "fullName">,
  probability: 100,
  reason: string,
) {
  return upgradeLinkedDealOpportunity(ctx, quote.sourceDealId, viewer, probability, reason);
}

// Quote created / awaiting approval → 40%, approved → 50% (forecastRules.lib.ts). Review changes
// may lower a quote stage; deletions only raise it (like archive, they never unwind Forecast state).
async function reclassifyQuoteOpportunities(
  ctx: MutationCtx,
  dealIds: Iterable<Id<"crm_deals"> | undefined | null>,
  viewer: Pick<Doc<"users">, "_id" | "fullName">,
  reason: string,
  options: { allowDowngrade?: boolean } = {},
) {
  const quoteEvent = options.allowDowngrade ?? true;
  for (const dealId of new Set(dealIds)) {
    if (dealId) {
      await reclassifyDealOpportunity(ctx, dealId, viewer, reason, {}, undefined, { quoteEvent });
    }
  }
}

const defaultWorkspaceSettings = {
  companyName: DEFAULT_COMPANY_PROFILE.companyName,
  website: DEFAULT_COMPANY_PROFILE.website,
  currency: "ZAR",
};

const defaultQuotePaymentSettings = {
  bankName: QUOTE_DOCUMENT_BANKING.bankName,
  branchName: QUOTE_DOCUMENT_BANKING.branchName,
  accountNumber: QUOTE_DOCUMENT_BANKING.accountNumber,
};

function buildDefaultQuoteSenderSettings(
  user: { fullName: string },
  workspace: typeof defaultWorkspaceSettings,
) {
  return {
    companyName: workspace.companyName,
    representative: user.fullName,
    website: workspace.website,
  };
}

const seedQuotes = [
  {
    organizationName: "Kloof Junior Primary",
    status: "Sent",
    totalZar: 127000,
    ownerName: "Barry",
    quoteDate: "2026-06-12",
  },
  {
    organizationName: "Cliffview Primary",
    status: "Draft",
    totalZar: 25160,
    ownerName: "Barry",
    quoteDate: "2026-06-10",
  },
  {
    organizationName: "Hillcrest Academy",
    status: "Accepted",
    totalZar: 11880,
    ownerName: "Barry",
    quoteDate: "2026-06-09",
  },
  {
    organizationName: "Riverside College",
    status: "Sent",
    totalZar: 24750,
    ownerName: "Andrew M.",
    quoteDate: "2026-06-12",
  },
  {
    organizationName: "Westview College",
    status: "Declined",
    totalZar: 50320,
    ownerName: "Andrew M.",
    quoteDate: "2026-05-29",
  },
] as const;

function canDeleteQuotes(profileKey: string) {
  return canWriteQuotes(profileKey);
}

// Read-only: anyone who can view deals may preview a quote linked to a deal, even one another
// user created. Editing and document actions still go through canAccessQuote.
function canViewQuote(user: Doc<"users">, quote: Doc<"crm_quotes">) {
  return canAccessQuote(user, quote) || (Boolean(quote.sourceDealId) && canViewDeals(user.profileKey));
}

async function canAccessInvoice(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  invoice: Doc<"crm_invoices">,
) {
  if (canSeeAllQuotes(user.profileKey)) return true;
  if (invoice.sourceQuoteId) {
    const quote = await ctx.db.get(invoice.sourceQuoteId);
    return quote?.createdByUserId === user._id;
  }
  return invoice.createdByUserId === user._id;
}

async function requireQuoteViewer(ctx: QueryCtx | MutationCtx) {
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

  if (!canViewQuotes(user.profileKey)) {
    throw new ConvexError("You do not have access to Quotes.");
  }

  return user;
}

async function requireQuoteEditor(ctx: QueryCtx | MutationCtx) {
  const user = await requireQuoteViewer(ctx);
  if (!canWriteQuotes(user.profileKey)) {
    throw new ConvexError("You do not have permission to change quotes.");
  }

  return user;
}

async function requireQuoteEditorByUserId(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewQuotes(user.profileKey) || !canWriteQuotes(user.profileKey)) {
    throw new ConvexError("You do not have permission to email quotes or invoices.");
  }
  return user;
}

async function requireQuoteDeleter(ctx: MutationCtx) {
  const user = await requireQuoteViewer(ctx);
  if (!canDeleteQuotes(user.profileKey)) {
    throw new ConvexError("You do not have permission to delete quotes.");
  }

  return user;
}

function requireActiveQuote(quote: Doc<"crm_quotes">) {
  if (quote.archivedAt)
    throw new ConvexError("Restore this archived quote before changing or sending it.");
}

function requireNoPendingConversion(quote: Doc<"crm_quotes">) {
  if (quote.conversionStatus === "pending")
    throw new ConvexError(
      `Quote ${quoteNumber(quote)} is waiting for invoice approval and cannot be changed.`,
    );
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeSenderField(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  if (normalized.length > 120) {
    throw new ConvexError(`${field} must be 120 characters or fewer.`);
  }
  return normalized;
}

function normalizeWebsite(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ConvexError("Company site is required.");
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ConvexError("Company site must be a valid URL or hostname.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConvexError("Company site must use HTTP or HTTPS.");
  }

  if (!parsed.hostname) {
    throw new ConvexError("Company site hostname is required.");
  }

  if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    parsed.pathname = "";
  }

  return parsed.toString();
}

function normalizeStatus(value: string | undefined): QuoteStatus {
  return quoteStatuses.includes(value as QuoteStatus) ? (value as QuoteStatus) : "Draft";
}

function normalizeInvoiceStatus(value: string | undefined): InvoiceStatus {
  return invoiceStatuses.includes(value as InvoiceStatus) ? (value as InvoiceStatus) : "Draft";
}

function normalizeTaxRate(value: number | undefined) {
  const rate = value ?? 15;
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new ConvexError("Tax rate must be between 0% and 100%.");
  }
  return Math.round(rate * 100) / 100;
}

function normalizeAdjustments(values: QuoteAdjustment[] | undefined) {
  if (!values) return [];
  if (values.length > 20) {
    throw new ConvexError("A quote can have at most 20 fees and discounts.");
  }
  return values.map((adjustment, index) => {
    const label = normalizeRequiredText(adjustment.label, "Adjustment label");
    if (label.length > 120) {
      throw new ConvexError("Adjustment labels must be 120 characters or fewer.");
    }
    const id = adjustment.id.trim() || `adjustment-${index + 1}`;
    if (adjustment.percent !== undefined) {
      // Percentage discounts: the Rand amount is recalculated from the product subtotal on save.
      if (adjustment.kind !== "discount") {
        throw new ConvexError("Only discounts can be a percentage.");
      }
      if (!Number.isFinite(adjustment.percent) || adjustment.percent <= 0 || adjustment.percent > 100) {
        throw new ConvexError("A discount percentage must be greater than 0% and at most 100%.");
      }
      return {
        id,
        label,
        kind: adjustment.kind,
        amountZar: 0,
        percent: Math.round(adjustment.percent * 100) / 100,
      };
    }
    if (!Number.isFinite(adjustment.amountZar) || adjustment.amountZar <= 0) {
      throw new ConvexError("Each fee or discount amount must be greater than 0.");
    }
    return {
      id,
      label,
      kind: adjustment.kind,
      amountZar: Math.round(adjustment.amountZar * 100) / 100,
    };
  });
}

function normalizeShipping(value: number | undefined) {
  const amount = value ?? 0;
  if (!Number.isFinite(amount) || amount < 0) {
    throw new ConvexError("Shipping must be zero or greater.");
  }
  return Math.round(amount * 100) / 100;
}

function canonicalPricingInputs(
  values: QuoteAdjustment[] | undefined,
  shippingZar: number | undefined,
) {
  const normalized = normalizeAdjustments(values);
  const legacyShippingZar = normalized
    .filter((adjustment) => adjustment.kind === "fee")
    .reduce((sum, adjustment) => sum + adjustment.amountZar, 0);
  return {
    adjustments: normalized.filter((adjustment) => adjustment.kind === "discount"),
    shippingZar: Math.round((normalizeShipping(shippingZar) + legacyShippingZar) * 100) / 100,
  };
}

function quotePricing(document: {
  totalZar: number;
  taxRatePercent?: number;
  shippingZar?: number;
  adjustments?: QuoteAdjustment[];
}) {
  return calculateStoredQuotePricing(document);
}

function mapQuote(document: {
  archivedAt?: string;
  archivedByUserId?: Id<"users">;
  _id: Id<"crm_quotes">;
  quoteNumber?: string;
  legacyQuoteNumber?: string;
  organizationName: string;
  sourceAccountId?: Id<"crm_accounts">;
  sourceDealId?: Id<"crm_deals">;
  convertedInvoiceId?: Id<"crm_invoices">;
  status: QuoteStatus;
  quoteDate: string;
  ownerName: string;
  salesChannel?: "webshop";
  totalZar: number;
  lineCount: number;
  createdAt?: string;
  updatedAt: string;
  createdByUserId: Id<"users">;
  reviewStatus?: "draft" | "pending_review" | "changes_requested" | "approved";
  revision?: number;
  approvedRevision?: number;
  reviewSubmittedAt?: string;
  reviewedAt?: string;
  reviewedByUserId?: Id<"users">;
  reviewNote?: string;
  reviewOutcomeSeenAt?: string;
  conversionStatus?: "pending" | "returned";
  conversionNote?: string;
  taxRatePercent?: number;
  shippingZar?: number;
  adjustments?: QuoteAdjustment[];
}) {
  const pricing = quotePricing(document);
  return {
    id: document._id,
    quoteNumber: document.quoteNumber ?? String(document._id).toUpperCase(),
    archivedAt: document.archivedAt ?? null,
    archivedByUserId: document.archivedByUserId ?? null,
    legacyQuoteNumber: document.legacyQuoteNumber ?? null,
    organization: document.organizationName,
    sourceAccountId: document.sourceAccountId ?? null,
    sourceDealId: document.sourceDealId ?? null,
    hasInvoice: Boolean(document.convertedInvoiceId),
    convertedInvoiceId: document.convertedInvoiceId ?? null,
    date: document.quoteDate,
    status: document.status,
    total: pricing.grandTotalZar,
    subtotal: pricing.subtotalZar,
    taxRatePercent: pricing.taxRatePercent,
    taxZar: pricing.taxZar,
    shippingZar: pricing.shippingZar,
    adjustments: pricing.adjustments,
    lines: document.lineCount,
    owner: document.ownerName,
    salesChannel: document.salesChannel ?? null,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt,
    createdByUserId: document.createdByUserId,
    reviewStatus: effectiveReviewStatus(document),
    revision: document.revision ?? 1,
    approvedRevision: document.approvedRevision ?? null,
    reviewSubmittedAt: document.reviewSubmittedAt ?? null,
    reviewedAt: document.reviewedAt ?? null,
    reviewedByUserId: document.reviewedByUserId ?? null,
    reviewNote: document.reviewNote ?? null,
    reviewOutcomeSeenAt: document.reviewOutcomeSeenAt ?? null,
    conversionStatus: document.conversionStatus ?? null,
    conversionNote: document.conversionNote ?? null,
    isApproved: isApprovedRevision(document),
  };
}

function quoteNumber(document: Pick<Doc<"crm_quotes">, "_id" | "quoteNumber">) {
  return document.quoteNumber ?? String(document._id).toUpperCase();
}

function mapInvoice(document: {
  _id: Id<"crm_invoices">;
  invoiceNumber: string;
  organizationName: string;
  sourceAccountId?: Id<"crm_accounts">;
  sourceQuoteId?: Id<"crm_quotes">;
  deliveryNoteId?: Id<"crm_delivery_notes">;
  status: InvoiceStatus;
  invoiceDate: string;
  paidAt?: string;
  shipVia?: string;
  trackingNumber?: string;
  shipDate?: string;
  amountPaidZar?: number;
  ownerName: string;
  salesChannel?: "webshop";
  totalZar: number;
  lineCount: number;
  createdAt?: string;
  updatedAt: string;
  taxRatePercent?: number;
  shippingZar?: number;
  adjustments?: QuoteAdjustment[];
}) {
  const pricing = quotePricing(document);
  return {
    id: document._id,
    invoiceNumber: document.invoiceNumber,
    shipVia: document.shipVia ?? null,
    trackingNumber: document.trackingNumber ?? null,
    shipDate: document.shipDate ?? null,
    // Legacy paid invoices have no payment rows: they count as paid in full.
    amountPaid:
      document.status === "Paid" && document.amountPaidZar === undefined
        ? pricing.grandTotalZar
        : (document.amountPaidZar ?? 0),
    balanceDue:
      document.status === "Paid" || document.status === "Cancelled"
        ? 0
        : Math.max(0, roundCents(pricing.grandTotalZar - (document.amountPaidZar ?? 0))),
    organization: document.organizationName,
    sourceAccountId: document.sourceAccountId ?? null,
    sourceQuoteId: document.sourceQuoteId ?? null,
    deliveryNoteId: document.deliveryNoteId ?? null,
    date: document.invoiceDate,
    paidAt: document.paidAt ?? null,
    status: document.status,
    total: pricing.grandTotalZar,
    subtotal: pricing.subtotalZar,
    taxRatePercent: pricing.taxRatePercent,
    taxZar: pricing.taxZar,
    shippingZar: pricing.shippingZar,
    adjustments: pricing.adjustments,
    lines: document.lineCount,
    owner: document.ownerName,
    salesChannel: document.salesChannel ?? null,
    createdAt: document.createdAt ?? null,
    updatedAt: document.updatedAt,
  };
}

function mapDeliveryNote(document: Doc<"crm_delivery_notes">) {
  return {
    id: document._id,
    deliveryNoteNumber: document.deliveryNoteNumber,
    invoiceId: document.invoiceId,
    invoiceNumber: document.invoiceNumber,
    sourceQuoteId: document.sourceQuoteId ?? null,
    organization: document.organizationName,
    date: document.deliveryDate,
    lines: document.lineCount,
    owner: document.ownerName,
    salesChannel: document.salesChannel ?? null,
    stockDeductedAt: document.stockDeductedAt,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

async function getQuoteItems(ctx: QueryCtx | MutationCtx, quoteId: Id<"crm_quotes">) {
  return await ctx.db
    .query("crm_quote_items")
    .withIndex("by_quote", (queryBuilder) => queryBuilder.eq("quoteId", quoteId))
    .collect();
}

async function getInvoiceItems(ctx: QueryCtx | MutationCtx, invoiceId: Id<"crm_invoices">) {
  return await ctx.db
    .query("crm_invoice_items")
    .withIndex("by_invoice", (queryBuilder) => queryBuilder.eq("invoiceId", invoiceId))
    .collect();
}

async function getInvoicePayments(ctx: QueryCtx | MutationCtx, invoiceId: Id<"crm_invoices">) {
  return (
    await ctx.db
      .query("crm_invoice_payments")
      .withIndex("by_invoiceId", (index) => index.eq("invoiceId", invoiceId))
      .collect()
  ).sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.createdAt.localeCompare(b.createdAt));
}

function roundCents(value: number) {
  return Math.round(value * 100) / 100;
}

/** Money has come in: partially paid or paid (delivery notes and shipping details allowed). */
function hasPayment(status: InvoiceStatus) {
  return status === "Paid" || status === "Partially Paid";
}

function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function workspaceToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

/** Paid so far and the balance; a legacy Paid invoice without payment rows is paid in full. */
function invoicePaymentState(
  invoice: Pick<Doc<"crm_invoices">, "status" | "totalZar" | "taxRatePercent" | "shippingZar" | "adjustments">,
  payments: ReadonlyArray<{ amountZar: number }>,
) {
  const grandTotalZar = roundCents(quotePricing(invoice).grandTotalZar);
  const recorded = roundCents(payments.reduce((sum, payment) => sum + payment.amountZar, 0));
  const paidZar = invoice.status === "Paid" && payments.length === 0 ? grandTotalZar : Math.min(recorded, grandTotalZar);
  return { grandTotalZar, paidZar, balanceZar: Math.max(0, roundCents(grandTotalZar - paidZar)) };
}

async function getDeliveryNoteItems(
  ctx: QueryCtx | MutationCtx,
  deliveryNoteId: Id<"crm_delivery_notes">,
) {
  return await ctx.db
    .query("crm_delivery_note_items")
    .withIndex("by_deliveryNoteId", (queryBuilder) =>
      queryBuilder.eq("deliveryNoteId", deliveryNoteId),
    )
    .collect();
}

async function getDocumentSettings(ctx: QueryCtx | MutationCtx) {
  const [workspaceDocument, paymentDocument] = await Promise.all([
    ctx.db.query("workspace_settings").take(1),
    ctx.db.query("quote_payment_settings").take(1),
  ]);

  return {
    workspace: workspaceDocument[0] ?? defaultWorkspaceSettings,
    payment: paymentDocument[0] ?? defaultQuotePaymentSettings,
  };
}

async function getStoredQuoteSenderSettings(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const documents = await ctx.db
    .query("quote_sender_settings")
    .withIndex("by_userId", (queryBuilder) => queryBuilder.eq("userId", userId))
    .take(1);

  return documents[0] ?? null;
}

async function getQuoteSenderSettingsForUser(
  ctx: QueryCtx | MutationCtx,
  user: { _id: Id<"users">; fullName: string } | null,
  workspace: typeof defaultWorkspaceSettings,
  fallbackRepresentative: string,
) {
  if (!user) {
    return {
      companyName: workspace.companyName,
      representative: fallbackRepresentative,
      website: workspace.website,
    };
  }

  const stored = await getStoredQuoteSenderSettings(ctx, user._id);
  if (!stored) {
    return buildDefaultQuoteSenderSettings(user, workspace);
  }

  return {
    companyName: stored.companyName,
    representative: stored.representative,
    website: stored.website,
  };
}

/** Bill To uses the same live Lead Street Address as Ship To, falling back to organization/account details. */
function billToAddressLines(
  shipTo: { addressLines: string[] } | undefined,
  organization: { location?: string; region?: string } | null,
  account: { city?: string } | null,
) {
  if (shipTo?.addressLines.length) return shipTo.addressLines;
  return Array.from(
    new Set(
      [organization?.location, organization?.region, account?.city]
        .map((value) => value?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  );
}

async function buildQuoteDocumentPreview(ctx: QueryCtx, quoteId: Id<"crm_quotes">) {
  const quote = await ctx.db.get(quoteId);
  if (!quote) {
    throw new ConvexError("Quote not found.");
  }

  const [items, account, organization, settings, senderUser, shipTo] = await Promise.all([
    getQuoteItems(ctx, quoteId),
    quote.sourceAccountId ? ctx.db.get(quote.sourceAccountId) : Promise.resolve(null),
    quote.organizationId ? ctx.db.get(quote.organizationId) : Promise.resolve(null),
    getDocumentSettings(ctx),
    ctx.db.get(quote.createdByUserId),
    getQuoteShipTo(ctx, quote.sourceDealId, quote.organizationName, quote.organizationId),
  ]);
  const fromSettings = await getQuoteSenderSettingsForUser(
    ctx,
    senderUser,
    settings.workspace,
    quote.ownerName,
  );
  const pricing = quotePricing(quote);

  return {
    kind: "quote" as const,
    number: quoteNumber(quote),
    legacyReference: quote.legacyQuoteNumber ?? null,
    title: "Quote" as const,
    status: quote.status,
    date: quote.quoteDate,
    organizationName: quote.organizationName,
    ownerName: quote.ownerName,
    website: settings.workspace.website,
    billTo: {
      name: quote.organizationName,
      contactName: account?.contactName ?? null,
      website: account?.website ?? null,
      city: account?.city ?? null,
      addressLines: billToAddressLines(shipTo, organization, account),
    },
    shipTo,
    from: { ...fromSettings, companyName: QUOTE_DOCUMENT_COMPANY_NAME },
    items: items.map((item) => ({
      id: String(item._id),
      productName: item.productName,
      date: quote.quoteDate,
      quantity: item.quantity,
      unitPriceZar: item.unitPriceZar,
      lineTotalZar: item.lineTotalZar,
    })),
    adjustments: pricing.adjustments,
    totalZar: quote.totalZar,
    invoiceDetails: {
      terms: "30 Days from Creation",
      dueDate: quoteDueDate(quote.createdAt),
      taxRate: pricing.taxRatePercent / 100,
      lineSubtotalZar: pricing.lineSubtotalZar,
      discountTotalZar: pricing.discountTotalZar,
      subtotalZar: pricing.subtotalZar,
      taxZar: pricing.taxZar,
      shippingZar: pricing.shippingZar,
      grandTotalZar: pricing.grandTotalZar,
      paymentZar: 0,
      balanceDueZar: pricing.grandTotalZar,
      companyAddressLines: [...DEFAULT_COMPANY_PROFILE.addressLines],
      companyPhone: DEFAULT_COMPANY_PROFILE.phone,
      companyEmail: DEFAULT_COMPANY_PROFILE.email,
      vatNumber: DEFAULT_COMPANY_PROFILE.vatNumber,
      bankingTerms: QUOTE_DOCUMENT_BANKING.terms,
    },
    payment: {
      accountName: QUOTE_DOCUMENT_BANKING.accountName,
      bankName: QUOTE_DOCUMENT_BANKING.bankName,
      branchName: QUOTE_DOCUMENT_BANKING.branchName,
      accountNumber: QUOTE_DOCUMENT_BANKING.accountNumber,
      reference: quoteNumber(quote),
    },
  };
}

async function buildInvoiceDocumentPreview(ctx: QueryCtx, invoiceId: Id<"crm_invoices">) {
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice) {
    throw new ConvexError("Invoice not found.");
  }

  const [items, account, settings, sourceQuote] = await Promise.all([
    getInvoiceItems(ctx, invoiceId),
    invoice.sourceAccountId ? ctx.db.get(invoice.sourceAccountId) : Promise.resolve(null),
    getDocumentSettings(ctx),
    invoice.sourceQuoteId ? ctx.db.get(invoice.sourceQuoteId) : Promise.resolve(null),
  ]);
  const senderUser = await ctx.db.get(sourceQuote?.createdByUserId ?? invoice.createdByUserId);
  const organizationId = invoice.organizationId ?? sourceQuote?.organizationId;
  const [organization, shipTo] = await Promise.all([
    organizationId ? ctx.db.get(organizationId) : Promise.resolve(null),
    getQuoteShipTo(ctx, sourceQuote?.sourceDealId, invoice.organizationName, organizationId),
  ]);
  const fromSettings = await getQuoteSenderSettingsForUser(
    ctx,
    senderUser,
    settings.workspace,
    sourceQuote?.ownerName ?? invoice.ownerName,
  );
  const pricing = quotePricing(invoice);
  const payments = await getInvoicePayments(ctx, invoice._id);
  const payment = invoicePaymentState(invoice, payments);
  // Shipping details appear once money has come in (partially paid or paid).
  const shipped = hasPayment(invoice.status);

  return {
    kind: "invoice" as const,
    number: invoice.invoiceNumber,
    // Unpaid (80%) invoices are proforma; a paid invoice is the tax invoice.
    title: invoice.status === "Paid" ? ("Invoice" as const) : ("Proforma Invoice" as const),
    status: invoice.status,
    date: invoice.invoiceDate,
    organizationName: invoice.organizationName,
    ownerName: invoice.ownerName,
    website: settings.workspace.website,
    billTo: {
      name: invoice.organizationName,
      contactName: account?.contactName ?? null,
      website: account?.website ?? null,
      city: account?.city ?? null,
      addressLines: billToAddressLines(shipTo, organization, account),
    },
    shipTo,
    from: { ...fromSettings, companyName: QUOTE_DOCUMENT_COMPANY_NAME },
    items: items.map((item) => ({
      id: String(item._id),
      productName: item.productName,
      date: sourceQuote?.quoteDate ?? invoice.invoiceDate,
      quantity: item.quantity,
      unitPriceZar: item.unitPriceZar,
      lineTotalZar: item.lineTotalZar,
    })),
    adjustments: pricing.adjustments,
    totalZar: invoice.totalZar,
    invoiceDetails: {
      terms: "Before delivery",
      dueDate: invoice.invoiceDate,
      // Partially paid / paid invoices (Sales Manager edits them); null hides the rows.
      shipDate: shipped ? invoice.shipDate?.trim() || null : null,
      shipVia: shipped ? invoice.shipVia?.trim() || null : null,
      trackingNumber: shipped ? invoice.trackingNumber?.trim() || null : null,
      taxRate: pricing.taxRatePercent / 100,
      lineSubtotalZar: pricing.lineSubtotalZar,
      discountTotalZar: pricing.discountTotalZar,
      subtotalZar: pricing.subtotalZar,
      taxZar: pricing.taxZar,
      shippingZar: pricing.shippingZar,
      grandTotalZar: pricing.grandTotalZar,
      paymentZar: payment.paidZar,
      balanceDueZar: invoice.status === "Cancelled" ? 0 : payment.balanceZar,
      companyAddressLines: [...DEFAULT_COMPANY_PROFILE.addressLines],
      companyPhone: DEFAULT_COMPANY_PROFILE.phone,
      companyEmail: DEFAULT_COMPANY_PROFILE.email,
      vatNumber: DEFAULT_COMPANY_PROFILE.vatNumber,
      bankingTerms: QUOTE_DOCUMENT_BANKING.terms,
    },
    payment: {
      accountName: QUOTE_DOCUMENT_BANKING.accountName,
      bankName: QUOTE_DOCUMENT_BANKING.bankName,
      branchName: QUOTE_DOCUMENT_BANKING.branchName,
      accountNumber: QUOTE_DOCUMENT_BANKING.accountNumber,
      reference: invoice.invoiceNumber,
    },
  };
}

async function buildDeliveryNoteDocumentPreview(
  ctx: QueryCtx,
  deliveryNoteId: Id<"crm_delivery_notes">,
) {
  const deliveryNote = await ctx.db.get(deliveryNoteId);
  if (!deliveryNote) {
    throw new ConvexError("Delivery note not found.");
  }

  const [items, invoice, account, organization, settings, senderUser] = await Promise.all([
    getDeliveryNoteItems(ctx, deliveryNoteId),
    ctx.db.get(deliveryNote.invoiceId),
    deliveryNote.sourceAccountId ? ctx.db.get(deliveryNote.sourceAccountId) : Promise.resolve(null),
    deliveryNote.organizationId ? ctx.db.get(deliveryNote.organizationId) : Promise.resolve(null),
    getDocumentSettings(ctx),
    ctx.db.get(deliveryNote.createdByUserId),
  ]);
  if (!invoice) {
    throw new ConvexError("The invoice for this delivery note no longer exists.");
  }
  const fromSettings = await getQuoteSenderSettingsForUser(
    ctx,
    senderUser,
    settings.workspace,
    deliveryNote.ownerName,
  );

  return {
    kind: "deliveryNote" as const,
    number: deliveryNote.deliveryNoteNumber,
    title: "Delivery Note" as const,
    status: "Generated",
    date: deliveryNote.deliveryDate,
    organizationName: deliveryNote.organizationName,
    ownerName: deliveryNote.ownerName,
    website: DEFAULT_COMPANY_PROFILE.website,
    billTo: {
      name: deliveryNote.organizationName,
      contactName: account?.contactName ?? null,
      website: account?.website ?? null,
      city: account?.city ?? null,
      addressLines: Array.from(
        new Set(
          [organization?.location, organization?.region, account?.city]
            .map((value) => value?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ),
    },
    from: {
      ...fromSettings,
      companyName: DEFAULT_COMPANY_PROFILE.companyName,
      website: DEFAULT_COMPANY_PROFILE.website,
    },
    items: items.map((item) => ({
      id: String(item._id),
      productName: item.productName,
      date: deliveryNote.deliveryDate,
      quantity: item.quantity,
      unitPriceZar: 0,
      lineTotalZar: 0,
    })),
    adjustments: [],
    totalZar: 0,
    deliveryDetails: {
      invoiceNumber: deliveryNote.invoiceNumber,
      deliveryDate: deliveryNote.deliveryDate,
      companyAddressLines: [...DEFAULT_COMPANY_PROFILE.addressLines],
      companyPhone: DEFAULT_COMPANY_PROFILE.phone,
      companyEmail: DEFAULT_COMPANY_PROFILE.email,
      vatNumber: DEFAULT_COMPANY_PROFILE.vatNumber,
    },
    payment: {
      bankName: settings.payment.bankName,
      branchName: settings.payment.branchName,
      accountNumber: settings.payment.accountNumber,
      reference: invoice.invoiceNumber,
    },
  };
}

async function recomputeQuoteTotals(
  ctx: MutationCtx,
  quoteId: Id<"crm_quotes">,
  viewerId: Id<"users">,
) {
  const items = await getQuoteItems(ctx, quoteId);
  const totalZar = items.reduce((sum, item) => sum + item.lineTotalZar, 0);
  await ctx.db.patch(quoteId, {
    totalZar,
    lineCount: items.length,
    updatedAt: new Date().toISOString(),
    updatedByUserId: viewerId,
  });
}

async function documentNumberExists(ctx: MutationCtx, kind: DocumentNumberKind, value: string) {
  if (kind === "quote") {
    return Boolean(
      await ctx.db
        .query("crm_quotes")
        .withIndex("by_quoteNumber", (queryBuilder) => queryBuilder.eq("quoteNumber", value))
        .first(),
    );
  }
  if (kind === "invoice") {
    return Boolean(
      await ctx.db
        .query("crm_invoices")
        .withIndex("by_invoiceNumber", (queryBuilder) => queryBuilder.eq("invoiceNumber", value))
        .first(),
    );
  }
  if (kind === "statement") {
    return Boolean(
      await ctx.db
        .query("crm_customer_statements")
        .withIndex("by_statementNumber", (queryBuilder) => queryBuilder.eq("statementNumber", value))
        .first(),
    );
  }
  return Boolean(
    await ctx.db
      .query("crm_delivery_notes")
      .withIndex("by_deliveryNoteNumber", (queryBuilder) =>
        queryBuilder.eq("deliveryNoteNumber", value),
      )
      .first(),
  );
}

async function highestDocumentNumber(ctx: MutationCtx, kind: DocumentNumberKind) {
  const values =
    kind === "quote"
      ? (await ctx.db.query("crm_quotes").collect()).map((document) => document.quoteNumber)
      : kind === "invoice"
        ? (await ctx.db.query("crm_invoices").collect()).map((document) => document.invoiceNumber)
        : kind === "statement"
          ? (await ctx.db.query("crm_customer_statements").collect()).map((document) => document.statementNumber)
          : (await ctx.db.query("crm_delivery_notes").collect()).map(
            (document) => document.deliveryNoteNumber,
          );
  return values.reduce(
    (highest, value) => Math.max(highest, parseDocumentNumber(kind, value) ?? 0),
    0,
  );
}

async function allocateDocumentNumber(ctx: MutationCtx, kind: DocumentNumberKind) {
  const sequenceDocument = await ctx.db
    .query("document_number_sequences")
    .withIndex("by_kind", (queryBuilder) => queryBuilder.eq("kind", kind))
    .unique();
  let nextNumber = sequenceDocument?.nextNumber ?? (await highestDocumentNumber(ctx, kind)) + 1;
  let value: string;
  try {
    value = formatDocumentNumber(kind, nextNumber);
    while (await documentNumberExists(ctx, kind, value)) {
      nextNumber += 1;
      value = formatDocumentNumber(kind, nextNumber);
    }
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "Document number unavailable.");
  }

  const now = new Date().toISOString();
  if (sequenceDocument) {
    await ctx.db.patch(sequenceDocument._id, { nextNumber: nextNumber + 1, updatedAt: now });
  } else {
    await ctx.db.insert("document_number_sequences", {
      kind,
      nextNumber: nextNumber + 1,
      updatedAt: now,
    });
  }
  return value;
}

async function syncDocumentSequence(
  ctx: MutationCtx,
  kind: DocumentNumberKind,
  nextNumber: number,
) {
  const sequenceDocument = await ctx.db
    .query("document_number_sequences")
    .withIndex("by_kind", (queryBuilder) => queryBuilder.eq("kind", kind))
    .unique();
  const now = new Date().toISOString();
  if (sequenceDocument) {
    if (sequenceDocument.nextNumber < nextNumber) {
      await ctx.db.patch(sequenceDocument._id, { nextNumber, updatedAt: now });
    }
  } else {
    await ctx.db.insert("document_number_sequences", { kind, nextNumber, updatedAt: now });
  }
}

export const backfillDocumentNumbersInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const sortOldestFirst = <T extends { createdAt: string; _creationTime: number }>(
      left: T,
      right: T,
    ) => left.createdAt.localeCompare(right.createdAt) || left._creationTime - right._creationTime;

    const quotes = (await ctx.db.query("crm_quotes").collect()).sort(sortOldestFirst);
    const quoteSequences = new Set<number>();
    let quoteCursor = 1;
    let quotesUpdated = 0;
    for (const document of quotes) {
      const existing = parseDocumentNumber("quote", document.quoteNumber);
      if (existing && !quoteSequences.has(existing)) {
        quoteSequences.add(existing);
        quoteCursor = Math.max(quoteCursor, existing + 1);
        continue;
      }
      while (quoteSequences.has(quoteCursor)) quoteCursor += 1;
      await ctx.db.patch(document._id, { quoteNumber: formatDocumentNumber("quote", quoteCursor) });
      quoteSequences.add(quoteCursor);
      quoteCursor += 1;
      quotesUpdated += 1;
    }

    const invoices = (await ctx.db.query("crm_invoices").collect()).sort(sortOldestFirst);
    const invoiceSequences = new Set<number>();
    const invoiceNumbers = new Map<string, string>();
    let invoiceCursor = 1;
    let invoicesUpdated = 0;
    for (const document of invoices) {
      const existing = parseDocumentNumber("invoice", document.invoiceNumber);
      let nextValue = document.invoiceNumber;
      // Paid invoices imported from QuickBooks keep their own number (quickbooksInvoiceImport.ts).
      if (document.invoiceNumber.startsWith("QB")) {
        invoiceNumbers.set(String(document._id), nextValue);
        continue;
      }
      if (existing && !invoiceSequences.has(existing)) {
        invoiceSequences.add(existing);
        invoiceCursor = Math.max(invoiceCursor, existing + 1);
      } else {
        while (invoiceSequences.has(invoiceCursor)) invoiceCursor += 1;
        nextValue = formatDocumentNumber("invoice", invoiceCursor);
        await ctx.db.patch(document._id, { invoiceNumber: nextValue });
        invoiceSequences.add(invoiceCursor);
        invoiceCursor += 1;
        invoicesUpdated += 1;
      }
      invoiceNumbers.set(String(document._id), nextValue);
    }

    const deliveryNotes = (await ctx.db.query("crm_delivery_notes").collect()).sort(
      sortOldestFirst,
    );
    const deliverySequences = new Set<number>();
    let deliveryCursor = 1;
    let deliveryNotesUpdated = 0;
    for (const document of deliveryNotes) {
      const existing = parseDocumentNumber("delivery_note", document.deliveryNoteNumber);
      let deliveryNoteNumber = document.deliveryNoteNumber;
      if (existing && !deliverySequences.has(existing)) {
        deliverySequences.add(existing);
        deliveryCursor = Math.max(deliveryCursor, existing + 1);
      } else {
        while (deliverySequences.has(deliveryCursor)) deliveryCursor += 1;
        deliveryNoteNumber = formatDocumentNumber("delivery_note", deliveryCursor);
        deliverySequences.add(deliveryCursor);
        deliveryCursor += 1;
      }
      const invoiceNumber =
        invoiceNumbers.get(String(document.invoiceId)) ?? document.invoiceNumber;
      if (
        deliveryNoteNumber !== document.deliveryNoteNumber ||
        invoiceNumber !== document.invoiceNumber
      ) {
        await ctx.db.patch(document._id, { deliveryNoteNumber, invoiceNumber });
        deliveryNotesUpdated += 1;
      }
    }

    await syncDocumentSequence(
      ctx,
      "quote",
      quoteSequences.size ? Math.max(...quoteSequences) + 1 : 1,
    );
    await syncDocumentSequence(
      ctx,
      "invoice",
      invoiceSequences.size ? Math.max(...invoiceSequences) + 1 : 1,
    );
    await syncDocumentSequence(
      ctx,
      "delivery_note",
      deliverySequences.size ? Math.max(...deliverySequences) + 1 : 1,
    );

    return { quotesUpdated, invoicesUpdated, deliveryNotesUpdated };
  },
});

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteEditor(ctx);
    const existing = await ctx.db.query("crm_quotes").take(1);
    if (existing.length > 0) {
      return { seeded: false };
    }

    for (const quote of seedQuotes) {
      const now = new Date().toISOString();
      await ctx.db.insert("crm_quotes", {
        quoteNumber: await allocateDocumentNumber(ctx, "quote"),
        organizationName: quote.organizationName,
        status: quote.status as QuoteStatus,
        quoteDate: quote.quoteDate,
        ownerName: quote.ownerName,
        totalZar: quote.totalZar,
        lineCount: 0,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    }

    return { seeded: true };
  },
});

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    const quotes = (await ctx.db.query("crm_quotes").collect())
      .filter((quote) => !quote.archivedAt && canAccessQuote(viewer, quote))
      .map(mapQuote)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    return {
      quotes,
      invoices: [],
      summary: {
        totalQuotes: quotes.length,
        totalValue: quotes.reduce((sum, quote) => sum + quote.total, 0),
        liveValue: quotes
          .filter((quote) => quote.status === "Sent" || quote.status === "Accepted")
          .reduce((sum, quote) => sum + quote.total, 0),
      },
    };
  },
});

export const listDealQuoteLinks = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    // The invoice made from each quote (80% proforma, or paid), so deals open it instead of the quote.
    const invoiceByQuote = new Map<string, Doc<"crm_invoices">>();
    for (const invoice of await ctx.db.query("crm_invoices").collect()) {
      if (!invoice.sourceQuoteId || invoice.status === "Cancelled") continue;
      const current = invoiceByQuote.get(String(invoice.sourceQuoteId));
      if (!current || current.updatedAt < invoice.updatedAt) invoiceByQuote.set(String(invoice.sourceQuoteId), invoice);
    }

    return (await ctx.db.query("crm_quotes").collect())
      .filter((quote) => quote.sourceDealId && canViewQuote(viewer, quote))
      .map((quote) => ({ ...mapQuote(quote), canEdit: canAccessQuote(viewer, quote) }))
      .flatMap((quote) =>
        quote.sourceDealId
          ? [
              {
                id: quote.id,
                canEdit: quote.canEdit,
                sourceDealId: quote.sourceDealId,
                quoteNumber: quote.quoteNumber,
                invoiceNumber: invoiceByQuote.get(String(quote.id))?.invoiceNumber ?? null,
                invoiceStatus: invoiceByQuote.get(String(quote.id))?.status ?? null,
                organization: quote.organization,
                status: quote.status,
                date: quote.date,
                total: quote.total,
                owner: quote.owner,
                updatedAt: quote.updatedAt,
              },
            ]
          : [],
      )
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  },
});

export const getWorkspace = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    const visibleQuoteDocuments = (await ctx.db.query("crm_quotes").collect()).filter((quote) =>
      canAccessQuote(viewer, quote),
    );
    const visibleQuoteIds = new Set(visibleQuoteDocuments.map((quote) => String(quote._id)));
    const quotes = visibleQuoteDocuments
      .map(mapQuote)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const allInvoices = await ctx.db.query("crm_invoices").collect();
    const invoicedQuoteIds = new Set(allInvoices.map((invoice) => String(invoice.sourceQuoteId)));
    const invoices = allInvoices
      .filter((invoice) => isInvoiceVisible(viewer, invoice, visibleQuoteIds))
      .map(mapInvoice)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    const deliveryNotes = (await ctx.db.query("crm_delivery_notes").collect())
      .filter((note) => isDeliveryNoteVisible(viewer, note, visibleQuoteIds))
      .map(mapDeliveryNote)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    const linkedDealIds = await existingActiveDealIds(
      ctx,
      quotes.map((quote) => quote.sourceDealId),
    );
    const quoteDetails = await Promise.all(
      quotes.map(async (quote) => {
        const items = await getQuoteItems(ctx, quote.id);
        // A link to a deleted deal reads as unlinked so the form and filters can repair it.
        const dealExists = Boolean(quote.sourceDealId && linkedDealIds.exists.has(String(quote.sourceDealId)));
        return {
          ...quote,
          sourceDealId: dealExists ? quote.sourceDealId : null,
          opportunityLinked: Boolean(
            quote.sourceDealId && linkedDealIds.active.has(String(quote.sourceDealId)),
          ),
          hasInvoice: Boolean(quote.convertedInvoiceId) || invoicedQuoteIds.has(String(quote.id)),
          items: items.map((item) => ({
            id: item._id,
            productId: item.productId,
            productName: item.productName,
            unitPriceZar: item.unitPriceZar,
            quantity: item.quantity,
            lineTotalZar: item.lineTotalZar,
          })),
        };
      }),
    );

    // Paid/converted quotes live only under Invoices, so they leave the Quotes list and summary.
    const activeQuotes = quoteDetails.filter((quote) => !quote.archivedAt && !quote.hasInvoice);
    const linkedQuotes = activeQuotes.filter((quote) => quote.opportunityLinked);
    return {
      quotes: activeQuotes,
      // Not listed; kept so existing deep links to converted quotes still open their preview.
      invoicedQuotes: quoteDetails.filter((quote) => !quote.archivedAt && quote.hasInvoice),
      archivedQuotes: quoteDetails
        .filter((quote) => quote.archivedAt)
        .sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!)),
      invoices,
      deliveryNotes,
      summary: {
        totalQuotes: activeQuotes.length,
        totalValue: activeQuotes.reduce((sum, quote) => sum + quote.total, 0),
        linkedValue: linkedQuotes.reduce((sum, quote) => sum + quote.total, 0),
        unlinkedQuotes: activeQuotes.length - linkedQuotes.length,
        liveValue: activeQuotes
          .filter((quote) => quote.status === "Sent" || quote.status === "Accepted")
          .reduce((sum, quote) => sum + quote.total, 0),
        totalInvoices: invoices.length,
        invoiceValue: invoices.reduce((sum, invoice) => sum + invoice.total, 0),
        totalDeliveryNotes: deliveryNotes.length,
      },
    };
  },
});

// Emails > Send: quotes approved by a sales manager whose opportunity is at 50% (quote approved),
// ready to email to the customer. Returns null when the viewer cannot email quotes.
export const listApprovedQuotesForEmail = query({
  args: { search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (
      !user ||
      user.status !== "active" ||
      !canViewQuotes(user.profileKey) ||
      !canWriteQuotes(user.profileKey)
    ) {
      return null;
    }
    const search = (args.search ?? "").trim().toLowerCase().slice(0, 100);
    const deals = await ctx.db
      .query("crm_deals")
      .withIndex("by_probability", (index) => index.eq("probability", 50))
      .collect();
    const rows = [];
    for (const deal of deals) {
      if (isRecordArchived(deal) || deal.status === "Closed Lost") continue;
      const quotes = await ctx.db
        .query("crm_quotes")
        .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
        .collect();
      for (const quote of quotes) {
        if (quote.archivedAt || quote.status === "Declined") continue;
        if (!isApprovedRevision(quote) || !canAccessQuote(user, quote)) continue;
        const number = quoteNumber(quote);
        if (
          search &&
          ![number, quote.organizationName, deal.account, deal.contactName, quote.ownerName].some((value) =>
            value?.toLowerCase().includes(search),
          )
        ) {
          continue;
        }
        rows.push({
          id: quote._id,
          number,
          organization: quote.organizationName,
          totalZar: calculateStoredQuotePricing(quote).grandTotalZar,
          ownerName: quote.ownerName,
          dealId: deal._id,
          dealName: deal.name,
          contactName: deal.contactName,
          contactEmail: deal.contactEmail,
          probability: deal.probability,
          lastSentAt: quote.lastSentAt ?? null,
          updatedAt: quote.updatedAt,
        });
      }
    }
    return rows.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).slice(0, 200);
  },
});

export const listOpportunityOptions = query({
  args: {},
  handler: async (ctx) => {
    await requireQuoteViewer(ctx);
    const [deals, leads] = await Promise.all([
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_leads").collect(),
    ]);
    const primaryByLead = new Map(
      leads
        .filter((lead) => lead.status !== "Disqualified" && lead.primaryOpportunityId)
        .map((lead) => [String(lead._id), String(lead.primaryOpportunityId)]),
    );
    const disqualifiedLeadIds = new Set(
      leads.filter((lead) => lead.status === "Disqualified").map((lead) => String(lead._id)),
    );
    const fallbackPrimaryByLead = new Map<string, string>();
    const leadDealGroups = new Map<string, Doc<"crm_deals">[]>();
    for (const deal of deals) {
      if (!deal.sourceLeadId) continue;
      const key = String(deal.sourceLeadId);
      leadDealGroups.set(key, [...(leadDealGroups.get(key) ?? []), deal]);
    }
    for (const [leadId, linkedDeals] of leadDealGroups) {
      const selected = choosePrimaryLeadOpportunity(linkedDeals);
      if (selected) fallbackPrimaryByLead.set(leadId, String(selected._id));
    }
    return deals
      .filter((deal) => deal.status !== "Closed Lost")
      .filter((deal) => !deal.sourceLeadId || !disqualifiedLeadIds.has(String(deal.sourceLeadId)))
      .filter(
        (deal) =>
          !deal.sourceLeadId ||
          (primaryByLead.get(String(deal.sourceLeadId)) ??
            fallbackPrimaryByLead.get(String(deal.sourceLeadId))) === String(deal._id),
      )
      .map((deal) => ({
        id: deal._id,
        label: `${deal.account} · ${deal.probability}%`,
        account: deal.account,
        contactName: deal.contactName,
        probability: deal.probability,
      }))
      .sort((left, right) => left.account.localeCompare(right.account));
  },
});

export const getReviewQueue = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    if (!isQuoteReviewer(viewer.profileKey)) {
      throw new ConvexError("Sales Manager access is required to review quotes.");
    }

    const quoteDocuments = (await ctx.db.query("crm_quotes").collect())
      .filter((quote) => !quote.archivedAt && Boolean(quote.reviewSubmittedAt))
      .sort((left, right) =>
        (right.reviewSubmittedAt ?? right.updatedAt).localeCompare(
          left.reviewSubmittedAt ?? left.updatedAt,
        ),
      );
    const linkedDealIds = await existingActiveDealIds(
      ctx,
      quoteDocuments.map((quote) => quote.sourceDealId),
    );
    return await Promise.all(
      quoteDocuments.map(async (quote) => {
        const items = await getQuoteItems(ctx, quote._id);
        const dealId = quote.sourceDealId ? String(quote.sourceDealId) : null;
        return {
          ...mapQuote(quote),
          sourceDealId: dealId && linkedDealIds.exists.has(dealId) ? quote.sourceDealId! : null,
          opportunityLinked: Boolean(dealId && linkedDealIds.active.has(dealId)),
          items: items.map((item) => ({
            id: item._id,
            productId: item.productId,
            productName: item.productName,
            unitPriceZar: item.unitPriceZar,
            quantity: item.quantity,
            lineTotalZar: item.lineTotalZar,
          })),
        };
      }),
    );
  },
});

export const listQuoteNotifications = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    const quotes = await ctx.db.query("crm_quotes").collect();
    if (isQuoteReviewer(viewer.profileKey)) {
      const conversionRequests = quotes
        .filter((quote) => !quote.archivedAt && quote.conversionStatus === "pending")
        .map((quote) => ({
          quoteId: quote._id,
          kind: "conversion_requested" as const,
          organizationName: quote.organizationName,
          ownerName: quote.ownerName,
          occurredAt: quote.conversionRequestedAt ?? quote.updatedAt,
          message: `${quote.ownerName} asked to convert a quote to an invoice.`,
        }));
      const reviewRequests = quotes
        .filter((quote) => !quote.archivedAt && effectiveReviewStatus(quote) === "pending_review")
        .sort((left, right) =>
          (right.reviewSubmittedAt ?? right.updatedAt).localeCompare(
            left.reviewSubmittedAt ?? left.updatedAt,
          ),
        )
        .map((quote) => ({
          quoteId: quote._id,
          kind: "review_requested" as const,
          organizationName: quote.organizationName,
          ownerName: quote.ownerName,
          occurredAt: quote.reviewSubmittedAt ?? quote.updatedAt,
          message: `${quote.ownerName} sent a quote for review.`,
        }));
      return [...conversionRequests, ...reviewRequests].sort((left, right) =>
        right.occurredAt.localeCompare(left.occurredAt),
      );
    }

    if (!isSalesperson(viewer.profileKey)) return [];
    const conversionOutcomes = quotes
      .filter(
        (quote) =>
          quote.conversionRequestedByUserId === viewer._id &&
          Boolean(quote.conversionReviewedAt) &&
          (!quote.conversionOutcomeSeenAt ||
            quote.conversionOutcomeSeenAt < (quote.conversionReviewedAt ?? "")) &&
          (quote.conversionStatus === "returned" || Boolean(quote.convertedInvoiceId)),
      )
      .map((quote) => ({
        quoteId: quote._id,
        kind:
          quote.conversionStatus === "returned"
            ? ("conversion_returned" as const)
            : ("conversion_approved" as const),
        organizationName: quote.organizationName,
        ownerName: quote.ownerName,
        occurredAt: quote.conversionReviewedAt ?? quote.updatedAt,
        message:
          quote.conversionStatus === "returned"
            ? "Your invoice conversion was returned."
            : "Your quote was approved as an invoice.",
      }));
    const reviewOutcomes = quotes
      .filter(
        (quote) =>
          !quote.archivedAt &&
          quote.createdByUserId === viewer._id &&
          Boolean(quote.reviewedAt) &&
          (!quote.reviewOutcomeSeenAt || quote.reviewOutcomeSeenAt < (quote.reviewedAt ?? "")) &&
          (quote.reviewStatus === "approved" || quote.reviewStatus === "changes_requested"),
      )
      .sort((left, right) => (right.reviewedAt ?? "").localeCompare(left.reviewedAt ?? ""))
      .map((quote) => ({
        quoteId: quote._id,
        kind:
          quote.reviewStatus === "approved"
            ? ("review_approved" as const)
            : ("changes_requested" as const),
        organizationName: quote.organizationName,
        ownerName: quote.ownerName,
        occurredAt: quote.reviewedAt ?? quote.updatedAt,
        message:
          quote.reviewStatus === "approved"
            ? "Your quote was approved."
            : "Your quote was returned for changes.",
      }));
    return [...conversionOutcomes, ...reviewOutcomes].sort((left, right) =>
      right.occurredAt.localeCompare(left.occurredAt),
    );
  },
});

export const searchEmailRecipients = query({
  args: { search: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const search = args.search.trim();
    if (!search) return [];
    if (search.length > 100) throw new ConvexError("Search must be 100 characters or fewer.");
    const [leads, deals, contacts] = await Promise.all([
      canViewLeads(viewer.profileKey) ? ctx.db.query("crm_leads").collect() : [],
      canViewDeals(viewer.profileKey) ? ctx.db.query("crm_deals").collect() : [],
      canAccessOrganizationManagementModule(viewer.profileKey, "contacts", "view")
        ? ctx.db.query("crm_contacts").collect()
        : [],
    ]);
    return searchQuoteEmailRecipients(leads, deals, contacts, search);
  },
});

export const getQuoteDocumentPreview = query({
  args: {
    quoteId: v.id("crm_quotes"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || !canViewQuote(viewer, quote)) {
      throw new ConvexError("Quote not found or access denied.");
    }
    return buildQuoteDocumentPreview(ctx, args.quoteId);
  },
});

/**
 * The document for a deal's linked quote: its invoice (proforma until paid) when one was made and
 * the viewer may see it, otherwise the quote itself. Used by Campaigns and Deals previews.
 */
export const getLinkedDocumentPreview = query({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || !canViewQuote(viewer, quote)) {
      throw new ConvexError("Quote not found or access denied.");
    }
    const invoices = (
      await ctx.db
        .query("crm_invoices")
        .withIndex("by_sourceQuoteId", (index) => index.eq("sourceQuoteId", quote._id))
        .collect()
    )
      .filter((invoice) => invoice.status !== "Cancelled")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const invoice = invoices[0];
    if (invoice && (await canAccessInvoice(ctx, viewer, invoice))) {
      return buildInvoiceDocumentPreview(ctx, invoice._id);
    }
    return buildQuoteDocumentPreview(ctx, quote._id);
  },
});

export const getInvoiceDocumentPreview = query({
  args: {
    invoiceId: v.id("crm_invoices"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || !(await canAccessInvoice(ctx, viewer, invoice))) {
      throw new ConvexError("Invoice not found or access denied.");
    }
    return buildInvoiceDocumentPreview(ctx, args.invoiceId);
  },
});

export const getDeliveryNoteDocumentPreview = query({
  args: {
    deliveryNoteId: v.id("crm_delivery_notes"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const note = await ctx.db.get(args.deliveryNoteId);
    const sourceQuote = note?.sourceQuoteId ? await ctx.db.get(note.sourceQuoteId) : null;
    if (
      !note ||
      (!canSeeAllQuotes(viewer.profileKey) && sourceQuote?.createdByUserId !== viewer._id)
    ) {
      throw new ConvexError("Delivery note not found or access denied.");
    }
    return buildDeliveryNoteDocumentPreview(ctx, args.deliveryNoteId);
  },
});

/** Names for the quote/invoice email recipients, for {{first_name}} / {{name}}. */
export const getEmailRecipientNames = internalQuery({
  args: { actorUserId: v.id("users"), emails: v.array(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    const emails = args.emails.map((email) => email.trim().toLowerCase()).slice(0, 50);
    const contacts = canAccessOrganizationManagementModule(viewer.profileKey, "contacts", "view")
      ? (
          await Promise.all(
            emails.map((email) =>
              ctx.db.query("crm_contacts").withIndex("by_email", (index) => index.eq("email", email)).collect(),
            ),
          )
        ).flat()
      : [];
    const [leads, deals] = await Promise.all([
      canViewLeads(viewer.profileKey) ? ctx.db.query("crm_leads").collect() : [],
      canViewDeals(viewer.profileKey) ? ctx.db.query("crm_deals").collect() : [],
    ]);
    return recipientNamesByEmail(emails, leads, deals, contacts);
  },
});

export const getDocumentEmailPayload = internalQuery({
  args: {
    actorUserId: v.id("users"),
    kind: v.union(v.literal("quote"), v.literal("invoice")),
    documentId: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);

    if (args.kind === "quote") {
      const quoteId = ctx.db.normalizeId("crm_quotes", args.documentId);
      const quote = quoteId ? await ctx.db.get(quoteId) : null;
      if (!quoteId || !quote || !canAccessQuote(viewer, quote)) {
        throw new ConvexError("Quote not found or access denied.");
      }
      requireActiveQuote(quote);
      if (!isApprovedRevision(quote)) {
        throw new ConvexError("This quote must be approved before it can be sent.");
      }
      const emailSender = await requireUserEmailSender(ctx, viewer);
      return { ...(await buildQuoteDocumentPreview(ctx, quoteId)), emailSender };
    }

    const invoiceId = ctx.db.normalizeId("crm_invoices", args.documentId);
    const invoice = invoiceId ? await ctx.db.get(invoiceId) : null;
    if (!invoiceId || !invoice || !(await canAccessInvoice(ctx, viewer, invoice))) {
      throw new ConvexError("Invoice not found or access denied.");
    }
    const emailSender = await requireUserEmailSender(ctx, viewer);
    return { ...(await buildInvoiceDocumentPreview(ctx, invoiceId)), emailSender };
  },
});

export const getEmailOpportunity = query({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || !canAccessQuote(viewer, quote)) throw new ConvexError("Quote not found.");
    // `approved` lets the send dialog explain the approval gate instead of failing on send.
    const deal = quote.sourceDealId ? await ctx.db.get(quote.sourceDealId) : null;
    // `recipientEmail` prefills the To field with the email of the quote's deal/lead.
    const recipientEmail = await documentRecipientEmail(ctx, quote.sourceDealId, quote.organizationName, quote.organizationId);
    return { sourceDealId: deal ? deal._id : null, approved: isApprovedRevision(quote), recipientEmail };
  },
});

// The invoice Send dialog's To prefill: resolved through the invoice's source quote (its deal/lead),
// otherwise the one unambiguous lead for the invoice's organization.
export const getInvoiceEmailRecipient = query({
  args: { invoiceId: v.id("crm_invoices") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || !(await canAccessInvoice(ctx, viewer, invoice))) {
      throw new ConvexError("Invoice not found or access denied.");
    }
    const quote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
    const recipientEmail = await documentRecipientEmail(
      ctx,
      quote?.sourceDealId,
      quote?.organizationName ?? invoice.organizationName,
      quote?.organizationId ?? invoice.organizationId,
    );
    return { recipientEmail };
  },
});

async function documentRecipientEmail(
  ctx: QueryCtx,
  sourceDealId: Id<"crm_deals"> | undefined,
  organizationName: string,
  organizationId: Id<"crm_organizations"> | undefined,
) {
  const deal = sourceDealId ? await ctx.db.get(sourceDealId) : null;
  const contact = deal?.sourceContactId ? await ctx.db.get(deal.sourceContactId) : null;
  const dealLead = deal?.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
  const linked = quoteLinkedRecipientEmail({ deal, contact, lead: dealLead });
  if (linked) return linked;
  const lead = await resolveQuoteLead(ctx, sourceDealId, organizationName, organizationId);
  return quoteLinkedRecipientEmail({ lead });
}

export const linkEmailOpportunity = internalMutation({
  args: {
    actorUserId: v.id("users"),
    quoteId: v.id("crm_quotes"),
    sourceDealId: v.id("crm_deals"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || !canAccessQuote(viewer, quote) || !isApprovedRevision(quote))
      throw new ConvexError("This quote is not approved for sending.");
    requireActiveQuote(quote);
    if (
      quote.sourceDealId &&
      quote.sourceDealId !== args.sourceDealId &&
      (await ctx.db.get(quote.sourceDealId))
    )
      throw new ConvexError("This quote already has an opportunity. Change it in the quote form.");
    await validateSourceDeal(ctx, args.sourceDealId);
    await ctx.db.patch(quote._id, { sourceDealId: args.sourceDealId });
    await reclassifyQuoteOpportunities(ctx, [args.sourceDealId], viewer, "quote-linked");
  },
});

// Quotes row menu "Link opportunity": set, change, or clear only the quote's opportunity, or
// create a new opportunity for the quote's organization. Never touches pricing or approval state.
export const linkQuoteOpportunity = mutation({
  args: {
    quoteId: v.id("crm_quotes"),
    sourceDealId: v.optional(v.union(v.id("crm_deals"), v.null())),
    createNew: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || !canAccessQuote(viewer, quote)) throw new ConvexError("Quote not found.");
    requireActiveQuote(quote);
    let dealId: Id<"crm_deals"> | undefined;
    if (args.createNew) {
      const now = new Date().toISOString();
      const items = await getQuoteItems(ctx, quote._id);
      const representative = items.reduce<(typeof items)[number] | undefined>(
        (largest, item) => (!largest || item.lineTotalZar > largest.lineTotalZar ? item : largest),
        undefined,
      );
      const probability = isApprovedRevision(quote) ? 50 : 40;
      dealId = await ctx.db.insert("crm_deals", {
        name: `${quote.organizationName} - ${quoteNumber(quote)}`,
        account: quote.organizationName,
        organizationId: quote.organizationId,
        contactName: "",
        contactEmail: "",
        stage: stageForProbability(probability),
        status: "On Track",
        value: calculateStoredQuotePricing(quote).grandTotalZar,
        probability,
        closeDate: daysAfter(now.slice(0, 10), 30),
        ownerName: quote.ownerName,
        description: `Created from quote ${quoteNumber(quote)}.`,
        leadSource: "Quote",
        productId: representative ? String(representative.productId) : "",
        quantity: representative?.quantity ?? 1,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });
    } else if (args.sourceDealId) {
      dealId = (await validateSourceDeal(ctx, args.sourceDealId))!._id;
    }
    const previousDealId = quote.sourceDealId;
    if (previousDealId === dealId) return { sourceDealId: dealId ?? null };
    await ctx.db.patch(quote._id, { sourceDealId: dealId });
    await syncQuoteOpportunity(ctx, previousDealId, viewer._id);
    await syncQuoteOpportunity(ctx, dealId, viewer._id);
    await reclassifyQuoteOpportunities(ctx, [previousDealId, dealId], viewer, "quote-linked");
    return { sourceDealId: dealId ?? null };
  },
});

export const reconcileQuoteOpportunities = internalMutation({
  args: {
    actorUserId: v.id("users"),
    quoteId: v.optional(v.id("crm_quotes")),
    dealId: v.optional(v.id("crm_deals")),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    if (viewer.profileKey !== "admin") throw new ConvexError("Administrator access required.");
    const audits = await ctx.db.query("audit_events").collect();
    const sentAt = new Map<string, string>();
    for (const event of audits)
      if (event.eventType === "quote.email_sent") {
        const previous = sentAt.get(event.aggregateId);
        if (!previous || event.occurredAt > previous)
          sentAt.set(event.aggregateId, event.occurredAt);
      }
    if (args.quoteId || args.dealId) {
      if (!args.quoteId || !args.dealId) throw new ConvexError("Supply both quote and deal IDs.");
      const quote = await ctx.db.get(args.quoteId);
      const deal = await ctx.db.get(args.dealId);
      const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
      if (
        !quote ||
        !deal ||
        normalize(quote.organizationName) !== normalize(deal.account) ||
        !sentAt.has(String(quote._id))
      )
        throw new ConvexError("The historical quote and opportunity do not match.");
      if (quote.sourceDealId && quote.sourceDealId !== deal._id)
        throw new ConvexError("The quote is already linked elsewhere.");
      await ctx.db.patch(quote._id, { sourceDealId: deal._id });
    }
    const quotes = await ctx.db.query("crm_quotes").collect();
    const dealIds = new Set<Id<"crm_deals">>();
    let timestampsUpdated = 0;
    for (const quote of quotes) {
      const timestamp = sentAt.get(String(quote._id));
      if (timestamp && (!quote.lastSentAt || timestamp > quote.lastSentAt)) {
        await ctx.db.patch(quote._id, { lastSentAt: timestamp });
        timestampsUpdated++;
      }
      if (
        quote.sourceDealId &&
        (timestamp || quote.lastSentAt || quote.importSource === "legacy_pdf")
      )
        dealIds.add(quote.sourceDealId);
    }
    for (const id of dealIds) await syncQuoteOpportunity(ctx, id, viewer._id);
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "forecast.imported",
      aggregateType: "forecast",
      aggregateId: args.dealId ?? "quote-opportunity-backfill",
      detail: `Reconciled ${dealIds.size} quote-backed opportunities.`,
      data: {
        quoteId: args.quoteId ?? null,
        timestampsUpdated,
        opportunitiesUpdated: dealIds.size,
      },
      metadata: { source: "quote-opportunity-reconciliation" },
    });
    return { timestampsUpdated, opportunitiesUpdated: dealIds.size };
  },
});

// One-off repair: quotes whose sourceDealId points at a deal that was deleted before deal deletion
// unlinked its quotes. Dry run by default; `apply: true` clears the dangling links.
export const clearDanglingDealLinks = internalMutation({
  args: { actorUserId: v.id("users"), apply: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    if (viewer.profileKey !== "admin") throw new ConvexError("Administrator access required.");
    const dangling = [];
    for (const quote of await ctx.db.query("crm_quotes").collect()) {
      if (quote.sourceDealId && !(await ctx.db.get(quote.sourceDealId))) dangling.push(quote);
    }
    const quotes = dangling.map((quote) => ({
      quoteId: quote._id,
      quoteNumber: quoteNumber(quote),
      organizationName: quote.organizationName,
      missingDealId: quote.sourceDealId,
    }));
    if (!args.apply || dangling.length === 0) return { applied: false, quotes };
    for (const quote of dangling) await ctx.db.patch(quote._id, { sourceDealId: undefined });
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "forecast.imported",
      aggregateType: "forecast",
      aggregateId: "quote-dangling-deal-links",
      detail: `Cleared ${dangling.length} quote links to deleted opportunities.`,
      data: { quoteNumbers: quotes.map((quote) => quote.quoteNumber) },
      metadata: { source: "quote-dangling-deal-links" },
    });
    return { applied: true, quotes };
  },
});

export const markDocumentEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    kind: v.union(v.literal("quote"), v.literal("invoice")),
    documentId: v.string(),
    recipient: v.string(),
    subject: v.string(),
    emailId: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    const sender = await requireUserEmailSender(ctx, viewer);
    if (sender.senderEmail !== args.senderEmail) {
      throw new ConvexError("Your email sender address changed before delivery was recorded.");
    }
    if (await successfulSendRecorded(ctx, args.kind, args.documentId, args.emailId)) return;
    const now = new Date().toISOString();

    if (args.kind === "quote") {
      const quoteId = ctx.db.normalizeId("crm_quotes", args.documentId);
      const quote = quoteId ? await ctx.db.get(quoteId) : null;
      if (!quoteId || !quote) {
        throw new ConvexError("Quote not found.");
      }
      if (!canAccessQuote(viewer, quote) || !isApprovedRevision(quote)) {
        throw new ConvexError("This quote is not approved for sending.");
      }
      await ctx.db.patch(quoteId, {
        lastSentAt: now,
        status: quote.status === "Draft" ? "Sent" : quote.status,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
      await syncQuoteOpportunity(ctx, quote.sourceDealId, viewer._id);
      await recordDealActivity(ctx, quote.sourceDealId, now, true);
      await reclassifyDealOpportunity(
        ctx,
        quote.sourceDealId,
        viewer,
        "quote-email-accepted",
        { contacted: true },
        now,
      );
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "quote.email_sent",
        aggregateType: "quote",
        aggregateId: String(quoteId),
        detail: `${viewer.fullName} emailed quote ${quoteNumber(quote)}.`,
        data: {
          recipient: args.recipient,
          subject: args.subject,
          emailId: args.emailId,
          senderEmail: args.senderEmail,
        },
      });
      return;
    }

    const invoiceId = ctx.db.normalizeId("crm_invoices", args.documentId);
    const invoice = invoiceId ? await ctx.db.get(invoiceId) : null;
    if (!invoiceId || !invoice) {
      throw new ConvexError("Invoice not found.");
    }
    if (!(await canAccessInvoice(ctx, viewer, invoice))) {
      throw new ConvexError("Invoice access denied.");
    }
    await ctx.db.patch(invoiceId, {
      status: invoice.status === "Draft" ? "Sent" : invoice.status,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    const sourceQuote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
    await recordDealActivity(ctx, sourceQuote?.sourceDealId, now, true);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.email_sent",
      aggregateType: "invoice",
      aggregateId: String(invoiceId),
      detail: `${viewer.fullName} emailed invoice ${invoice.invoiceNumber}.`,
      data: {
        recipient: args.recipient,
        subject: args.subject,
        emailId: args.emailId,
        senderEmail: args.senderEmail,
      },
    });
  },
});

export const getMySenderSettings = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    const settings = await getDocumentSettings(ctx);
    const senderSettings = await getQuoteSenderSettingsForUser(
      ctx,
      viewer,
      settings.workspace,
      viewer.fullName,
    );
    const stored = await getStoredQuoteSenderSettings(ctx, viewer._id);

    return {
      ...senderSettings,
      updatedAt: stored?.updatedAt ?? "",
      updatedByUserId: stored?.updatedByUserId ?? viewer._id,
    };
  },
});

export const updateMySenderSettings = mutation({
  args: {
    companyName: v.string(),
    representative: v.string(),
    website: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const normalized = {
      companyName: normalizeSenderField(args.companyName, "Company name"),
      representative: normalizeSenderField(args.representative, "Your name"),
      website: normalizeWebsite(args.website),
    };
    const now = new Date().toISOString();
    const existing = await getStoredQuoteSenderSettings(ctx, viewer._id);

    let id: Id<"quote_sender_settings">;
    if (existing) {
      id = existing._id;
      await ctx.db.patch(existing._id, {
        ...normalized,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    } else {
      id = await ctx.db.insert("quote_sender_settings", {
        userId: viewer._id,
        ...normalized,
        updatedAt: now,
        updatedByUserId: viewer._id,
      });
    }

    const stored = await ctx.db.get(id);
    if (!stored) {
      throw new ConvexError("Failed to load quote sender settings after update.");
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "settings.quote_sender_updated",
      aggregateType: "settings",
      aggregateId: String(id),
      detail: `${viewer.fullName} updated their quote sender settings.`,
      data: normalized,
      metadata: existing
        ? {
            previousSettings: {
              companyName: existing.companyName,
              representative: existing.representative,
              website: existing.website,
            },
          }
        : null,
    });

    return {
      companyName: stored.companyName,
      representative: stored.representative,
      website: stored.website,
      updatedAt: stored.updatedAt,
      updatedByUserId: stored.updatedByUserId,
    };
  },
});

function importedMoney(value: number, field: string) {
  if (!Number.isFinite(value) || value < 0) {
    throw new ConvexError(`${field} must be zero or greater.`);
  }
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function importedDate(value: string) {
  const normalized = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new ConvexError("Quote date must use YYYY-MM-DD format.");
  }
  const parsed = Date.parse(`${normalized}T00:00:00Z`);
  if (!Number.isFinite(parsed)) throw new ConvexError("Quote date is invalid.");
  return normalized;
}

function daysAfter(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function resolveImportedOrganization(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  organizationName: string,
  contactName: string,
  now: string,
) {
  const organizations = await ctx.db.query("crm_organizations").collect();
  const exact = organizations.find(
    (organization) => normalizeLegacyImportKey(organization.name) === normalizeLegacyImportKey(organizationName),
  );
  if (exact) return { organization: exact, created: false };

  const contactKey = normalizeLegacyImportKey(contactName);
  if (contactKey) {
    const contactMatches = organizations.filter(
      (organization) => normalizeLegacyImportKey(organization.contactName ?? "") === contactKey,
    );
    if (contactMatches.length === 1) return { organization: contactMatches[0], created: false };
  }

  const ranked = organizations
    .map((organization) => ({ organization, score: legacyOrganizationNameScore(organizationName, organization.name) }))
    .filter((entry) => entry.score >= 0.8)
    .sort((left, right) => right.score - left.score);
  const topMatch = ranked[0];
  if (topMatch && (ranked.length === 1 || topMatch.score - (ranked[1]?.score ?? 0) >= 0.15)) {
    return { organization: topMatch.organization, created: false };
  }

  const organizationId = await ctx.db.insert("crm_organizations", {
    name: organizationName,
    type: "Primary",
    status: "Prospect",
    location: "Unspecified",
    region: "Unspecified",
    website: "",
    phone: "",
    email: "",
    sizeLabel: "",
    learnerCount: 0,
    gradeBands: [],
    currentSolutions: [],
    ownerUserId: viewer._id,
    ownerName: viewer.fullName,
    notes: "Created automatically from an approved legacy quote PDF.",
    lastContactAt: "",
    nextFollowUpAt: "",
    contactName: contactName || undefined,
    dealsCount: 0,
    openDeals: 0,
    touchpoints: 0,
    totalValueZar: 0,
    industry: "Education",
    city: "",
    employeeBand: "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });
  const organization = await ctx.db.get(organizationId);
  if (!organization) throw new ConvexError("The automatically created organization could not be loaded.");
  return { organization, created: true };
}

async function resolveImportedProduct(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  products: Doc<"crm_products">[],
  sourceDescription: string,
  unitPriceZar: number,
  now: string,
) {
  const sourceKey = normalizeLegacyImportKey(sourceDescription);
  const exact = products.find(
    (product) =>
      normalizeLegacyImportKey(product.name) === sourceKey ||
      normalizeLegacyImportKey(product.sku) === sourceKey,
  );
  if (exact) return { product: exact, created: false };

  const aliasSku = legacyProductAliasSku(sourceDescription);
  const alias = aliasSku
    ? products.find((product) => product.sku.toUpperCase() === aliasSku)
    : undefined;
  if (alias) return { product: alias, created: false };

  const skuSeed = legacyProductSkuSeed(sourceDescription);
  let sku = skuSeed;
  let suffix = 2;
  while (products.some((product) => product.sku.toUpperCase() === sku)) {
    sku = `${skuSeed}-${suffix}`;
    suffix += 1;
  }
  const productId = await ctx.db.insert("crm_products", {
    sku,
    name: sourceDescription,
    category: "Legacy quote import",
    priceZar: unitPriceZar,
    currency: "ZAR",
    stockMode: "On request",
    stockQuantity: 0,
    lowStockThreshold: 0,
    status: "Draft",
    description: "Created automatically from an approved legacy quote PDF.",
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });
  const product = await ctx.db.get(productId);
  if (!product) throw new ConvexError("An automatically created product could not be loaded.");
  products.push(product);
  return { product, created: true };
}

export const importApprovedPdfQuote = mutation({
  args: {
    legacyQuoteNumber: v.string(),
    quoteDate: v.string(),
    organizationName: v.string(),
    contactName: v.optional(v.string()),
    taxRatePercent: v.number(),
    subtotalZar: v.number(),
    taxZar: v.number(),
    shippingZar: v.number(),
    grandTotalZar: v.number(),
    discountZar: v.optional(v.number()),
    items: v.array(approvedPdfQuoteItemValidator),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const legacyQuoteNumber = normalizeRequiredText(args.legacyQuoteNumber, "Legacy quote number");
    if (legacyQuoteNumber.length > 80) {
      throw new ConvexError("Legacy quote number must be 80 characters or fewer.");
    }
    const quoteDate = importedDate(args.quoteDate);
    const organizationName = normalizeRequiredText(args.organizationName, "Organization name");
    const contactName = args.contactName?.trim() ?? "";
    const now = new Date().toISOString();
    const resolvedOrganization = await resolveImportedOrganization(ctx, viewer, organizationName, contactName, now);
    const organization = resolvedOrganization.organization;
    if (args.items.length === 0) throw new ConvexError("The imported quote has no line items.");
    if (args.items.length > 100) {
      throw new ConvexError("An imported quote can contain at most 100 line items.");
    }

    const catalogProducts = await ctx.db.query("crm_products").collect();
    const createdProductNames: string[] = [];
    const normalizedItems: Array<{
      productId: Id<"crm_products">;
      productName: string;
      quantity: number;
      unitPriceZar: number;
      lineTotalZar: number;
    }> = [];
    for (const item of args.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new ConvexError("Each imported quantity must be greater than zero.");
      }
      const unitPriceZar = importedMoney(item.unitPriceZar, "Imported unit price");
      const sourceDescription = normalizeRequiredText(
        item.sourceDescription,
        "Product description",
      );
      if (sourceDescription.length > 300) {
        throw new ConvexError("Imported product descriptions must be 300 characters or fewer.");
      }
      const resolvedProduct = await resolveImportedProduct(
        ctx,
        viewer,
        catalogProducts,
        sourceDescription,
        unitPriceZar,
        now,
      );
      const product = resolvedProduct.product;
      if (resolvedProduct.created) createdProductNames.push(product.name);
      normalizedItems.push({
        productId: product._id,
        productName: product.name,
        quantity: item.quantity,
        unitPriceZar,
        lineTotalZar: importedMoney(unitPriceZar * item.quantity, "Imported line total"),
      });
    }

    const subtotalZar = importedMoney(args.subtotalZar, "Subtotal");
    const taxZar = importedMoney(args.taxZar, "Tax");
    const shippingZar = importedMoney(args.shippingZar, "Shipping");
    const grandTotalZar = importedMoney(args.grandTotalZar, "Grand total");
    const discountZar = importedMoney(args.discountZar ?? 0, "Discount");
    const taxRatePercent = normalizeTaxRate(args.taxRatePercent);
    const lineSubtotalZar = normalizedItems.reduce((sum, item) => sum + item.lineTotalZar, 0);
    if (Math.abs(lineSubtotalZar - discountZar - subtotalZar) > 0.11) {
      throw new ConvexError("Imported line items do not reconcile with the PDF subtotal.");
    }
    const adjustments: QuoteAdjustment[] =
      discountZar > 0
        ? [
            {
              id: "legacy-pdf-discount",
              label: "Legacy quote discount",
              kind: "discount",
              amountZar: discountZar,
            },
          ]
        : [];
    const calculated = calculateQuoteTotals(
      lineSubtotalZar,
      adjustments,
      taxRatePercent,
      shippingZar,
    );
    if (Math.abs(calculated.taxZar - taxZar) > 0.11) {
      throw new ConvexError("Imported tax does not reconcile with the PDF subtotal.");
    }
    if (Math.abs(calculated.grandTotalZar - grandTotalZar) > 0.11) {
      throw new ConvexError("Imported totals do not reconcile with the PDF grand total.");
    }

    const quoteNumberValue = await allocateDocumentNumber(ctx, "quote");
    const representative = normalizedItems.reduce((largest, item) =>
      item.lineTotalZar > largest.lineTotalZar ? item : largest,
    );
    const opportunityId = await ctx.db.insert("crm_deals", {
      name: `${organization.name} - ${quoteNumberValue}`,
      account: organization.name,
      organizationId: organization._id,
      contactName,
      contactEmail: "",
      stage: stageForProbability(50),
      status: "On Track",
      value: grandTotalZar,
      probability: 50,
      closeDate: daysAfter(quoteDate, 30),
      ownerName: viewer.fullName,
      description: `Imported from legacy quote ${legacyQuoteNumber}.`,
      leadSource: "Legacy quote PDF",
      productId: String(representative.productId),
      quantity: representative.quantity,
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    const quoteId = await ctx.db.insert("crm_quotes", {
      quoteNumber: quoteNumberValue,
      legacyQuoteNumber,
      importSource: "legacy_pdf",
      organizationName: organization.name,
      organizationId: organization._id,
      sourceDealId: opportunityId,
      status: "Draft",
      reviewStatus: "approved",
      revision: 1,
      approvedRevision: 1,
      reviewedAt: now,
      reviewedByUserId: viewer._id,
      reviewNote: `Imported as an approved legacy quote (${legacyQuoteNumber}).`,
      taxRatePercent,
      shippingZar,
      adjustments,
      quoteDate,
      ownerName: viewer.fullName,
      totalZar: subtotalZar,
      lineCount: normalizedItems.length,
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });
    for (const item of normalizedItems) {
      await ctx.db.insert("crm_quote_items", {
        quoteId,
        productId: item.productId,
        productName: item.productName,
        unitPriceZar: item.unitPriceZar,
        quantity: item.quantity,
        lineTotalZar: item.lineTotalZar,
        createdAt: now,
      });
    }

    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "quote.imported",
      aggregateType: "quote",
      aggregateId: quoteId,
      detail: `${viewer.fullName} imported approved legacy quote ${legacyQuoteNumber} as ${quoteNumberValue}.`,
      data: {
        legacyQuoteNumber,
        quoteNumber: quoteNumberValue,
        opportunityId,
        probability: 50,
        automaticallyCreatedOrganization: resolvedOrganization.created,
        automaticallyCreatedProducts: createdProductNames,
      },
      metadata: { source: "legacy-pdf" },
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "forecast.imported",
      aggregateType: "forecast",
      aggregateId: opportunityId,
      detail: `Created a 50% opportunity for imported quote ${quoteNumberValue}.`,
      data: { quoteId, legacyQuoteNumber, probability: 50 },
      metadata: { source: "legacy-pdf" },
    });
    await syncQuoteOpportunity(ctx, opportunityId, viewer._id);
    return {
      id: quoteId,
      quoteNumber: quoteNumberValue,
      opportunityId,
      organizationName: organization.name,
      createdOrganization: resolvedOrganization.created,
      createdProducts: createdProductNames,
    };
  },
});

// Catalog price, or the negotiated price typed on the line for "Customised App" products.
function quoteLineUnitPrice(
  product: { name: string; priceZar: number; category?: string },
  requestedPriceZar?: number,
  savedPriceZar?: number,
) {
  try {
    return resolveQuoteLineUnitPrice(product, requestedPriceZar, savedPriceZar);
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "Line price is invalid.");
  }
}

export const createQuote = mutation({
  args: {
    organizationName: v.string(),
    sourceAccountId: v.optional(v.id("crm_accounts")),
    sourceDealId: v.optional(v.union(v.id("crm_deals"), v.null())),
    status: v.optional(v.string()),
    taxRatePercent: v.optional(v.number()),
    shippingZar: v.optional(v.number()),
    adjustments: v.optional(v.array(adjustmentValidator)),
    allocation: v.optional(allocationValidator),
    items: v.array(
      v.object({
        productId: v.id("crm_products"),
        quantity: v.number(),
        // Only used for negotiated-price products ("Customised App"); ignored for others.
        unitPriceZar: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const organizationName = normalizeRequiredText(args.organizationName, "Organization");
    await validateSourceDeal(ctx, args.sourceDealId);
    if (args.items.length === 0) {
      throw new ConvexError("Add at least one line item.");
    }

    const products = [];
    for (const item of args.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new ConvexError("Each line quantity must be greater than 0.");
      }
      const product = await ctx.db.get(item.productId);
      if (!product) {
        throw new ConvexError("One or more products could not be found.");
      }
      products.push({ item, product, unitPriceZar: quoteLineUnitPrice(product, item.unitPriceZar) });
    }

    if (
      !isQuoteReviewer(viewer.profileKey) &&
      (args.taxRatePercent !== undefined || args.shippingZar !== undefined || args.adjustments)
    ) {
      throw new ConvexError("Only a Sales Manager can set quote tax, shipping, or discounts.");
    }
    const lineSubtotalZar = products.reduce(
      (sum, entry) => sum + entry.unitPriceZar * entry.item.quantity,
      0,
    );
    const taxRatePercent = normalizeTaxRate(args.taxRatePercent);
    const pricingInputs = canonicalPricingInputs(args.adjustments, args.shippingZar);
    const adjustments = pricingInputs.adjustments;
    const shippingZar = pricingInputs.shippingZar;
    let pricing;
    try {
      pricing = calculateQuoteTotals(lineSubtotalZar, adjustments, taxRatePercent, shippingZar);
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Quote totals are invalid.");
    }
    const now = new Date().toISOString();
    const autoApproved = isQuoteReviewer(viewer.profileKey);
    const owner = await resolveAllocation(ctx, viewer, args.allocation);
    const quoteId = await ctx.db.insert("crm_quotes", {
      quoteNumber: await allocateDocumentNumber(ctx, "quote"),
      organizationName,
      sourceAccountId: args.sourceAccountId,
      sourceDealId: args.sourceDealId ?? undefined,
      convertedInvoiceId: undefined,
      status: autoApproved ? normalizeStatus(args.status) : "Draft",
      reviewStatus: autoApproved ? "approved" : "draft",
      revision: 1,
      approvedRevision: autoApproved ? 1 : undefined,
      reviewedAt: autoApproved ? now : undefined,
      reviewedByUserId: autoApproved ? viewer._id : undefined,
      taxRatePercent,
      shippingZar,
      adjustments: pricing.adjustments,
      quoteDate: now.slice(0, 10),
      ownerName: owner.ownerName,
      salesChannel: owner.salesChannel,
      totalZar: pricing.subtotalZar,
      lineCount: args.items.length,
      createdAt: now,
      updatedAt: now,
      createdByUserId: owner.createdByUserId,
      updatedByUserId: viewer._id,
    });

    for (const entry of products) {
      await ctx.db.insert("crm_quote_items", {
        quoteId,
        productId: entry.item.productId,
        productName: entry.product.name,
        unitPriceZar: entry.unitPriceZar,
        quantity: entry.item.quantity,
        lineTotalZar: entry.unitPriceZar * entry.item.quantity,
        createdAt: now,
      });
    }
    await reclassifyQuoteOpportunities(
      ctx,
      [args.sourceDealId],
      viewer,
      autoApproved ? "quote-created-approved" : "quote-created",
    );

    return { id: quoteId };
  },
});

export const updateQuote = mutation({
  args: {
    quoteId: v.id("crm_quotes"),
    organizationName: v.string(),
    sourceAccountId: v.optional(v.id("crm_accounts")),
    sourceDealId: v.optional(v.union(v.id("crm_deals"), v.null())),
    status: v.optional(v.string()),
    taxRatePercent: v.optional(v.number()),
    shippingZar: v.optional(v.number()),
    adjustments: v.optional(v.array(adjustmentValidator)),
    allocation: v.optional(allocationValidator),
    items: v.array(
      v.object({
        productId: v.id("crm_products"),
        quantity: v.number(),
        // Only used for negotiated-price products ("Customised App"); ignored for others.
        unitPriceZar: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    await validateSourceDeal(ctx, args.sourceDealId);
    const existing = await ctx.db.get(args.quoteId);
    if (!existing) {
      throw new ConvexError("Quote not found.");
    }
    if (!canAccessQuote(viewer, existing)) {
      throw new ConvexError("Quote not found or access denied.");
    }
    requireActiveQuote(existing);
    if (existing.convertedInvoiceId) {
      throw new ConvexError("Converted quotes cannot be edited.");
    }
    requireNoPendingConversion(existing);
    const reviewer = isQuoteReviewer(viewer.profileKey);
    if (!reviewer && effectiveReviewStatus(existing) === "pending_review") {
      throw new ConvexError("This quote is locked while it is awaiting review.");
    }
    if (
      !reviewer &&
      (args.taxRatePercent !== undefined || args.shippingZar !== undefined || args.adjustments)
    ) {
      throw new ConvexError("Only a Sales Manager can change quote tax, shipping, or discounts.");
    }
    if (args.items.length === 0) {
      throw new ConvexError("Add at least one line item.");
    }

    const existingItems = await getQuoteItems(ctx, args.quoteId);
    // Products are hard-deleted from the catalogue, but quote lines keep a name/price snapshot.
    // Lines whose product was deleted keep that snapshot so the rest of the quote stays editable.
    const existingSnapshots = new Map<string, { name: string; priceZar: number }>();
    for (const item of existingItems) {
      if (!existingSnapshots.has(String(item.productId))) {
        existingSnapshots.set(String(item.productId), {
          name: item.productName,
          priceZar: item.unitPriceZar,
        });
      }
    }

    const products = [];
    for (const item of args.items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new ConvexError("Each line quantity must be greater than 0.");
      }
      const product =
        (await ctx.db.get(item.productId)) ?? existingSnapshots.get(String(item.productId));
      if (!product) {
        throw new ConvexError("One or more products could not be found.");
      }
      products.push({
        item,
        product,
        unitPriceZar: quoteLineUnitPrice(
          product,
          item.unitPriceZar,
          existingSnapshots.get(String(item.productId))?.priceZar,
        ),
      });
    }

    for (const item of existingItems) {
      await ctx.db.delete(item._id);
    }

    const lineSubtotalZar = products.reduce(
      (sum, entry) => sum + entry.unitPriceZar * entry.item.quantity,
      0,
    );
    const taxRatePercent = normalizeTaxRate(
      reviewer ? (args.taxRatePercent ?? existing.taxRatePercent) : existing.taxRatePercent,
    );
    const pricingInputs = canonicalPricingInputs(
      reviewer ? (args.adjustments ?? existing.adjustments) : existing.adjustments,
      reviewer ? (args.shippingZar ?? existing.shippingZar) : existing.shippingZar,
    );
    const adjustments = pricingInputs.adjustments;
    const shippingZar = pricingInputs.shippingZar;
    let pricing;
    try {
      pricing = calculateQuoteTotals(lineSubtotalZar, adjustments, taxRatePercent, shippingZar);
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Quote totals are invalid.");
    }
    const now = new Date().toISOString();
    const previousReviewStatus = effectiveReviewStatus(existing);
    const revision = (existing.revision ?? 1) + 1;
    const owner =
      reviewer && args.allocation
        ? await resolveAllocation(ctx, viewer, args.allocation)
        : {
            ownerName: existing.ownerName,
            createdByUserId: existing.createdByUserId,
            salesChannel: existing.salesChannel,
          };
    const reallocated =
      owner.createdByUserId !== existing.createdByUserId ||
      owner.ownerName !== existing.ownerName ||
      owner.salesChannel !== existing.salesChannel;
    const quoteOwner = await ctx.db.get(owner.createdByUserId);
    const isReviewerOwnedQuote = Boolean(quoteOwner && isQuoteReviewer(quoteOwner.profileKey));
    const autoApprovedEdit = reviewer && isReviewerOwnedQuote;
    const reviewStatus = reviewStatusAfterQuoteEdit({
      previousReviewStatus,
      editorIsReviewer: reviewer,
      quoteOwnedByReviewer: isReviewerOwnedQuote,
    });
    const submittedForReview =
      previousReviewStatus === "approved" && reviewStatus === "pending_review";
    await ctx.db.patch(args.quoteId, {
      organizationName: normalizeRequiredText(args.organizationName, "Organization"),
      sourceAccountId: args.sourceAccountId,
      sourceDealId:
        args.sourceDealId === null ? undefined : (args.sourceDealId ?? existing.sourceDealId),
      status: submittedForReview ? "Draft" : reviewer ? normalizeStatus(args.status) : "Draft",
      reviewStatus,
      reviewSubmittedAt: submittedForReview
        ? now
        : reviewStatus === "pending_review"
          ? (existing.reviewSubmittedAt ?? now)
          : existing.reviewSubmittedAt,
      reviewSubmittedByUserId: submittedForReview ? viewer._id : existing.reviewSubmittedByUserId,
      revision,
      approvedRevision: autoApprovedEdit ? revision : undefined,
      reviewedAt: autoApprovedEdit ? now : submittedForReview ? undefined : existing.reviewedAt,
      reviewedByUserId: autoApprovedEdit
        ? viewer._id
        : submittedForReview
          ? undefined
          : existing.reviewedByUserId,
      reviewNote: submittedForReview
        ? undefined
        : reviewStatus === "pending_review"
          ? existing.reviewNote
          : undefined,
      reviewOutcomeSeenAt: undefined,
      taxRatePercent,
      shippingZar,
      adjustments: pricing.adjustments,
      totalZar: pricing.subtotalZar,
      lineCount: args.items.length,
      ownerName: owner.ownerName,
      salesChannel: owner.salesChannel,
      createdByUserId: owner.createdByUserId,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    if (reallocated) {
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "quote.reallocated",
        aggregateType: "quote",
        aggregateId: String(args.quoteId),
        detail: `${viewer.fullName} allocated quote ${quoteNumber(existing)} to ${owner.ownerName} (was ${existing.ownerName}).`,
        data: {
          fromOwnerName: existing.ownerName,
          fromUserId: String(existing.createdByUserId),
          toOwnerName: owner.ownerName,
          toUserId: String(owner.createdByUserId),
          salesChannel: owner.salesChannel ?? null,
        },
      });
    }

    for (const entry of products) {
      await ctx.db.insert("crm_quote_items", {
        quoteId: args.quoteId,
        productId: entry.item.productId,
        productName: entry.product.name,
        unitPriceZar: entry.unitPriceZar,
        quantity: entry.item.quantity,
        lineTotalZar: entry.unitPriceZar * entry.item.quantity,
        createdAt: now,
      });
    }

    if (previousReviewStatus === "approved" && !autoApprovedEdit) {
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "quote.review_invalidated",
        aggregateType: "quote",
        aggregateId: String(args.quoteId),
        detail: `${viewer.fullName} edited approved quote ${quoteNumber(existing)} and invalidated its prior approval.`,
        data: { revision },
      });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: viewer._id,
        actorDisplayName: viewer.fullName,
        eventType: "quote.review_submitted",
        aggregateType: "quote",
        aggregateId: String(args.quoteId),
        detail: `${viewer.fullName} submitted revised quote ${quoteNumber(existing)} for review.`,
        data: { revision, automatic: true },
      });
    }

    await syncQuoteOpportunity(ctx, existing.sourceDealId, viewer._id);
    if (args.sourceDealId && args.sourceDealId !== existing.sourceDealId)
      await syncQuoteOpportunity(ctx, args.sourceDealId, viewer._id);
    await reclassifyQuoteOpportunities(
      ctx,
      [existing.sourceDealId, args.sourceDealId],
      viewer,
      "quote-updated",
    );
    if (submittedForReview) {
      await scheduleApprovalEmail(ctx, {
        event: "review_requested",
        quoteIds: [args.quoteId],
        actorUserId: viewer._id,
        eventKey: `${now}:${args.quoteId}`,
      });
    }
    return { id: args.quoteId, reviewStatus, submittedForReview };
  },
});

const reviewSubmissionErrors: Record<ReviewSubmissionBlocker, string> = {
  not_salesperson: "You can submit only your own quotes for review.",
  not_yours: "You can submit only your own quotes for review.",
  archived: "Restore this archived quote before changing or sending it.",
  converted: "Converted quotes cannot be submitted for review.",
  declined: "Declined quotes cannot be submitted for review.",
  already_pending: "This quote is not ready to be submitted for review.",
  already_approved: "This quote is not ready to be submitted for review.",
  no_items: "Add at least one line item before submitting this quote.",
};

async function quoteReviewBlocker(ctx: MutationCtx, viewer: Doc<"users">, quote: Doc<"crm_quotes">) {
  const blocker = reviewSubmissionBlocker(quote, { id: viewer._id, profileKey: viewer.profileKey }, 1);
  if (blocker) return blocker;
  const items = await getQuoteItems(ctx, quote._id);
  return items.length === 0 ? ("no_items" as const) : null;
}

// Marks an eligible quote as awaiting sales-manager approval. Callers check quoteReviewBlocker
// first and reclassify the linked deals (the deal stays at 40% until the quote is approved).
async function markQuoteSubmittedForReview(ctx: MutationCtx, viewer: Doc<"users">, quote: Doc<"crm_quotes">, now: string) {
  await ctx.db.patch(quote._id, {
    reviewStatus: "pending_review",
    reviewSubmittedAt: now,
    reviewSubmittedByUserId: viewer._id,
    reviewedAt: undefined,
    reviewedByUserId: undefined,
    reviewNote: undefined,
    reviewOutcomeSeenAt: undefined,
    updatedAt: now,
    updatedByUserId: viewer._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "quote.review_submitted",
    aggregateType: "quote",
    aggregateId: String(quote._id),
    detail: `${viewer.fullName} submitted quote ${quoteNumber(quote)} for review.`,
    data: { revision: quote.revision ?? 1 },
  });
}

function emptyBlockerCounts() {
  return Object.fromEntries(
    (Object.keys(reviewSubmissionErrors) as ReviewSubmissionBlocker[]).map((key) => [key, 0]),
  ) as Record<ReviewSubmissionBlocker, number>;
}

export const submitQuoteForReview = mutation({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote) throw new ConvexError("You can submit only your own quotes for review.");
    const blocker = await quoteReviewBlocker(ctx, viewer, quote);
    if (blocker) throw new ConvexError(reviewSubmissionErrors[blocker]);
    const now = new Date().toISOString();
    await markQuoteSubmittedForReview(ctx, viewer, quote, now);
    await reclassifyQuoteOpportunities(ctx, [quote.sourceDealId], viewer, "quote-submitted-for-review");
    await scheduleApprovalEmail(ctx, {
      event: "review_requested",
      quoteIds: [quote._id],
      actorUserId: viewer._id,
      eventKey: `${now}:${quote._id}`,
    });
    return { id: quote._id };
  },
});

// Bulk "Send for approval" from the Quotes list: submits every eligible selected quote and
// reports the rest by reason instead of failing the batch.
export const submitQuotesForReview = mutation({
  args: { quoteIds: v.array(v.id("crm_quotes")) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const quotes = await loadBulkQuotes(ctx, viewer, args.quoteIds);
    const now = new Date().toISOString();
    const skipped = emptyBlockerCounts();
    const submittedIds: Id<"crm_quotes">[] = [];
    const dealIds: Array<Id<"crm_deals"> | undefined> = [];
    for (const quote of quotes) {
      const blocker = await quoteReviewBlocker(ctx, viewer, quote);
      if (blocker) {
        skipped[blocker]++;
        continue;
      }
      await markQuoteSubmittedForReview(ctx, viewer, quote, now);
      submittedIds.push(quote._id);
      dealIds.push(quote.sourceDealId);
    }
    if (dealIds.length) {
      await reclassifyQuoteOpportunities(ctx, dealIds, viewer, "quote-submitted-for-review");
    }
    // One email per manager listing the whole batch.
    await scheduleApprovalEmail(ctx, {
      event: "review_requested",
      quoteIds: submittedIds,
      actorUserId: viewer._id,
      eventKey: `${now}:${submittedIds[0] ?? "none"}:${submittedIds.length}`,
    });
    return { submitted: submittedIds.length, submittedIds, skipped };
  },
});

// Bulk "Send for approval" from Forecast > Campaigns: submits the caller's unapproved quotes
// linked to each selected opportunity. Deals with nothing to submit are reported by reason.
export const submitDealQuotesForReview = mutation({
  args: { dealIds: v.array(v.id("crm_deals")) },
  handler: async (ctx, args) => {
    const viewer = await requireForecastEditor(ctx);
    const uniqueIds = [...new Set(args.dealIds)];
    if (!uniqueIds.length || uniqueIds.length > 100) {
      throw new ConvexError("Select between 1 and 100 opportunities per batch.");
    }
    if (!isSalesperson(viewer.profileKey)) {
      throw new ConvexError("Only salespeople send their quotes for approval. Managers approve quotes in Quotes > Items.");
    }
    const now = new Date().toISOString();
    let submittedQuotes = 0;
    const submittedDealIds: Id<"crm_deals">[] = [];
    const submittedQuoteIds: Id<"crm_quotes">[] = [];
    const skippedDeals = { no_quote: 0, already_pending: 0, already_approved: 0, not_yours: 0, other: 0 };
    for (const dealId of uniqueIds) {
      const quotes = await ctx.db
        .query("crm_quotes")
        .withIndex("by_sourceDealId", (q) => q.eq("sourceDealId", dealId))
        .collect();
      const active = quotes.filter((quote) => quoteApprovalBucket(quote) !== null);
      const unapproved = active.filter((quote) => quoteApprovalBucket(quote) === "unapproved");
      if (!active.length) {
        skippedDeals.no_quote++;
        continue;
      }
      if (!unapproved.length) {
        skippedDeals.already_approved++;
        continue;
      }
      const blockers: ReviewSubmissionBlocker[] = [];
      let submittedHere = 0;
      for (const quote of unapproved) {
        const blocker = await quoteReviewBlocker(ctx, viewer, quote);
        if (blocker) {
          blockers.push(blocker);
          continue;
        }
        await markQuoteSubmittedForReview(ctx, viewer, quote, now);
        submittedQuoteIds.push(quote._id);
        submittedHere++;
      }
      if (submittedHere) {
        submittedQuotes += submittedHere;
        submittedDealIds.push(dealId);
      } else if (blockers.includes("already_pending")) {
        skippedDeals.already_pending++;
      } else if (blockers.includes("not_yours")) {
        skippedDeals.not_yours++;
      } else {
        skippedDeals.other++;
      }
    }
    if (submittedDealIds.length) {
      await reclassifyQuoteOpportunities(ctx, submittedDealIds, viewer, "quote-submitted-for-review");
    }
    await scheduleApprovalEmail(ctx, {
      event: "review_requested",
      quoteIds: submittedQuoteIds,
      actorUserId: viewer._id,
      eventKey: `${now}:${submittedQuoteIds[0] ?? "none"}:${submittedQuoteIds.length}`,
    });
    return { submittedQuotes, dealsWithSubmissions: submittedDealIds.length, skippedDeals };
  },
});

export const approveQuoteReview = mutation({
  args: { quoteId: v.id("crm_quotes"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    if (!isQuoteReviewer(viewer.profileKey)) {
      throw new ConvexError("Sales Manager access is required to approve quotes.");
    }
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || effectiveReviewStatus(quote) !== "pending_review") {
      throw new ConvexError("Only pending quotes can be approved.");
    }
    requireActiveQuote(quote);
    const note = args.note?.trim();
    if (note && note.length > 1_000) {
      throw new ConvexError("Review notes must be 1,000 characters or fewer.");
    }
    const now = new Date().toISOString();
    const revision = quote.revision ?? 1;
    await ctx.db.patch(quote._id, {
      reviewStatus: "approved",
      approvedRevision: revision,
      reviewedAt: now,
      reviewedByUserId: viewer._id,
      reviewNote: note || undefined,
      reviewOutcomeSeenAt: undefined,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await reclassifyQuoteOpportunities(ctx, [quote.sourceDealId], viewer, "quote-approved");
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "quote.review_approved",
      aggregateType: "quote",
      aggregateId: String(quote._id),
      detail: `${viewer.fullName} approved quote ${quoteNumber(quote)}.`,
      data: { revision },
    });
    await scheduleApprovalEmail(ctx, {
      event: "review_approved",
      quoteIds: [quote._id],
      actorUserId: viewer._id,
      recipientUserId: quote.createdByUserId,
      eventKey: `${now}:${quote._id}`,
      note,
    });
    return { id: quote._id };
  },
});

export const returnQuoteForChanges = mutation({
  args: { quoteId: v.id("crm_quotes"), note: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    if (!isQuoteReviewer(viewer.profileKey)) {
      throw new ConvexError("Sales Manager access is required to return quotes.");
    }
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || effectiveReviewStatus(quote) !== "pending_review") {
      throw new ConvexError("Only pending quotes can be returned.");
    }
    requireActiveQuote(quote);
    const note = normalizeRequiredText(args.note, "Return note");
    if (note.length > 1_000) {
      throw new ConvexError("Return notes must be 1,000 characters or fewer.");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(quote._id, {
      reviewStatus: "changes_requested",
      approvedRevision: undefined,
      reviewedAt: now,
      reviewedByUserId: viewer._id,
      reviewNote: note,
      reviewOutcomeSeenAt: undefined,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "quote.review_returned",
      aggregateType: "quote",
      aggregateId: String(quote._id),
      detail: `${viewer.fullName} returned quote ${quoteNumber(quote)} for changes.`,
      data: { revision: quote.revision ?? 1 },
    });
    await reclassifyQuoteOpportunities(ctx, [quote.sourceDealId], viewer, "quote-returned-for-changes");
    await scheduleApprovalEmail(ctx, {
      event: "changes_requested",
      quoteIds: [quote._id],
      actorUserId: viewer._id,
      recipientUserId: quote.createdByUserId,
      eventKey: `${now}:${quote._id}`,
      note,
    });
    return { id: quote._id };
  },
});

export const markReviewOutcomeSeen = mutation({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || quote.createdByUserId !== viewer._id) {
      throw new ConvexError("Quote not found or access denied.");
    }
    await ctx.db.patch(quote._id, { reviewOutcomeSeenAt: new Date().toISOString() });
    return { id: quote._id };
  },
});

async function createDeliveryNoteForInvoice(
  ctx: MutationCtx,
  invoice: Doc<"crm_invoices">,
  viewer: Doc<"users">,
  now: string,
) {
  const linkedDeliveryNote = invoice.deliveryNoteId
    ? await ctx.db.get(invoice.deliveryNoteId)
    : null;
  if (linkedDeliveryNote) {
    return { id: linkedDeliveryNote._id, alreadyGenerated: true, deductedUnits: 0 };
  }

  const existingDeliveryNote = (
    await ctx.db
      .query("crm_delivery_notes")
      .withIndex("by_invoiceId", (queryBuilder) => queryBuilder.eq("invoiceId", invoice._id))
      .take(1)
  )[0];
  if (existingDeliveryNote) {
    await ctx.db.patch(invoice._id, {
      deliveryNoteId: existingDeliveryNote._id,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    return { id: existingDeliveryNote._id, alreadyGenerated: true, deductedUnits: 0 };
  }
  if (!hasPayment(invoice.status)) {
    throw new ConvexError("Record a payment on the invoice before generating its delivery note.");
  }

  const invoiceItems = await getInvoiceItems(ctx, invoice._id);
  if (invoiceItems.length === 0) {
    throw new ConvexError("This invoice has no line items to deliver.");
  }
  const deductions = await deductTrackedStockForDelivery(
    ctx,
    invoiceItems.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
    })),
    viewer._id,
    now,
  );
  const deliveryNoteNumber = await allocateDocumentNumber(ctx, "delivery_note");
  const deliveryNoteId = await ctx.db.insert("crm_delivery_notes", {
    deliveryNoteNumber,
    invoiceId: invoice._id,
    sourceQuoteId: invoice.sourceQuoteId,
    invoiceNumber: invoice.invoiceNumber,
    organizationName: invoice.organizationName,
    organizationId: invoice.organizationId,
    sourceAccountId: invoice.sourceAccountId,
    deliveryDate: now.slice(0, 10),
    ownerName: invoice.ownerName || viewer.fullName,
    salesChannel: invoice.salesChannel,
    lineCount: invoiceItems.length,
    stockDeductedAt: now,
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  });

  for (const item of invoiceItems) {
    await ctx.db.insert("crm_delivery_note_items", {
      deliveryNoteId,
      invoiceItemId: item._id,
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      createdAt: now,
    });
  }
  await ctx.db.patch(invoice._id, {
    deliveryNoteId,
    updatedAt: now,
    updatedByUserId: viewer._id,
  });
  const deductedUnits = deductions.reduce((total, item) => total + item.quantity, 0);
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "delivery_note.generated",
    aggregateType: "delivery_note",
    aggregateId: String(deliveryNoteId),
    detail: `${viewer.fullName} generated delivery note ${deliveryNoteNumber} and deducted tracked inventory.`,
    data: {
      invoiceId: String(invoice._id),
      invoiceNumber: invoice.invoiceNumber,
      deductedUnits,
      deductions: deductions.map((item) => ({
        productId: String(item.productId),
        productName: item.productName,
        quantity: item.quantity,
        remainingQuantity: item.remainingQuantity,
      })),
    },
  });
  return { id: deliveryNoteId, alreadyGenerated: false, deductedUnits };
}

// Invoice conversion workflow: a salesperson's "Convert to invoice" is a request that a sales
// manager approves. Approval creates an unpaid "Approved" invoice and raises the deal to 80%;
// only a manager marks it paid, which creates the delivery note, deducts stock, and closes 100%.
async function loadConvertibleQuote(ctx: MutationCtx, viewer: Doc<"users">, quoteId: Id<"crm_quotes">) {
  const quote = await ctx.db.get(quoteId);
  if (!quote || !canAccessQuote(viewer, quote)) {
    throw new ConvexError("Quote not found or access denied.");
  }
  requireActiveQuote(quote);
  if (await quoteHasInvoice(ctx, quote)) {
    throw new ConvexError("This quote already has an invoice. Find it under Invoices.");
  }
  if (!isApprovedRevision(quote)) {
    throw new ConvexError("This quote must be approved before it can be converted.");
  }
  return quote;
}

async function createApprovedInvoiceFromQuote(
  ctx: MutationCtx,
  quote: Doc<"crm_quotes">,
  viewer: Doc<"users">,
  now: string,
) {
  const quoteItems = await getQuoteItems(ctx, quote._id);
  if (quoteItems.length === 0) {
    throw new ConvexError("This quote has no line items to invoice.");
  }
  const invoiceNumber = await allocateDocumentNumber(ctx, "invoice");
  const invoiceId = await ctx.db.insert("crm_invoices", {
    invoiceNumber,
    organizationName: quote.organizationName,
    organizationId: quote.organizationId,
    sourceAccountId: quote.sourceAccountId,
    sourceQuoteId: quote._id,
    taxRatePercent: quote.taxRatePercent ?? 15,
    shippingZar: quote.shippingZar,
    adjustments: quote.adjustments ?? [],
    deliveryNoteId: undefined,
    status: "Approved",
    invoiceDate: now.slice(0, 10),
    ownerName: quote.ownerName || viewer.fullName,
    salesChannel: quote.salesChannel,
    totalZar: quote.totalZar,
    lineCount: quote.lineCount,
    createdAt: now,
    updatedAt: now,
    createdByUserId: quote.conversionRequestedByUserId ?? viewer._id,
    updatedByUserId: viewer._id,
  });
  for (const item of quoteItems) {
    await ctx.db.insert("crm_invoice_items", {
      invoiceId,
      productId: item.productId,
      productName: item.productName,
      unitPriceZar: item.unitPriceZar,
      quantity: item.quantity,
      lineTotalZar: item.lineTotalZar,
      createdAt: now,
    });
  }
  const requested = quote.conversionStatus === "pending";
  await ctx.db.patch(quote._id, {
    convertedInvoiceId: invoiceId,
    conversionStatus: undefined,
    conversionReviewedAt: requested ? now : quote.conversionReviewedAt,
    conversionReviewedByUserId: requested ? viewer._id : quote.conversionReviewedByUserId,
    conversionNote: undefined,
    conversionOutcomeSeenAt: undefined,
    updatedAt: now,
    updatedByUserId: viewer._id,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "quote.converted_to_invoice",
    aggregateType: "quote",
    aggregateId: String(quote._id),
    detail: `${viewer.fullName} approved quote ${quoteNumber(quote)} as invoice ${invoiceNumber}.`,
    data: { invoiceId: String(invoiceId), invoiceNumber, requested },
  });
  // Raise-only: an approved conversion means the customer accepted, so the deal is 80%.
  await upgradeLinkedDealOpportunity(ctx, quote.sourceDealId, viewer, 80, "invoice-conversion-approved");
  if (requested && quote.conversionRequestedByUserId) {
    await scheduleApprovalEmail(ctx, {
      event: "conversion_approved",
      quoteIds: [quote._id],
      actorUserId: viewer._id,
      recipientUserId: quote.conversionRequestedByUserId,
      eventKey: `${now}:${quote._id}`,
    });
  }
  return { invoiceId, invoiceNumber };
}

async function payInvoice(ctx: MutationCtx, invoice: Doc<"crm_invoices">, viewer: Doc<"users">) {
  if (invoice.status === "Cancelled") {
    throw new ConvexError(`Invoice ${invoice.invoiceNumber} is cancelled and cannot be marked as paid.`);
  }
  const now = new Date().toISOString();
  const alreadyPaid = invoice.status === "Paid";
  // "Mark paid" records the remaining balance as one payment dated today.
  if (!alreadyPaid) {
    const state = invoicePaymentState(invoice, await getInvoicePayments(ctx, invoice._id));
    if (state.balanceZar > 0) {
      await ctx.db.insert("crm_invoice_payments", {
        invoiceId: invoice._id,
        amountZar: state.balanceZar,
        paymentDate: workspaceToday(),
        note: "Marked paid (remaining balance)",
        recordedByUserId: viewer._id,
        createdAt: now,
      });
    }
    await ctx.db.patch(invoice._id, { amountPaidZar: state.grandTotalZar });
  }
  // Payment only records the payment; a Sales Manager generates the delivery note (and deducts
  // stock) from the paid invoice afterwards (generateDeliveryNote).
  if (!alreadyPaid) {
    await ctx.db.patch(invoice._id, {
      status: "Paid",
      paidAt: now,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.paid",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} marked invoice ${invoice.invoiceNumber} as paid.`,
    });
  }
  if (!alreadyPaid && invoice.sourceQuoteId) {
    const quote = await ctx.db.get(invoice.sourceQuoteId);
    if (quote) await upgradeQuoteOpportunity(ctx, quote, viewer, 100, "invoice-marked-paid");
  }
  return { alreadyPaid };
}

function requireQuoteReviewerUser(viewer: Doc<"users">, action: string) {
  if (!isQuoteReviewer(viewer.profileKey)) {
    throw new ConvexError(`Only a Sales Manager or Admin can ${action}.`);
  }
}

function requireSalesManagerUser(viewer: Doc<"users">, action: string) {
  if (!isSalesManager(viewer.profileKey)) {
    throw new ConvexError(`Only a Sales Manager can ${action}.`);
  }
}

export const convertQuoteToInvoice = mutation({
  args: {
    quoteId: v.id("crm_quotes"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const quote = await loadConvertibleQuote(ctx, viewer, args.quoteId);
    const now = new Date().toISOString();
    if (isQuoteReviewer(viewer.profileKey)) {
      const result = await createApprovedInvoiceFromQuote(ctx, quote, viewer, now);
      return { status: "approved" as const, invoiceId: result.invoiceId };
    }
    if (quote.conversionStatus === "pending") return { status: "requested" as const, invoiceId: null };
    if ((await getQuoteItems(ctx, quote._id)).length === 0) {
      throw new ConvexError("This quote has no line items to invoice.");
    }
    await ctx.db.patch(quote._id, {
      conversionStatus: "pending",
      conversionRequestedAt: now,
      conversionRequestedByUserId: viewer._id,
      conversionNote: undefined,
      conversionOutcomeSeenAt: undefined,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "quote.conversion_requested",
      aggregateType: "quote",
      aggregateId: String(quote._id),
      detail: `${viewer.fullName} asked for quote ${quoteNumber(quote)} to be converted to an invoice.`,
    });
    await scheduleApprovalEmail(ctx, {
      event: "conversion_requested",
      quoteIds: [quote._id],
      actorUserId: viewer._id,
      eventKey: `${now}:${quote._id}`,
    });
    return { status: "requested" as const, invoiceId: null };
  },
});

export const approveQuoteConversions = mutation({
  args: { quoteIds: v.array(v.id("crm_quotes")) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireQuoteReviewerUser(viewer, "approve invoice conversions");
    const quoteIds = [...new Set(args.quoteIds)];
    if (!quoteIds.length || quoteIds.length > 100) {
      throw new ConvexError("Select between 1 and 100 quotes per batch.");
    }
    const now = new Date().toISOString();
    const invoiceIds: Id<"crm_invoices">[] = [];
    let skipped = 0;
    for (const quoteId of quoteIds) {
      const quote = await ctx.db.get(quoteId);
      if (
        !quote ||
        quote.archivedAt ||
        quote.conversionStatus !== "pending" ||
        !isApprovedRevision(quote) ||
        (await quoteHasInvoice(ctx, quote))
      ) {
        skipped++;
        continue;
      }
      invoiceIds.push((await createApprovedInvoiceFromQuote(ctx, quote, viewer, now)).invoiceId);
    }
    return { approved: invoiceIds.length, skipped, invoiceIds };
  },
});

export const returnQuoteConversion = mutation({
  args: { quoteId: v.id("crm_quotes"), note: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireQuoteReviewerUser(viewer, "return invoice conversions");
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || quote.conversionStatus !== "pending") {
      throw new ConvexError("Only quotes waiting for invoice approval can be returned.");
    }
    const note = normalizeRequiredText(args.note, "Return note");
    if (note.length > 1_000) {
      throw new ConvexError("Return notes must be 1,000 characters or fewer.");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(quote._id, {
      conversionStatus: "returned",
      conversionReviewedAt: now,
      conversionReviewedByUserId: viewer._id,
      conversionNote: note,
      conversionOutcomeSeenAt: undefined,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "quote.conversion_returned",
      aggregateType: "quote",
      aggregateId: String(quote._id),
      detail: `${viewer.fullName} returned the invoice conversion of quote ${quoteNumber(quote)}.`,
    });
    if (quote.conversionRequestedByUserId) {
      await scheduleApprovalEmail(ctx, {
        event: "conversion_returned",
        quoteIds: [quote._id],
        actorUserId: viewer._id,
        recipientUserId: quote.conversionRequestedByUserId,
        eventKey: `${now}:${quote._id}`,
        note,
      });
    }
    return { id: quote._id };
  },
});

export const markConversionOutcomeSeen = mutation({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const quote = await ctx.db.get(args.quoteId);
    if (!quote || quote.conversionRequestedByUserId !== viewer._id) {
      throw new ConvexError("Quote not found or access denied.");
    }
    await ctx.db.patch(quote._id, { conversionOutcomeSeenAt: new Date().toISOString() });
    return { id: quote._id };
  },
});

export const getConversionQueue = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireQuoteViewer(ctx);
    if (!isQuoteReviewer(viewer.profileKey)) {
      throw new ConvexError("Sales Manager access is required to approve invoice conversions.");
    }
    const quotes = (await ctx.db.query("crm_quotes").collect())
      .filter((quote) => !quote.archivedAt && quote.conversionStatus === "pending")
      .sort((left, right) =>
        (right.conversionRequestedAt ?? "").localeCompare(left.conversionRequestedAt ?? ""),
      );
    return await Promise.all(
      quotes.map(async (quote) => {
        const requester = quote.conversionRequestedByUserId
          ? await ctx.db.get(quote.conversionRequestedByUserId)
          : null;
        const items = await getQuoteItems(ctx, quote._id);
        return {
          ...mapQuote(quote),
          requestedAt: quote.conversionRequestedAt ?? quote.updatedAt,
          requestedBy: requester?.fullName ?? quote.ownerName,
          items: items.map((item) => ({
            id: item._id,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            lineTotalZar: item.lineTotalZar,
          })),
        };
      }),
    );
  },
});

export const markInvoicePaid = mutation({
  args: {
    invoiceId: v.id("crm_invoices"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireQuoteReviewerUser(viewer, "mark invoices as paid");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new ConvexError("Invoice not found.");
    }
    const result = await payInvoice(ctx, invoice, viewer);
    return { id: invoice._id, alreadyPaid: result.alreadyPaid };
  },
});

export const markInvoicesPaid = mutation({
  args: { invoiceIds: v.array(v.id("crm_invoices")) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireQuoteReviewerUser(viewer, "mark invoices as paid");
    const invoiceIds = [...new Set(args.invoiceIds)];
    if (!invoiceIds.length || invoiceIds.length > 100) {
      throw new ConvexError("Select between 1 and 100 invoices per batch.");
    }
    let paid = 0;
    let skipped = 0;
    for (const invoiceId of invoiceIds) {
      const invoice = await ctx.db.get(invoiceId);
      if (!invoice || invoice.status === "Paid" || invoice.status === "Cancelled") {
        skipped++;
        continue;
      }
      await payInvoice(ctx, invoice, viewer); // pays the remaining balance
      paid++;
    }
    return { paid, skipped };
  },
});

/** Payments on one invoice, for the Record payment dialog. */
export const getInvoicePaymentSummary = query({
  args: { invoiceId: v.id("crm_invoices") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || !(await canAccessInvoice(ctx, viewer, invoice))) {
      throw new ConvexError("Invoice not found or access denied.");
    }
    const payments = await getInvoicePayments(ctx, invoice._id);
    const state = invoicePaymentState(invoice, payments);
    return {
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      ...state,
      payments: payments.map((payment) => ({
        id: payment._id,
        amountZar: payment.amountZar,
        paymentDate: payment.paymentDate,
        note: payment.note ?? null,
      })),
    };
  },
});

/**
 * Records a (partial) payment. The invoice stays a proforma invoice ("Partially Paid", deal 80%)
 * until payments reach the total; then it is Paid, an Invoice, and the deal closes at 100%.
 */
export const recordInvoicePayment = mutation({
  args: {
    invoiceId: v.id("crm_invoices"),
    amountZar: v.number(),
    paymentDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireQuoteReviewerUser(viewer, "record invoice payments");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) throw new ConvexError("Invoice not found.");
    if (invoice.status === "Cancelled") throw new ConvexError(`Invoice ${invoice.invoiceNumber} is cancelled.`);
    if (invoice.status === "Paid") throw new ConvexError(`Invoice ${invoice.invoiceNumber} is already paid in full.`);
    const amountZar = roundCents(args.amountZar);
    if (!Number.isFinite(amountZar) || amountZar <= 0) throw new ConvexError("Enter a payment amount greater than R 0.");
    if (!isDateKey(args.paymentDate)) throw new ConvexError("Enter the payment date as a valid date.");
    if (args.paymentDate > workspaceToday()) throw new ConvexError("The payment date can't be in the future.");
    const note = args.note?.trim().slice(0, 300) || undefined;
    const before = invoicePaymentState(invoice, await getInvoicePayments(ctx, invoice._id));
    if (amountZar > before.balanceZar) {
      throw new ConvexError(`The payment is more than the balance of R ${before.balanceZar.toFixed(2)}.`);
    }
    const now = new Date().toISOString();
    await ctx.db.insert("crm_invoice_payments", {
      invoiceId: invoice._id,
      amountZar,
      paymentDate: args.paymentDate,
      note,
      recordedByUserId: viewer._id,
      createdAt: now,
    });
    const paidZar = roundCents(before.paidZar + amountZar);
    const balanceZar = Math.max(0, roundCents(before.grandTotalZar - paidZar));
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.payment_recorded",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} recorded a payment of R ${amountZar.toFixed(2)} on invoice ${invoice.invoiceNumber}.`,
      data: { amountZar, paymentDate: args.paymentDate, paidZar, balanceZar },
    });
    if (balanceZar <= 0) {
      await ctx.db.patch(invoice._id, { amountPaidZar: before.grandTotalZar });
      await payInvoice(ctx, { ...invoice, amountPaidZar: before.grandTotalZar }, viewer);
      return { status: "Paid" as const, paidZar: before.grandTotalZar, balanceZar: 0 };
    }
    await ctx.db.patch(invoice._id, {
      status: "Partially Paid",
      amountPaidZar: paidZar,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    return { status: "Partially Paid" as const, paidZar, balanceZar };
  },
});

export const generateDeliveryNote = mutation({
  args: {
    invoiceId: v.id("crm_invoices"),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireSalesManagerUser(viewer, "generate delivery notes");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new ConvexError("Invoice not found.");
    }
    return createDeliveryNoteForInvoice(ctx, invoice, viewer, new Date().toISOString());
  },
});

// Sales Manager invoice tools: shipping details on paid invoices, partial delivery notes, and
// reverting or deleting invoices (test clean-up). Stock removed from a delivery note goes back.

const MAX_SHIPPING_FIELD_LENGTH = 120;

async function loadManagedInvoice(ctx: MutationCtx, action: string, invoiceId: Id<"crm_invoices">) {
  const viewer = await requireQuoteEditor(ctx);
  requireSalesManagerUser(viewer, action);
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice) throw new ConvexError("Invoice not found.");
  return { viewer, invoice };
}

/** Deletes the invoice's delivery note (and items) and returns its delivered stock. */
async function removeDeliveryNoteForInvoice(
  ctx: MutationCtx,
  invoice: Doc<"crm_invoices">,
  viewer: Doc<"users">,
  now: string,
) {
  const notes = await ctx.db
    .query("crm_delivery_notes")
    .withIndex("by_invoiceId", (index) => index.eq("invoiceId", invoice._id))
    .collect();
  let restoredUnits = 0;
  for (const note of notes) {
    const items = await getDeliveryNoteItems(ctx, note._id);
    const restored = await restoreTrackedStockForDelivery(ctx, items, viewer._id, now);
    restoredUnits += restored.reduce((total, line) => total + line.quantity, 0);
    for (const item of items) await ctx.db.delete(item._id);
    await ctx.db.delete(note._id);
  }
  return restoredUnits;
}

async function setQuoteDealProbability(
  ctx: MutationCtx,
  quote: Doc<"crm_quotes"> | null,
  viewer: Doc<"users">,
  probability: 80 | 50,
  reason: string,
  onlyWhenAbove: number,
) {
  if (!quote?.sourceDealId) return;
  const deal = await ctx.db.get(quote.sourceDealId);
  if (!deal || deal.probability <= onlyWhenAbove || deal.probability === probability) return;
  await writeDealProbability(ctx, deal, viewer, probability, {
    reason,
    source: "quotes",
    automatic: false,
  });
}

export const updateInvoiceShipping = mutation({
  args: {
    invoiceId: v.id("crm_invoices"),
    shipVia: v.string(),
    trackingNumber: v.string(),
    shipDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { viewer, invoice } = await loadManagedInvoice(ctx, "edit shipping details", args.invoiceId);
    if (!hasPayment(invoice.status)) {
      throw new ConvexError("Shipping details can be added once a payment is recorded on the invoice.");
    }
    const shipVia = args.shipVia.trim();
    const trackingNumber = args.trackingNumber.trim();
    const shipDate = args.shipDate?.trim() ?? invoice.shipDate ?? "";
    if (shipDate && !isDateKey(shipDate)) throw new ConvexError("Enter the ship date as a valid date.");
    if (shipVia.length > MAX_SHIPPING_FIELD_LENGTH || trackingNumber.length > MAX_SHIPPING_FIELD_LENGTH) {
      throw new ConvexError(`Ship via and tracking number must be ${MAX_SHIPPING_FIELD_LENGTH} characters or fewer.`);
    }
    const now = new Date().toISOString();
    await ctx.db.patch(invoice._id, {
      shipDate: shipDate || undefined,
      shipVia: shipVia || undefined,
      trackingNumber: trackingNumber || undefined,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.shipping_updated",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} updated shipping details on invoice ${invoice.invoiceNumber}.`,
      data: { shipDate, shipVia, trackingNumber },
    });
    return { id: invoice._id };
  },
});

/** The invoice lines for editing a delivery note: which are on the note (delivered) and which not. */
export const getDeliveryNoteEditor = query({
  args: { deliveryNoteId: v.id("crm_delivery_notes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    const note = await ctx.db.get(args.deliveryNoteId);
    if (!note) throw new ConvexError("Delivery note not found.");
    const [invoiceItems, noteItems] = await Promise.all([
      getInvoiceItems(ctx, note.invoiceId),
      getDeliveryNoteItems(ctx, note._id),
    ]);
    const delivered = new Map(noteItems.map((item) => [String(item.invoiceItemId), item.quantity]));
    return {
      deliveryNoteNumber: note.deliveryNoteNumber,
      invoiceNumber: note.invoiceNumber,
      canEdit: isSalesManager(viewer.profileKey),
      lines: invoiceItems.map((item) => ({
        invoiceItemId: item._id,
        productName: item.productName,
        quantity: item.quantity,
        onNote: delivered.has(String(item._id)),
        deliveredQuantity: delivered.get(String(item._id)) ?? null,
      })),
    };
  },
});

export const updateDeliveryNoteItems = mutation({
  args: {
    deliveryNoteId: v.id("crm_delivery_notes"),
    // The lines being delivered and how many of each (1 up to the invoiced quantity).
    items: v.array(v.object({ invoiceItemId: v.id("crm_invoice_items"), quantity: v.number() })),
  },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    requireSalesManagerUser(viewer, "edit delivery notes");
    const note = await ctx.db.get(args.deliveryNoteId);
    if (!note) throw new ConvexError("Delivery note not found.");
    const wanted = new Map(args.items.map((item) => [String(item.invoiceItemId), item.quantity]));
    if (!wanted.size) throw new ConvexError("Keep at least one item on the delivery note.");
    const [invoiceItems, noteItems] = await Promise.all([
      getInvoiceItems(ctx, note.invoiceId),
      getDeliveryNoteItems(ctx, note._id),
    ]);
    const invoiceItemById = new Map(invoiceItems.map((item) => [String(item._id), item]));
    for (const [id, quantity] of wanted) {
      const line = invoiceItemById.get(id);
      if (!line) throw new ConvexError("One of the selected items is not on this invoice.");
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > line.quantity) {
        throw new ConvexError(`${line.productName}: deliver a whole number from 1 to ${line.quantity}.`);
      }
    }
    const now = new Date().toISOString();
    const noteByInvoiceItem = new Map(noteItems.map((item) => [String(item.invoiceItemId), item]));
    const removed = noteItems.filter((item) => !wanted.has(String(item.invoiceItemId)));
    const added = invoiceItems.filter((item) => wanted.has(String(item._id)) && !noteByInvoiceItem.has(String(item._id)));
    const changed = noteItems.filter(
      (item) => wanted.has(String(item.invoiceItemId)) && wanted.get(String(item.invoiceItemId)) !== item.quantity,
    );
    // Stock follows the delivered quantities: more delivered is deducted (checked first, all or
    // nothing), less delivered is returned. Invoice amounts never change.
    const toDeduct = [
      ...added.map((item) => ({ productId: item.productId, productName: item.productName, quantity: wanted.get(String(item._id))! })),
      ...changed
        .filter((item) => wanted.get(String(item.invoiceItemId))! > item.quantity)
        .map((item) => ({ productId: item.productId, productName: item.productName, quantity: wanted.get(String(item.invoiceItemId))! - item.quantity })),
    ];
    const toRestore = [
      ...removed.map((item) => ({ productId: item.productId, productName: item.productName, quantity: item.quantity })),
      ...changed
        .filter((item) => wanted.get(String(item.invoiceItemId))! < item.quantity)
        .map((item) => ({ productId: item.productId, productName: item.productName, quantity: item.quantity - wanted.get(String(item.invoiceItemId))! })),
    ];
    const deducted = toDeduct.length ? await deductTrackedStockForDelivery(ctx, toDeduct, viewer._id, now) : [];
    const restored = await restoreTrackedStockForDelivery(ctx, toRestore, viewer._id, now);
    for (const item of removed) await ctx.db.delete(item._id);
    for (const item of changed) await ctx.db.patch(item._id, { quantity: wanted.get(String(item.invoiceItemId))! });
    for (const item of added) {
      await ctx.db.insert("crm_delivery_note_items", {
        deliveryNoteId: note._id,
        invoiceItemId: item._id,
        productId: item.productId,
        productName: item.productName,
        quantity: wanted.get(String(item._id))!,
        createdAt: now,
      });
    }
    const lineCount = noteItems.length - removed.length + added.length;
    await ctx.db.patch(note._id, { lineCount, updatedAt: now, updatedByUserId: viewer._id });
    const restoredUnits = restored.reduce((total, line) => total + line.quantity, 0);
    const deductedUnits = deducted.reduce((total, line) => total + line.quantity, 0);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "delivery_note.updated",
      aggregateType: "delivery_note",
      aggregateId: String(note._id),
      detail: `${viewer.fullName} edited delivery note ${note.deliveryNoteNumber} (${lineCount} item${lineCount === 1 ? "" : "s"} delivered).`,
      data: { removed: removed.length, added: added.length, changed: changed.length, restoredUnits, deductedUnits },
    });
    return { lineCount, removed: removed.length, added: added.length, changed: changed.length, restoredUnits, deductedUnits };
  },
});

export const revertInvoice = mutation({
  args: { invoiceId: v.id("crm_invoices") },
  handler: async (ctx, args) => {
    const { viewer, invoice } = await loadManagedInvoice(ctx, "revert invoices", args.invoiceId);
    if (!hasPayment(invoice.status)) {
      throw new ConvexError(`Invoice ${invoice.invoiceNumber} has no payments to revert.`);
    }
    const restoredUnits = await revertPaidInvoice(ctx, invoice, viewer, new Date().toISOString());
    return { id: invoice._id, restoredUnits };
  },
});

/** Paid → proforma (Approved): delivery note removed with stock returned, shipping cleared, deal 80%. */
async function revertPaidInvoice(
  ctx: MutationCtx,
  invoice: Doc<"crm_invoices">,
  viewer: Doc<"users">,
  now: string,
) {
    const restoredUnits = await removeDeliveryNoteForInvoice(ctx, invoice, viewer, now);
    // Payments are removed too, so the proforma starts clean (test clean-up).
    for (const payment of await getInvoicePayments(ctx, invoice._id)) await ctx.db.delete(payment._id);
    await ctx.db.patch(invoice._id, {
      status: "Approved",
      paidAt: undefined,
      amountPaidZar: undefined,
      shipDate: undefined,
      shipVia: undefined,
      trackingNumber: undefined,
      deliveryNoteId: undefined,
      revertedAt: now,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.reverted",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} reverted invoice ${invoice.invoiceNumber} to a proforma invoice.`,
      data: { restoredUnits },
    });
    const quote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
    await setQuoteDealProbability(ctx, quote, viewer, 80, "invoice-reverted", 80);
    return restoredUnits;
}

/**
 * One-off clean-up so every deal at 80% has a proforma invoice (run with
 * `npx convex run quotes:alignProformaDeals '{"dryRun":true}'`, then without dryRun):
 * - a linked unpaid invoice: already right;
 * - a linked PAID invoice: reverted to proforma (stock from its delivery note returned);
 * - an approved quote without an invoice: a proforma invoice is created from it;
 * - otherwise: the deal drops to the stage its records support (50/40/20/10/0).
 * Deals at 100% (Closed won) need a PAID invoice: with one they are kept; with an unpaid invoice or
 * an approved quote (a proforma invoice is created) they move back to 80%; otherwise they drop to
 * their evidence stage.
 */
export const alignProformaDeals = internalMutation({
  args: { dryRun: v.boolean() },
  handler: async (ctx, args) => {
    const actor =
      (await ctx.db
        .query("users")
        .withIndex("by_profileKey", (index) => index.eq("profileKey", "sales_manager"))
        .collect()).find((user) => user.status === "active") ?? null;
    if (!actor) throw new ConvexError("No active Sales Manager to record the clean-up as.");
    const now = new Date().toISOString();
    const deals = (await ctx.db.query("crm_deals").collect()).filter(
      (deal) => (deal.probability === 80 || deal.probability === 100) && !isRecordArchived(deal),
    );
    const report: Array<{ deal: string; action: string; detail: string }> = [];
    for (const deal of deals) {
      const quotes = (
        await ctx.db
          .query("crm_quotes")
          .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", deal._id))
          .collect()
      )
        .filter((quote) => !quote.archivedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const invoices = (
        await Promise.all(
          quotes.map((quote) =>
            ctx.db
              .query("crm_invoices")
              .withIndex("by_sourceQuoteId", (index) => index.eq("sourceQuoteId", quote._id))
              .collect(),
          ),
        )
      ).flat();
      const paidInvoice = invoices.find((invoice) => invoice.status === "Paid");
      const unpaidInvoice = invoices.find((invoice) => invoice.status !== "Paid" && invoice.status !== "Cancelled");
      if (deal.probability === 100) {
        if (paidInvoice) {
          report.push({ deal: deal.account, action: "kept", detail: `closed won, paid ${paidInvoice.invoiceNumber}` });
          continue;
        }
        const approvedQuote = quotes.find((quote) => isApprovedRevision(quote) && !quote.convertedInvoiceId);
        if (unpaidInvoice || approvedQuote) {
          report.push({
            deal: deal.account,
            action: "back to proforma",
            detail: unpaidInvoice
              ? `100% -> 80%, unpaid ${unpaidInvoice.invoiceNumber}`
              : `100% -> 80%, proforma created from ${quoteNumber(approvedQuote!)}`,
          });
          if (!args.dryRun) {
            if (!unpaidInvoice) await createApprovedInvoiceFromQuote(ctx, approvedQuote!, actor, now);
            const current = await ctx.db.get(deal._id);
            if (current) {
              await writeDealProbability(ctx, current, actor, 80, {
                reason: "closed-won-without-paid-invoice",
                source: "migration",
                automatic: true,
                now,
              });
            }
          }
          continue;
        }
        const lower = evidenceProbability(await loadDealEvidence(ctx, deal)) as ForecastProbability;
        report.push({ deal: deal.account, action: "lowered", detail: `100% -> ${lower}% (no quote or invoice)` });
        if (!args.dryRun) {
          await writeDealProbability(ctx, deal, actor, lower, {
            reason: "closed-won-without-paid-invoice",
            source: "migration",
            automatic: true,
            now,
          });
        }
        continue;
      }
      const unpaid = unpaidInvoice;
      if (unpaid) {
        report.push({ deal: deal.account, action: "kept", detail: `proforma ${unpaid.invoiceNumber}` });
        continue;
      }
      const paid = paidInvoice;
      if (paid) {
        report.push({ deal: deal.account, action: "reverted", detail: `${paid.invoiceNumber} back to proforma` });
        if (!args.dryRun) await revertPaidInvoice(ctx, paid, actor, now);
        continue;
      }
      const approved = quotes.find((quote) => isApprovedRevision(quote) && !quote.convertedInvoiceId);
      if (approved) {
        report.push({ deal: deal.account, action: "proforma created", detail: `from ${quoteNumber(approved)}` });
        if (!args.dryRun) await createApprovedInvoiceFromQuote(ctx, approved, actor, now);
        continue;
      }
      const next = evidenceProbability(await loadDealEvidence(ctx, deal)) as ForecastProbability;
      report.push({ deal: deal.account, action: "lowered", detail: `80% -> ${next}% (no approved quote)` });
      if (!args.dryRun) {
        await writeDealProbability(ctx, deal, actor, next, {
          reason: "no-proforma-invoice",
          source: "migration",
          automatic: true,
          now,
        });
      }
    }
    return { dryRun: args.dryRun, actor: actor.fullName, deals: deals.length, report };
  },
});

export const deleteInvoice = mutation({
  args: { invoiceId: v.id("crm_invoices") },
  handler: async (ctx, args) => {
    const { viewer, invoice } = await loadManagedInvoice(ctx, "delete invoices", args.invoiceId);
    const now = new Date().toISOString();
    const { quote, restoredUnits } = await removeInvoiceAndReopenQuote(ctx, invoice, viewer, now);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.deleted",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} deleted invoice ${invoice.invoiceNumber}.`,
      data: {
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        sourceQuoteId: invoice.sourceQuoteId ? String(invoice.sourceQuoteId) : null,
        restoredUnits,
      },
    });
    // Approved quote again → 50%.
    await setQuoteDealProbability(ctx, quote, viewer, 50, "invoice-deleted", 50);
    return { restoredUnits };
  },
});

/** Unpaid proforma → approved quote again (convertible again), deal back to 50%. */
export const revertInvoiceToQuote = mutation({
  args: { invoiceId: v.id("crm_invoices") },
  handler: async (ctx, args) => {
    const { viewer, invoice } = await loadManagedInvoice(ctx, "revert invoices to quotes", args.invoiceId);
    // Approved = unpaid proforma. Money received must be handled first (Revert to proforma removes payments).
    if (invoice.status !== "Approved") {
      throw new ConvexError(
        `Only an unpaid proforma invoice can be reverted to a quote. Invoice ${invoice.invoiceNumber} is ${invoice.status}.`,
      );
    }
    const now = new Date().toISOString();
    const { quote } = await removeInvoiceAndReopenQuote(ctx, invoice, viewer, now);
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: viewer._id,
      actorDisplayName: viewer.fullName,
      eventType: "invoice.reverted_to_quote",
      aggregateType: "invoice",
      aggregateId: String(invoice._id),
      detail: `${viewer.fullName} reverted proforma invoice ${invoice.invoiceNumber} to ${quote ? `quote ${quoteNumber(quote)}` : "a quote"}.`,
      data: {
        invoiceNumber: invoice.invoiceNumber,
        sourceQuoteId: invoice.sourceQuoteId ? String(invoice.sourceQuoteId) : null,
      },
    });
    await setQuoteDealProbability(ctx, quote, viewer, 50, "invoice-reverted-to-quote", 50);
    return { quoteId: quote?._id ?? null };
  },
});

/** Removes the invoice (items, payments, delivery note with stock returned) and re-opens its quote. */
async function removeInvoiceAndReopenQuote(
  ctx: MutationCtx,
  invoice: Doc<"crm_invoices">,
  viewer: Doc<"users">,
  now: string,
) {
  const restoredUnits = await removeDeliveryNoteForInvoice(ctx, invoice, viewer, now);
  for (const item of await getInvoiceItems(ctx, invoice._id)) await ctx.db.delete(item._id);
  for (const payment of await getInvoicePayments(ctx, invoice._id)) await ctx.db.delete(payment._id);
  await ctx.db.delete(invoice._id);
  const quote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
  if (quote && (!quote.convertedInvoiceId || quote.convertedInvoiceId === invoice._id)) {
    // The quote is an approved quote again and can be converted again.
    await ctx.db.patch(quote._id, {
      convertedInvoiceId: undefined,
      conversionStatus: undefined,
      conversionNote: undefined,
      conversionOutcomeSeenAt: undefined,
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
  }
  return { quote, restoredUnits };
}

async function loadBulkQuotes(ctx: MutationCtx, viewer: Doc<"users">, ids: Id<"crm_quotes">[]) {
  const uniqueIds = [...new Set(ids)];
  if (!uniqueIds.length || uniqueIds.length > 100)
    throw new ConvexError("Select between 1 and 100 quotes per batch.");
  const quotes = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
  if (quotes.some((quote) => !quote || !canAccessQuote(viewer, quote))) {
    throw new ConvexError("One or more quotes were removed or are not accessible.");
  }
  return quotes as Doc<"crm_quotes">[];
}

async function quoteHasInvoice(ctx: MutationCtx, quote: Doc<"crm_quotes">) {
  if (quote.convertedInvoiceId) return true;
  return Boolean(
    await ctx.db
      .query("crm_invoices")
      .withIndex("by_sourceQuoteId", (q) => q.eq("sourceQuoteId", quote._id))
      .first(),
  );
}

async function removeQuote(ctx: MutationCtx, viewer: Doc<"users">, quote: Doc<"crm_quotes">) {
  const items = await getQuoteItems(ctx, quote._id);
  for (const item of items) await ctx.db.delete(item._id);
  await ctx.db.delete(quote._id);
  await appendAdminAuditEvent(ctx, {
    actorUserId: viewer._id,
    eventType: "quote.deleted",
    aggregateType: "quote",
    aggregateId: quote._id,
    occurredAt: new Date().toISOString(),
    actorDisplayName: viewer.fullName,
    detail: `Deleted ${quoteNumber(quote)}`,
  });
}

export const setQuotesArchived = mutation({
  args: { quoteIds: v.array(v.id("crm_quotes")), archived: v.boolean() },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditor(ctx);
    const quotes = await loadBulkQuotes(ctx, viewer, args.quoteIds);
    const now = new Date().toISOString();
    let affected = 0;
    for (const quote of quotes) requireNoPendingConversion(quote);
    for (const quote of quotes) {
      if (Boolean(quote.archivedAt) === args.archived) continue;
      await ctx.db.patch(quote._id, {
        archivedAt: args.archived ? now : undefined,
        archivedByUserId: args.archived ? viewer._id : undefined,
      });
      await appendAdminAuditEvent(ctx, {
        actorUserId: viewer._id,
        eventType: args.archived ? "quote.archived" : "quote.restored",
        aggregateType: "quote",
        aggregateId: quote._id,
        occurredAt: now,
        actorDisplayName: viewer.fullName,
        detail: `${args.archived ? "Archived" : "Restored"} ${quoteNumber(quote)}`,
      });
      affected++;
    }
    // Archive/restore is reversible and never reconciles Forecast state (see convex/AGENTS.md).
    return { affected };
  },
});

export const deleteQuotes = mutation({
  args: { quoteIds: v.array(v.id("crm_quotes")) },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteDeleter(ctx);
    const quotes = await loadBulkQuotes(ctx, viewer, args.quoteIds);
    const protectedQuotes: Array<{ id: Id<"crm_quotes">; quoteNumber: string }> = [];
    const removedIds: Id<"crm_quotes">[] = [];
    const dealIds = new Set<Id<"crm_deals">>();
    for (const quote of quotes) requireNoPendingConversion(quote);
    for (const quote of quotes) {
      if (await quoteHasInvoice(ctx, quote)) {
        protectedQuotes.push({ id: quote._id, quoteNumber: quoteNumber(quote) });
        continue;
      }
      await removeQuote(ctx, viewer, quote);
      removedIds.push(quote._id);
      if (quote.sourceDealId) dealIds.add(quote.sourceDealId);
    }
    for (const dealId of dealIds) await syncQuoteOpportunity(ctx, dealId, viewer._id);
    await reclassifyQuoteOpportunities(ctx, dealIds, viewer, "quote-deleted", { allowDowngrade: false });
    return { affected: removedIds.length, removedIds, protectedQuotes };
  },
});

export const deleteQuote = mutation({
  args: { quoteId: v.id("crm_quotes") },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteDeleter(ctx);
    const [quote] = await loadBulkQuotes(ctx, viewer, [args.quoteId]);
    requireNoPendingConversion(quote);
    if (await quoteHasInvoice(ctx, quote))
      throw new ConvexError("This quote has an invoice and cannot be deleted. Archive it instead.");
    await removeQuote(ctx, viewer, quote);
    await syncQuoteOpportunity(ctx, quote.sourceDealId, viewer._id);
    await reclassifyQuoteOpportunities(ctx, [quote.sourceDealId], viewer, "quote-deleted", {
      allowDowngrade: false,
    });
    return { id: args.quoteId };
  },
});

// ---------------------------------------------------------------------------------------------
// Customer statements (Invoices row menu > Statement; Sales Manager/Admin). The maths lives in
// customerStatement.lib.ts and the PDF in customerStatementPdf.ts (shared by download and email).
// ---------------------------------------------------------------------------------------------

const statementArgs = {
  invoiceId: v.id("crm_invoices"),
  fromDate: v.string(),
  toDate: v.string(),
};

/** Every invoice of the chosen invoice's customer: the same organization, or the same name when unlinked. */
async function loadCustomerStatement(
  ctx: QueryCtx,
  args: { invoiceId: Id<"crm_invoices">; fromDate: string; toDate: string },
) {
  if (!isStatementDate(args.fromDate) || !isStatementDate(args.toDate)) {
    throw new ConvexError("Choose a valid statement date range.");
  }
  if (args.fromDate > args.toDate) throw new ConvexError("The start date must be on or before the end date.");
  if (args.toDate > workspaceToday()) throw new ConvexError("The statement cannot end in the future.");

  const invoice = await ctx.db.get(args.invoiceId);
  if (!invoice) throw new ConvexError("Invoice not found.");
  const sourceQuote = invoice.sourceQuoteId ? await ctx.db.get(invoice.sourceQuoteId) : null;
  const organizationId = invoice.organizationId ?? sourceQuote?.organizationId;
  const nameKey = normalizeCustomerName(invoice.organizationName);

  const [byName, byOrganization] = await Promise.all([
    ctx.db
      .query("crm_invoices")
      .withIndex("by_organizationName", (index) => index.eq("organizationName", invoice.organizationName))
      .collect(),
    organizationId
      ? ctx.db
          .query("crm_invoices")
          .withIndex("by_organizationId", (index) => index.eq("organizationId", organizationId))
          .collect()
      : Promise.resolve([] as Doc<"crm_invoices">[]),
  ]);
  const invoices = new Map<string, Doc<"crm_invoices">>();
  for (const candidate of [...byName, ...byOrganization]) {
    // A same-named invoice linked to a different organization belongs to another customer.
    const sameCustomer =
      candidate.organizationId && organizationId
        ? candidate.organizationId === organizationId
        : normalizeCustomerName(candidate.organizationName) === nameKey;
    if (sameCustomer) invoices.set(String(candidate._id), candidate);
  }

  const counted = [...invoices.values()].filter((candidate) => countsOnStatement(candidate.status));
  const paymentsByInvoice = new Map<string, Doc<"crm_invoice_payments">[]>();
  await Promise.all(
    counted.map(async (candidate) => {
      paymentsByInvoice.set(String(candidate._id), await getInvoicePayments(ctx, candidate._id));
    }),
  );
  const statement = buildCustomerStatement({
    invoices: counted.map((candidate) => ({
      id: String(candidate._id),
      invoiceNumber: candidate.invoiceNumber,
      invoiceDate: candidate.invoiceDate,
      status: candidate.status,
      grandTotalZar: roundCents(quotePricing(candidate).grandTotalZar),
      paidAt: candidate.paidAt ?? null,
    })),
    paymentsByInvoice,
    fromDate: args.fromDate,
    toDate: args.toDate,
  });

  // TO block: the newest invoice's Bill To (contact, organization, address).
  const newest =
    [...invoices.values()].sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))[0] ?? invoice;
  const billTo = (await buildInvoiceDocumentPreview(ctx, newest._id)).billTo;
  const document: CustomerStatementDocument = {
    ...statement,
    statementNumber: null,
    statementDate: args.toDate,
    customer: {
      name: invoice.organizationName,
      contactName: billTo.contactName,
      addressLines: billTo.addressLines,
    },
  };
  return { document, organizationName: invoice.organizationName, organizationId };
}

async function issueStatement(
  ctx: MutationCtx,
  viewer: Doc<"users">,
  args: { invoiceId: Id<"crm_invoices">; fromDate: string; toDate: string },
) {
  const { document, organizationName, organizationId } = await loadCustomerStatement(ctx, args);
  const statementNumber = await allocateDocumentNumber(ctx, "statement");
  const issuedAt = new Date().toISOString();
  const statementId = await ctx.db.insert("crm_customer_statements", {
    statementNumber,
    organizationName,
    ...(organizationId ? { organizationId } : {}),
    invoiceId: args.invoiceId,
    fromDate: args.fromDate,
    toDate: args.toDate,
    closingBalanceZar: document.closingBalanceZar,
    issuedByUserId: viewer._id,
    issuedAt,
  });
  await appendAdminAuditEvent(ctx, {
    occurredAt: issuedAt,
    actorUserId: viewer._id,
    actorDisplayName: viewer.fullName,
    eventType: "invoice.statement_issued",
    aggregateType: "invoice",
    aggregateId: String(args.invoiceId),
    detail: `Issued statement ${statementNumber} for ${organizationName} (${args.fromDate} to ${args.toDate}).`,
    data: {
      statementNumber,
      fromDate: args.fromDate,
      toDate: args.toDate,
      closingBalanceZar: document.closingBalanceZar,
    },
  });
  return { statementId, document: { ...document, statementNumber } };
}

/** Live statement for the dialog; nothing is saved and no number is used. */
export const getCustomerStatementPreview = query({
  args: statementArgs,
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    requireQuoteReviewerUser(viewer, "create customer statements");
    return (await loadCustomerStatement(ctx, args)).document;
  },
});

/** Saves the statement with the next ST number (used by the PDF download). */
export const issueCustomerStatement = mutation({
  args: statementArgs,
  handler: async (ctx, args) => {
    const viewer = await requireQuoteViewer(ctx);
    requireQuoteReviewerUser(viewer, "create customer statements");
    return (await issueStatement(ctx, viewer, args)).document;
  },
});

/** Email path: checks the sender first (so a missing sender never uses a number), then issues. */
export const issueCustomerStatementForEmail = internalMutation({
  args: { actorUserId: v.id("users"), ...statementArgs },
  handler: async (ctx, args) => {
    const viewer = await requireQuoteEditorByUserId(ctx, args.actorUserId);
    requireQuoteReviewerUser(viewer, "email customer statements");
    const emailSender = await requireUserEmailSender(ctx, viewer);
    const { statementId, document } = await issueStatement(ctx, viewer, args);
    return { statementId, document, emailSender };
  },
});

export const markCustomerStatementEmailed = internalMutation({
  args: { statementId: v.id("crm_customer_statements"), emailedTo: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.statementId, { emailedTo: args.emailedTo });
  },
});
