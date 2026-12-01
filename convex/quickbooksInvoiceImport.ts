import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { calculateStoredQuotePricing } from "./quoteReview.lib";

// One-off import of invoices that were already issued and paid in QuickBooks.
// Each becomes a Paid crm_invoices row numbered "QB<number>" (left alone by
// quotes.backfillDocumentNumbersInternal) with its items and one payment dated the invoice date.
// No quote, deal, delivery note, stock movement or email is created. Re-running skips invoice
// numbers that already exist.

const itemValidator = v.object({
  // An existing product, or a name for a new Draft "On request" product (never moves stock).
  productId: v.optional(v.id("crm_products")),
  newProductName: v.optional(v.string()),
  description: v.string(),
  quantity: v.number(),
  unitPriceZar: v.number(),
});

const invoiceValidator = v.object({
  quickbooksNumber: v.string(),
  invoiceDate: v.string(), // YYYY-MM-DD
  organizationId: v.optional(v.id("crm_organizations")),
  newOrganization: v.optional(
    v.object({ name: v.string(), contactName: v.optional(v.string()), location: v.string(), city: v.string() }),
  ),
  // A person billed directly (no organization record): stored as organizationName only.
  organizationName: v.optional(v.string()),
  shippingZar: v.number(),
  taxRatePercent: v.optional(v.number()), // default 15; 0 for exports
  discountZar: v.optional(v.number()),
  discountLabel: v.optional(v.string()),
  grandTotalZar: v.number(),
  shipDate: v.optional(v.string()),
  shipVia: v.optional(v.string()),
  trackingNumber: v.optional(v.string()),
  items: v.array(itemValidator),
});

const round2 = (value: number) => Math.round(value * 100) / 100;

