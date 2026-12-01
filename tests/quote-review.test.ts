import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateQuoteTotals,
  resolveDiscountAmounts,
  singleDiscountPercentLabel,
  effectiveReviewStatus,
  isApprovedRevision,
  quoteApprovalBucket,
  reviewStatusAfterQuoteEdit,
  reviewSubmissionBlocker,
} from "../convex/quoteReview.lib.ts";
import {
  describeSkippedSubmissions,
  filterQuotesByApproval,
} from "../src/features/quotes/application/quote-approval-filter.ts";
import {
  formatDocumentNumber,
  parseDocumentNumber,
} from "../convex/documentNumbers.lib.ts";
import { quoteNotificationSearch } from "../src/features/quotes/application/quote-notification-navigation.ts";

test("quote totals apply discounts before tax and shipping after tax", () => {
  assert.deepEqual(
    calculateQuoteTotals(
      1_000,
      [{ id: "discount", label: "Discount", kind: "discount", amountZar: 50 }],
      15,
      100,
    ),
    {
      adjustments: [{ id: "discount", label: "Discount", kind: "discount", amountZar: 50 }],
      lineSubtotalZar: 1_000,
      shippingTotalZar: 100,
      discountTotalZar: 50,
      subtotalZar: 950,
      taxZar: 142.5,
      grandTotalZar: 1_192.5,
    },
  );
});

test("legacy delivery fees are treated as post-tax shipping", () => {
  const totals = calculateQuoteTotals(
    1_000,
    [{ id: "delivery", label: "Delivery", kind: "fee", amountZar: 100 }],
    15,
  );
  assert.equal(totals.shippingTotalZar, 100);
  assert.equal(totals.taxZar, 150);
  assert.equal(totals.grandTotalZar, 1_250);
});

test("quote totals reject discounts that make the subtotal negative", () => {
  assert.throws(
    () =>
      calculateQuoteTotals(
        100,
        [{ id: "discount", label: "Discount", kind: "discount", amountZar: 101 }],
        15,
      ),
    /Discounts cannot exceed/,
  );
});

test("legacy sent quotes remain approved without review metadata", () => {
  const legacy = { status: "Sent" };
  assert.equal(effectiveReviewStatus(legacy), "approved");
  assert.equal(isApprovedRevision(legacy), true);
});

test("approval certifies only the current revision", () => {
  assert.equal(
    isApprovedRevision({
      status: "Draft",
      reviewStatus: "approved",
      revision: 3,
      approvedRevision: 2,
    }),
    false,
  );
});

test("editing an approved salesperson quote sends the new revision for review", () => {
  assert.equal(
    reviewStatusAfterQuoteEdit({
      previousReviewStatus: "approved",
      editorIsReviewer: false,
      quoteOwnedByReviewer: false,
    }),
    "pending_review",
  );
  assert.equal(
    reviewStatusAfterQuoteEdit({
      previousReviewStatus: "approved",
      editorIsReviewer: true,
      quoteOwnedByReviewer: false,
    }),
    "pending_review",
  );
});

test("reviewer-owned quotes stay approved when a reviewer edits them", () => {
  assert.equal(
    reviewStatusAfterQuoteEdit({
      previousReviewStatus: "approved",
      editorIsReviewer: true,
      quoteOwnedByReviewer: true,
    }),
    "approved",
  );
});

test("draft and returned quote edits keep their existing submission flow", () => {
  assert.equal(
    reviewStatusAfterQuoteEdit({
      previousReviewStatus: "draft",
      editorIsReviewer: false,
      quoteOwnedByReviewer: false,
    }),
    "draft",
  );
  assert.equal(
    reviewStatusAfterQuoteEdit({
      previousReviewStatus: "changes_requested",
      editorIsReviewer: false,
      quoteOwnedByReviewer: false,
    }),
    "draft",
  );
});

