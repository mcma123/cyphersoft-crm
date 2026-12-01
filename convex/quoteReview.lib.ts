export const quoteReviewStatuses = [
  "draft",
  "pending_review",
  "changes_requested",
  "approved",
] as const;

export type QuoteReviewStatus = (typeof quoteReviewStatuses)[number];

export type QuoteAdjustment = {
  id: string;
  label: string;
  kind: "fee" | "discount";
  amountZar: number;
  /** Percentage discounts: share of the product subtotal; amountZar is the calculated snapshot. */
  percent?: number;
};

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Recalculates percentage discounts against the product subtotal (each percent applies to the
 * product subtotal, so 5% + 3% = 8%). Rand discounts and fees are returned unchanged.
 */
export function resolveDiscountAmounts<T extends QuoteAdjustment>(lineSubtotalZar: number, adjustments: T[]): T[] {
  return adjustments.map((adjustment) =>
    adjustment.kind === "discount" && adjustment.percent !== undefined
      ? { ...adjustment, amountZar: roundMoney(lineSubtotalZar * (adjustment.percent / 100)) }
      : adjustment,
  );
}

/** "5%" for a quote whose only discount is one percentage, else null (used for the DISCOUNT row label). */
export function singleDiscountPercentLabel(adjustments: QuoteAdjustment[] | undefined) {
  const discounts = (adjustments ?? []).filter((adjustment) => adjustment.kind === "discount");
  const percent = discounts.length === 1 ? discounts[0].percent : undefined;
  return percent === undefined ? null : `${percent.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}%`;
}

export function calculateQuoteTotals(
  lineSubtotalZar: number,
  inputAdjustments: QuoteAdjustment[],
  taxRatePercent: number,
  shippingZar = 0,
) {
  const adjustments = resolveDiscountAmounts(lineSubtotalZar, inputAdjustments);
  const legacyFeeTotalZar = roundMoney(
    adjustments
      .filter((adjustment) => adjustment.kind === "fee")
      .reduce((sum, adjustment) => sum + adjustment.amountZar, 0),
  );
  const shippingTotalZar = roundMoney(shippingZar + legacyFeeTotalZar);
  const discountTotalZar = roundMoney(
    adjustments
      .filter((adjustment) => adjustment.kind === "discount")
      .reduce((sum, adjustment) => sum + adjustment.amountZar, 0),
  );
  const subtotalZar = roundMoney(lineSubtotalZar - discountTotalZar);
  if (subtotalZar < 0) {
    throw new Error("Discounts cannot exceed the product subtotal.");
  }

  const taxZar = roundMoney(subtotalZar * (taxRatePercent / 100));
  return {
    adjustments,
    lineSubtotalZar: roundMoney(lineSubtotalZar),
    shippingTotalZar,
    discountTotalZar,
    subtotalZar,
    taxZar,
    grandTotalZar: roundMoney(subtotalZar + taxZar + shippingTotalZar),
  };
}

export function calculateStoredQuotePricing(document: {
  totalZar: number;
  taxRatePercent?: number;
  shippingZar?: number;
  adjustments?: QuoteAdjustment[];
}) {
  const taxRatePercent = document.taxRatePercent ?? 15;
  const adjustments = document.adjustments ?? [];
  const legacyShippingZar = roundMoney(
    adjustments
      .filter((adjustment) => adjustment.kind === "fee")
      .reduce((sum, adjustment) => sum + adjustment.amountZar, 0),
  );
  const shippingZar = roundMoney((document.shippingZar ?? 0) + legacyShippingZar);
  const discountTotalZar = roundMoney(
    adjustments
      .filter((adjustment) => adjustment.kind === "discount")
      .reduce((sum, adjustment) => sum + adjustment.amountZar, 0),
  );
  // Legacy records included fee adjustments in totalZar. Current records keep
  // their dedicated shipping total outside the taxable subtotal.
  const subtotalZar = roundMoney(
    document.totalZar - (document.shippingZar === undefined ? legacyShippingZar : 0),
  );
  const lineSubtotalZar = roundMoney(subtotalZar + discountTotalZar);
  const taxZar = roundMoney(subtotalZar * (taxRatePercent / 100));
  return {
    taxRatePercent,
    adjustments: adjustments.filter((adjustment) => adjustment.kind === "discount"),
    lineSubtotalZar,
    discountTotalZar,
    shippingZar,
    subtotalZar,
    taxZar,
    grandTotalZar: roundMoney(subtotalZar + taxZar + shippingZar),
  };
}

