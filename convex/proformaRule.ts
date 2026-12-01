import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  isManualClosedWonChange,
  isManualProformaChange,
  MANUAL_CLOSED_WON_ERROR,
  MANUAL_PROFORMA_ERROR,
} from "./proformaRule.lib";

/** Statuses of the invoices made from a deal's quotes. */
async function dealInvoiceStatuses(ctx: QueryCtx | MutationCtx, dealId: Id<"crm_deals">) {
  const quotes = await ctx.db
    .query("crm_quotes")
    .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", dealId))
    .collect();
  const invoices = await Promise.all(
    quotes.map((quote) =>
      ctx.db
        .query("crm_invoices")
        .withIndex("by_sourceQuoteId", (index) => index.eq("sourceQuoteId", quote._id))
        .collect(),
    ),
  );
  return invoices.flat().map((invoice) => invoice.status);
}

/**
 * Why a manual probability change isn't allowed, or null. Moving onto 80% needs an unpaid
 * (proforma) invoice and onto 100% a paid invoice; other steps are free.
 */
export async function manualProbabilityError(
  ctx: QueryCtx | MutationCtx,
  dealId: Id<"crm_deals"> | undefined,
  next: number,
  current: number | undefined,
) {
  const proforma = isManualProformaChange(next, current);
  const closedWon = isManualClosedWonChange(next, current);
  if (!proforma && !closedWon) return null;
  const statuses = dealId ? await dealInvoiceStatuses(ctx, dealId) : [];
  if (proforma) {
    return statuses.some((status) => status !== "Paid" && status !== "Cancelled") ? null : MANUAL_PROFORMA_ERROR;
  }
  return statuses.includes("Paid") ? null : MANUAL_CLOSED_WON_ERROR;
}
