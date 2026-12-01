import { useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { ApprovedPdfQuoteImportPayload } from "@/features/quotes/application/legacy-quote-pdf";

const EMPTY_LIST: never[] = [];

export function useQuotesPage(canView: boolean, canReview = false) {
  const workspace = useQuery(api.quotes.getWorkspace, canView ? {} : "skip");
  const reviewQueue = useQuery(api.quotes.getReviewQueue, canView && canReview ? {} : "skip");
  const conversionQueue = useQuery(api.quotes.getConversionQueue, canView && canReview ? {} : "skip");
  const approveQuoteConversionsMutation = useMutation(api.quotes.approveQuoteConversions);
  const returnQuoteConversionMutation = useMutation(api.quotes.returnQuoteConversion);
  const markInvoicesPaidMutation = useMutation(api.quotes.markInvoicesPaid);
  const accounts = useQuery(api.accounts.listAccountOptions, canView ? {} : "skip");
  const productsCatalog = useQuery(api.products.getCatalog, canView ? {} : "skip");
  const opportunities = useQuery(api.quotes.listOpportunityOptions, canView ? {} : "skip");
  const ensureSeedData = useMutation(api.quotes.ensureSeedData);
  const createQuoteMutation = useMutation(api.quotes.createQuote);
  const updateQuoteMutation = useMutation(api.quotes.updateQuote);
  const linkQuoteOpportunityMutation = useMutation(api.quotes.linkQuoteOpportunity);
  const convertQuoteToInvoiceMutation = useMutation(api.quotes.convertQuoteToInvoice);
  const markInvoicePaidMutation = useMutation(api.quotes.markInvoicePaid);
  const generateDeliveryNoteMutation = useMutation(api.quotes.generateDeliveryNote);
  const setQuotesArchivedMutation = useMutation(api.quotes.setQuotesArchived);
  const deleteQuotesMutation = useMutation(api.quotes.deleteQuotes);
  const deleteQuoteMutation = useMutation(api.quotes.deleteQuote);
  const submitQuoteForReviewMutation = useMutation(api.quotes.submitQuoteForReview);
  const submitQuotesForReviewMutation = useMutation(api.quotes.submitQuotesForReview);
  const approveQuoteReviewMutation = useMutation(api.quotes.approveQuoteReview);
  const returnQuoteForChangesMutation = useMutation(api.quotes.returnQuoteForChanges);
  const importApprovedPdfQuoteMutation = useMutation(api.quotes.importApprovedPdfQuote);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData().catch(() => {});
  }, [canView, ensureSeedData]);

  return {
    quotes: workspace?.quotes ?? EMPTY_LIST,
    archivedQuotes: workspace?.archivedQuotes ?? EMPTY_LIST,
    invoicedQuotes: workspace?.invoicedQuotes ?? EMPTY_LIST,
    invoices: workspace?.invoices ?? EMPTY_LIST,
    deliveryNotes: workspace?.deliveryNotes ?? EMPTY_LIST,
    reviewQueue: reviewQueue ?? EMPTY_LIST,
    conversionQueue: conversionQueue ?? EMPTY_LIST,
    approveQuoteConversions: (quoteIds: string[]) =>
      approveQuoteConversionsMutation({ quoteIds: quoteIds as never }),
    returnQuoteConversion: (quoteId: string, note: string) =>
      returnQuoteConversionMutation({ quoteId: quoteId as never, note }),
    markInvoicesPaid: (invoiceIds: string[]) =>
      markInvoicesPaidMutation({ invoiceIds: invoiceIds as never }),
    summary: workspace?.summary ?? {
      totalQuotes: 0,
      totalValue: 0,
      linkedValue: 0,
      unlinkedQuotes: 0,
      liveValue: 0,
      totalInvoices: 0,
      invoiceValue: 0,
      totalDeliveryNotes: 0,
    },
    accountOptions: accounts ?? EMPTY_LIST,
    productOptions: productsCatalog?.products ?? EMPTY_LIST,
    opportunityOptions: opportunities ?? EMPTY_LIST,
    importApprovedPdfQuote: (payload: ApprovedPdfQuoteImportPayload) =>
      importApprovedPdfQuoteMutation(payload),
    createQuote: (args: {
      organizationName: string;
      sourceAccountId?: string;
      sourceDealId?: string | null;
      status?: string;
      taxRatePercent?: number;
      shippingZar?: number;
      adjustments?: Array<{
        id: string;
        label: string;
        kind: "fee" | "discount";
        amountZar: number;
        percent?: number;
      }>;
      allocation?: { kind: "webshop" } | { kind: "user"; userId: string };
      items: { productId: string; quantity: number; unitPriceZar?: number }[];
    }) =>
      createQuoteMutation({
        organizationName: args.organizationName,
        sourceAccountId: args.sourceAccountId as never,
        sourceDealId: args.sourceDealId as never,
        status: args.status,
        taxRatePercent: args.taxRatePercent,
        shippingZar: args.shippingZar,
        adjustments: args.adjustments,
        allocation: args.allocation as never,
        items: args.items.map((item) => ({
          productId: item.productId as never,
          quantity: item.quantity,
          unitPriceZar: item.unitPriceZar,
        })),
      }),
    updateQuote: (args: {
      quoteId: string;
      organizationName: string;
      sourceAccountId?: string;
      sourceDealId?: string | null;
      status?: string;
      taxRatePercent?: number;
      shippingZar?: number;
      adjustments?: Array<{
        id: string;
        label: string;
        kind: "fee" | "discount";
        amountZar: number;
        percent?: number;
      }>;
      allocation?: { kind: "webshop" } | { kind: "user"; userId: string };
      items: { productId: string; quantity: number; unitPriceZar?: number }[];
    }) =>
      updateQuoteMutation({
        quoteId: args.quoteId as never,
        organizationName: args.organizationName,
        sourceAccountId: args.sourceAccountId as never,
        sourceDealId: args.sourceDealId as never,
        status: args.status,
        taxRatePercent: args.taxRatePercent,
        shippingZar: args.shippingZar,
        adjustments: args.adjustments,
        allocation: args.allocation as never,
        items: args.items.map((item) => ({
          productId: item.productId as never,
          quantity: item.quantity,
          unitPriceZar: item.unitPriceZar,
        })),
      }),
    linkQuoteOpportunity: (
      quoteId: string,
      choice: { createNew: true } | { sourceDealId: string | null },
    ) =>
      linkQuoteOpportunityMutation(
        "createNew" in choice
          ? { quoteId: quoteId as never, createNew: true }
          : { quoteId: quoteId as never, sourceDealId: choice.sourceDealId as never },
      ),
    convertQuoteToInvoice: (quoteId: string) =>
      convertQuoteToInvoiceMutation({
        quoteId: quoteId as never,
      }),
    markInvoicePaid: (invoiceId: string) =>
      markInvoicePaidMutation({ invoiceId: invoiceId as never }),
    generateDeliveryNote: (invoiceId: string) =>
      generateDeliveryNoteMutation({ invoiceId: invoiceId as never }),
    setQuotesArchived: (quoteIds: string[], archived: boolean) =>
      setQuotesArchivedMutation({ quoteIds: quoteIds as never[], archived }),
    deleteQuotes: (quoteIds: string[]) => deleteQuotesMutation({ quoteIds: quoteIds as never[] }),
    deleteQuote: (quoteId: string) => deleteQuoteMutation({ quoteId: quoteId as never }),
    submitQuoteForReview: (quoteId: string) =>
      submitQuoteForReviewMutation({ quoteId: quoteId as never }),
    submitQuotesForReview: (quoteIds: string[]) =>
      submitQuotesForReviewMutation({ quoteIds: quoteIds as never }),
    approveQuoteReview: (quoteId: string, note?: string) =>
      approveQuoteReviewMutation({ quoteId: quoteId as never, note }),
    returnQuoteForChanges: (quoteId: string, note: string) =>
      returnQuoteForChangesMutation({ quoteId: quoteId as never, note }),
  };
}