export const importPaidInvoices = internalMutation({
  args: { ownerUsername: v.string(), invoices: v.array(invoiceValidator) },
  handler: async (ctx, args) => {
    const owner = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", args.ownerUsername))
      .unique();
    if (!owner) throw new ConvexError(`No user with username ${args.ownerUsername}.`);

    const now = new Date().toISOString();
    const imported: string[] = [];
    const skipped: string[] = [];
    const newProductIds = new Map<string, Id<"crm_products">>();

    for (const source of args.invoices) {
      const invoiceNumber = `QB${source.quickbooksNumber}`;
      const existing = await ctx.db
        .query("crm_invoices")
        .withIndex("by_invoiceNumber", (q) => q.eq("invoiceNumber", invoiceNumber))
        .first();
      if (existing) {
        skipped.push(invoiceNumber);
        continue;
      }

      const lineSubtotalZar = round2(
        source.items.reduce((sum, item) => sum + round2(item.quantity * item.unitPriceZar), 0),
      );
      const taxRatePercent = source.taxRatePercent ?? 15;
      const adjustments = source.discountZar
        ? [
            {
              id: "quickbooks-discount",
              label: source.discountLabel ?? "Discount",
              kind: "discount" as const,
              amountZar: source.discountZar,
            },
          ]
        : undefined;
      const subtotalZar = round2(lineSubtotalZar - (source.discountZar ?? 0));
      // Same calculation the CRM uses to show the invoice total.
      const computedTotal = calculateStoredQuotePricing({
        totalZar: subtotalZar,
        taxRatePercent,
        shippingZar: source.shippingZar,
        adjustments,
      }).grandTotalZar;
      if (Math.abs(computedTotal - source.grandTotalZar) > 0.015) {
        throw new ConvexError(
          `${invoiceNumber}: items + VAT + shipping = ${computedTotal}, QuickBooks total is ${source.grandTotalZar}.`,
        );
      }

      // Organization: an existing one, or find/create by exact name.
      let organizationId = source.organizationId;
      if (!organizationId && source.newOrganization) {
        const match = await ctx.db
          .query("crm_organizations")
          .withIndex("by_name", (q) => q.eq("name", source.newOrganization!.name))
          .first();
        organizationId =
          match?._id ??
          (await ctx.db.insert("crm_organizations", {
            name: source.newOrganization.name,
            type: "Primary",
            status: "Active customer",
            location: source.newOrganization.location,
            region: "Unspecified",
            website: "",
            phone: "",
            email: "",
            sizeLabel: "",
            learnerCount: 0,
            gradeBands: [],
            currentSolutions: [],
            ownerUserId: owner._id,
            ownerName: owner.fullName,
            notes: `Created from QuickBooks invoice ${source.quickbooksNumber}.`,
            lastContactAt: "",
            nextFollowUpAt: "",
            contactName: source.newOrganization.contactName,
            dealsCount: 0,
            openDeals: 0,
            touchpoints: 0,
            totalValueZar: 0,
            industry: "Education",
            city: source.newOrganization.city,
            employeeBand: "",
            createdAt: now,
            updatedAt: now,
            createdByUserId: owner._id,
            updatedByUserId: owner._id,
          }));
      }
      const organization = organizationId ? await ctx.db.get(organizationId) : null;
      const organizationName = organization?.name ?? source.organizationName?.trim();
      if (!organizationName) throw new ConvexError(`${invoiceNumber}: organization not found.`);

      const invoiceId = await ctx.db.insert("crm_invoices", {
        invoiceNumber,
        organizationName,
        organizationId: organization?._id,
        taxRatePercent,
        shippingZar: source.shippingZar,
        adjustments,
        status: "Paid",
        invoiceDate: source.invoiceDate,
        paidAt: `${source.invoiceDate}T10:00:00.000Z`,
        amountPaidZar: source.grandTotalZar,
        shipDate: source.shipDate,
        shipVia: source.shipVia,
        trackingNumber: source.trackingNumber,
        ownerName: owner.fullName,
        totalZar: subtotalZar,
        lineCount: source.items.length,
        createdAt: now,
        updatedAt: now,
        createdByUserId: owner._id,
        updatedByUserId: owner._id,
      });

      for (const item of source.items) {
        let productId = item.productId;
        if (!productId && item.newProductName) {
          const name = item.newProductName;
          productId = newProductIds.get(name);
          if (!productId) {
            const match = (await ctx.db.query("crm_products").collect()).find((product) => product.name === name);
            productId =
              match?._id ??
              (await ctx.db.insert("crm_products", {
                sku: name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, ""),
                name,
                category: "QuickBooks import",
                priceZar: item.unitPriceZar,
                currency: "ZAR",
                stockMode: "On request",
                stockQuantity: 0,
                lowStockThreshold: 0,
                status: "Draft",
                description: "Created automatically from a paid QuickBooks invoice.",
                createdAt: now,
                updatedAt: now,
                createdByUserId: owner._id,
                updatedByUserId: owner._id,
              }));
            newProductIds.set(name, productId);
          }
        }
        if (!productId) throw new ConvexError(`${invoiceNumber}: "${item.description}" has no product.`);
        await ctx.db.insert("crm_invoice_items", {
          invoiceId,
          productId,
          productName: item.description,
          unitPriceZar: item.unitPriceZar,
          quantity: item.quantity,
          lineTotalZar: round2(item.quantity * item.unitPriceZar),
          createdAt: now,
        });
      }

      // A R0 invoice (e.g. a free sample) is Paid without a payment row.
      if (source.grandTotalZar > 0) {
        await ctx.db.insert("crm_invoice_payments", {
          invoiceId,
          amountZar: source.grandTotalZar,
          paymentDate: source.invoiceDate,
          note: `Paid in QuickBooks (invoice ${source.quickbooksNumber})`,
          recordedByUserId: owner._id,
          createdAt: now,
        });
      }
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: owner._id,
        actorDisplayName: owner.fullName,
        eventType: "invoice.paid",
        aggregateType: "invoice",
        aggregateId: String(invoiceId),
        detail: `Paid QuickBooks invoice ${source.quickbooksNumber} imported for ${owner.fullName}.`,
      });
      imported.push(invoiceNumber);
    }

    return { imported, skipped };
  },
});