export function effectiveReviewStatus(quote: {
  reviewStatus?: QuoteReviewStatus;
  status: string;
  convertedInvoiceId?: unknown;
}): QuoteReviewStatus {
  if (quote.reviewStatus) return quote.reviewStatus;
  if (quote.convertedInvoiceId || quote.status === "Sent" || quote.status === "Accepted") {
    return "approved";
  }
  return "draft";
}

export function isApprovedRevision(quote: {
  reviewStatus?: QuoteReviewStatus;
  status: string;
  convertedInvoiceId?: unknown;
  revision?: number;
  approvedRevision?: number;
}) {
  const revision = quote.revision ?? 1;
  if (quote.reviewStatus === undefined) {
    return effectiveReviewStatus(quote) === "approved";
  }
  return quote.reviewStatus === "approved" && quote.approvedRevision === revision;
}

export function isQuoteReviewer(profileKey: string) {
  return profileKey === "sales_manager" || profileKey === "admin";
}

/** Sales Managers only (not Admins): invoice revert/delete, shipping details, delivery notes. */
export function isSalesManager(profileKey: string) {
  return profileKey === "sales_manager";
}

export function isSalesperson(profileKey: string) {
  return profileKey === "sales_only" || profileKey === "sales_plus_development";
}

export function reviewStatusAfterQuoteEdit(input: {
  previousReviewStatus: QuoteReviewStatus;
  editorIsReviewer: boolean;
  quoteOwnedByReviewer: boolean;
}): QuoteReviewStatus {
  if (input.editorIsReviewer && input.quoteOwnedByReviewer) {
    return "approved";
  }
  if (input.previousReviewStatus === "approved") {
    return "pending_review";
  }
  if (input.editorIsReviewer) {
    return input.previousReviewStatus;
  }
  return "draft";
}

// Forecast buckets: an active quote that is not approved at its current revision holds its deal
// at 40%; an approved current revision lifts it to 50% (same rule as loadDealEvidence).
export type QuoteApprovalBucket = "unapproved" | "approved";

export function quoteApprovalBucket(quote: {
  reviewStatus?: QuoteReviewStatus;
  status: string;
  convertedInvoiceId?: unknown;
  archivedAt?: unknown;
  revision?: number;
  approvedRevision?: number;
}): QuoteApprovalBucket | null {
  if (quote.archivedAt || quote.status === "Declined" || quote.convertedInvoiceId) return null;
  return isApprovedRevision(quote) ? "approved" : "unapproved";
}

export const reviewSubmissionBlockers = [
  "already_pending",
  "already_approved",
  "not_yours",
  "not_salesperson",
  "archived",
  "converted",
  "declined",
  "no_items",
] as const;
export type ReviewSubmissionBlocker = (typeof reviewSubmissionBlockers)[number];

// Why a quote cannot be sent to a sales manager for approval, or null when it can.
export function reviewSubmissionBlocker(
  quote: {
    reviewStatus?: QuoteReviewStatus;
    status: string;
    convertedInvoiceId?: unknown;
    archivedAt?: unknown;
    createdByUserId?: unknown;
  },
  viewer: { id: unknown; profileKey: string },
  itemCount: number,
): ReviewSubmissionBlocker | null {
  if (!isSalesperson(viewer.profileKey)) return "not_salesperson";
  if (quote.createdByUserId !== viewer.id) return "not_yours";
  if (quote.archivedAt) return "archived";
  if (quote.convertedInvoiceId) return "converted";
  if (quote.status === "Declined") return "declined";
  const reviewStatus = effectiveReviewStatus(quote);
  if (reviewStatus === "pending_review") return "already_pending";
  if (reviewStatus === "approved") return "already_approved";
  if (itemCount === 0) return "no_items";
  return null;
}