test("document numbers use independent two-letter and four-digit formats", () => {
  assert.equal(formatDocumentNumber("quote", 1), "QT0001");
  assert.equal(formatDocumentNumber("invoice", 42), "IN0042");
  assert.equal(formatDocumentNumber("delivery_note", 9999), "DN9999");
  assert.equal(parseDocumentNumber("quote", "QT0042"), 42);
  assert.equal(parseDocumentNumber("quote", "IN0042"), null);
  assert.equal(parseDocumentNumber("invoice", "INV-12345678"), null);
});

test("document numbers reject values outside the four-digit capacity", () => {
  assert.throws(() => formatDocumentNumber("quote", 0), /capacity/);
  assert.throws(() => formatDocumentNumber("invoice", 10_000), /capacity/);
  assert.throws(() => formatDocumentNumber("delivery_note", 1.5), /capacity/);
});

test("approved quote notifications open the main Quotes page", () => {
  assert.deepEqual(quoteNotificationSearch("review_approved", "quote-1"), {
    section: "quotes",
    quote: undefined,
  });
});

test("other quote notifications retain their actionable deep links", () => {
  assert.deepEqual(quoteNotificationSearch("review_requested", "quote-2"), {
    section: "items",
    quote: "quote-2",
  });
  assert.deepEqual(quoteNotificationSearch("changes_requested", "quote-3"), {
    section: undefined,
    quote: "quote-3",
  });
});

test("approval buckets match the 40% / 50% Forecast ladder", () => {
  const base = { status: "Draft", revision: 2 };
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "draft" }), "unapproved");
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "pending_review" }), "unapproved");
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "changes_requested" }), "unapproved");
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "approved", approvedRevision: 2 }), "approved");
  // An approval of an older revision no longer counts.
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "approved", approvedRevision: 1 }), "unapproved");
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "draft", archivedAt: "2026-10-01" }), null);
  assert.equal(quoteApprovalBucket({ ...base, status: "Declined", reviewStatus: "draft" }), null);
  assert.equal(quoteApprovalBucket({ ...base, reviewStatus: "approved", approvedRevision: 2, convertedInvoiceId: "inv" }), null);
});

test("review submission blockers explain why a quote cannot be sent for approval", () => {
  const seller = { id: "u1", profileKey: "sales_only" };
  const quote = { status: "Draft", reviewStatus: "draft" as const, createdByUserId: "u1" };
  assert.equal(reviewSubmissionBlocker(quote, seller, 2), null);
  assert.equal(reviewSubmissionBlocker({ ...quote, reviewStatus: "changes_requested" }, seller, 2), null);
  assert.equal(reviewSubmissionBlocker(quote, { id: "u1", profileKey: "sales_manager" }, 2), "not_salesperson");
  assert.equal(reviewSubmissionBlocker(quote, { id: "u2", profileKey: "sales_only" }, 2), "not_yours");
  assert.equal(reviewSubmissionBlocker({ ...quote, archivedAt: "x" }, seller, 2), "archived");
  assert.equal(reviewSubmissionBlocker({ ...quote, convertedInvoiceId: "inv" }, seller, 2), "converted");
  assert.equal(reviewSubmissionBlocker({ ...quote, status: "Declined" }, seller, 2), "declined");
  assert.equal(reviewSubmissionBlocker({ ...quote, reviewStatus: "pending_review" }, seller, 2), "already_pending");
  assert.equal(reviewSubmissionBlocker({ ...quote, reviewStatus: "approved" }, seller, 2), "already_approved");
  assert.equal(reviewSubmissionBlocker(quote, seller, 0), "no_items");
});

test("quotes list approval filter keeps only active quotes in the chosen bucket", () => {
  const rows = [
    { id: "a", status: "Draft", isApproved: false, archivedAt: null, hasInvoice: false },
    { id: "b", status: "Sent", isApproved: true, archivedAt: null, hasInvoice: false },
    { id: "c", status: "Declined", isApproved: false, archivedAt: null, hasInvoice: false },
    { id: "d", status: "Accepted", isApproved: true, archivedAt: null, hasInvoice: true },
  ];
  assert.deepEqual(filterQuotesByApproval(rows, "all").map((row) => row.id), ["a", "b", "c", "d"]);
  assert.deepEqual(filterQuotesByApproval(rows, "unapproved").map((row) => row.id), ["a"]);
  assert.deepEqual(filterQuotesByApproval(rows, "approved").map((row) => row.id), ["b"]);
  const linkRows = [
    { id: "linked", status: "Draft", isApproved: true, archivedAt: null, hasInvoice: false, opportunityLinked: true },
    { id: "orphan", status: "Draft", isApproved: true, archivedAt: null, hasInvoice: false, opportunityLinked: false },
  ];
  assert.deepEqual(filterQuotesByApproval(linkRows, "unlinked").map((row) => row.id), ["orphan"]);
  assert.equal(
    describeSkippedSubmissions({ already_pending: 2, not_yours: 0, no_items: 1 }),
    "2 already awaiting approval · 1 without line items",
  );
});

test("percentage discounts are worked out from the product subtotal before tax", () => {
  const totals = calculateQuoteTotals(
    79_990,
    [{ id: "d1", label: "Less 5%", kind: "discount", amountZar: 0, percent: 5 }],
    15,
    350,
  );
  assert.equal(totals.adjustments[0].amountZar, 3_999.5);
  assert.equal(totals.discountTotalZar, 3_999.5);
  assert.equal(totals.subtotalZar, 75_990.5);
  assert.equal(totals.taxZar, 11_398.58);
  assert.equal(totals.grandTotalZar, 87_739.08);
});

test("several percentages each apply to the product subtotal and mix with Rand discounts", () => {
  const totals = calculateQuoteTotals(
    1_000,
    [
      { id: "a", label: "Less 5%", kind: "discount", amountZar: 0, percent: 5 },
      { id: "b", label: "Less 3%", kind: "discount", amountZar: 0, percent: 3 },
      { id: "c", label: "Loyalty", kind: "discount", amountZar: 20 },
    ],
    15,
  );
  assert.deepEqual(
    totals.adjustments.map((adjustment) => adjustment.amountZar),
    [50, 30, 20],
  );
  assert.equal(totals.subtotalZar, 900);
});

test("percentage discounts follow changed line totals and round to the cent", () => {
  const discount = { id: "d", label: "Less 7.5%", kind: "discount" as const, amountZar: 5_999.25, percent: 7.5 };
  assert.equal(resolveDiscountAmounts(39_995, [discount])[0].amountZar, 2_999.63);
  assert.equal(resolveDiscountAmounts(33.33, [discount])[0].amountZar, 2.5);
  const rand = { id: "r", label: "Fixed", kind: "discount" as const, amountZar: 100 };
  assert.equal(resolveDiscountAmounts(10, [rand])[0], rand);
});

test("a 100% discount is allowed but more than the subtotal is not", () => {
  assert.equal(
    calculateQuoteTotals(500, [{ id: "a", label: "Free", kind: "discount", amountZar: 0, percent: 100 }], 15).grandTotalZar,
    0,
  );
  assert.throws(
    () =>
      calculateQuoteTotals(
        500,
        [
          { id: "a", label: "Less 90%", kind: "discount", amountZar: 0, percent: 90 },
          { id: "b", label: "Fixed", kind: "discount", amountZar: 100 },
        ],
        15,
      ),
    /cannot exceed/,
  );
});

test("the document labels a single percentage discount", () => {
  assert.equal(singleDiscountPercentLabel([{ id: "a", label: "x", kind: "discount", amountZar: 5, percent: 5 }]), "5%");
  assert.equal(singleDiscountPercentLabel([{ id: "a", label: "x", kind: "discount", amountZar: 5, percent: 7.5 }]), "7,5%");
  assert.equal(singleDiscountPercentLabel([{ id: "a", label: "x", kind: "discount", amountZar: 5 }]), null);
  assert.equal(
    singleDiscountPercentLabel([
      { id: "a", label: "x", kind: "discount", amountZar: 5, percent: 5 },
      { id: "b", label: "y", kind: "discount", amountZar: 5, percent: 3 },
    ]),
    null,
  );
  assert.equal(singleDiscountPercentLabel(undefined), null);
});
