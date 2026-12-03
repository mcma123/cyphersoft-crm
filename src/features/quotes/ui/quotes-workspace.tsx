import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { RecordLink } from "@/components/record-link";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import {
  Archive,
  Check,
  Download,
  ClipboardCheck,
  CheckSquare,
  X,
  Eye,
  FileText,
  Link2,
  Mail,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  ScrollText,
  Send,
  Settings2,
  Table2,
  Trash2,
  Truck,
  Wallet,
  Undo2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/core/utils/money";
import { resolveDiscountAmounts, roundMoney } from "../../../../convex/quoteReview.lib";
import {
  QuoteDocumentPreview,
  type QuoteDocumentData,
} from "@/features/quotes/ui/quote-document-preview";
import { downloadQuoteDocumentPdf } from "@/features/quotes/ui/quote-document-pdf";
import {
  QuoteEmailDialog,
  type DocumentEmailTarget,
} from "@/features/quotes/ui/quote-email-dialog";
import { useQuotesPage } from "@/features/quotes/ui/use-quotes-page";
import { SearchSelect } from "@/components/search-select";
import { isNegotiatedPriceCategory } from "../../../../convex/productPricing.lib";
import {
  ALL_SALESPEOPLE,
  filterBySalesperson,
  salespersonOptions,
  salespersonSummary,
} from "@/features/quotes/application/quote-salesperson-filter";

const SALESPERSON_STORAGE_KEY = "cyphersoft:quotes:salesperson:v1";
import {
  DeliveryNoteItemsDialog,
  InvoiceManagerDialogs,
  type InvoiceManagerAction,
} from "@/features/quotes/ui/invoice-manager-dialogs";
import {
  CustomerStatementDialog,
  type StatementInvoice,
} from "@/features/quotes/ui/customer-statement-dialog";
import {
  resolveQuotePreviewTarget,
  type PreviewTarget,
} from "@/features/quotes/application/quote-preview-navigation";
import {
  toggleQuoteSelection,
  retainVisibleQuoteSelection,
  selectAllQuotes,
} from "@/features/quotes/application/quote-selection";
import {
  QUOTE_APPROVAL_FILTERS,
  describeSkippedSubmissions,
  filterQuotesByApproval,
  isQuoteApprovalFilter,
  type QuoteApprovalFilter,
} from "@/features/quotes/application/quote-approval-filter";
import { SalesModule } from "@/features/quotes/ui/sales-module";
import {
  ARCHIVED_QUOTE_SORT_OPTIONS,
  DEFAULT_ARCHIVED_QUOTE_SORT,
  DEFAULT_DELIVERY_NOTE_SORT,
  DEFAULT_INVOICE_SORT,
  DEFAULT_QUOTE_SORT,
  DELIVERY_NOTE_SORT_OPTIONS,
  INVOICE_SORT_OPTIONS,
  QUOTE_SORT_OPTIONS,
  sortArchivedQuotes,
  sortDeliveryNotes,
  sortInvoices,
  sortQuotes,
} from "@/features/quotes/application/quote-sort";
import { SortMenu } from "@/components/sort-menu";
import { useStoredListSort } from "@/hooks/use-stored-list-sort";
import { QuotePdfImportDialog } from "@/features/quotes/ui/quote-pdf-import-dialog";
import { QuoteConversionQueue } from "@/features/quotes/ui/quote-conversion-queue";
import {
  QuoteOpportunityDialog,
  type QuoteOpportunityTarget,
} from "@/features/quotes/ui/quote-opportunity-dialog";
import { useSession } from "@/lib/use-session";
import { useAssignableOwners } from "@/hooks/use-assignable-owners";
import {
  resolveQuoteWorkspaceSection,
  type QuoteWorkspaceSearch,
  type QuoteWorkspaceSection,
} from "@/features/quotes/application/quote-workspace-navigation";
import { api } from "../../../../convex/_generated/api";
import { toast } from "sonner";

const quoteStatuses = ["Draft", "Sent", "Accepted", "Declined"] as const;

type QuotesHook = ReturnType<typeof useQuotesPage>;
type QuoteRow = QuotesHook["quotes"][number];

const WEB_SHOP_ALLOCATION = "webshop";
type QuoteAllocationPayload = { kind: "webshop" } | { kind: "user"; userId: string };

// Initial "Allocated to" value: Web Shop, the quote's owner, or "" (new quote → current user).
function initialAllocation(quote?: { salesChannel?: string | null; createdByUserId?: string } | null) {
  if (!quote) return "";
  return quote.salesChannel === WEB_SHOP_ALLOCATION ? WEB_SHOP_ALLOCATION : String(quote.createdByUserId ?? "");
}
type InvoiceRow = QuotesHook["invoices"][number];
type DeliveryNoteRow = QuotesHook["deliveryNotes"][number];
type OrganizationSuggestion = QuotesHook["organizationSuggestions"][number];
type ProductOption = QuotesHook["productOptions"][number];
type OpportunityOption = QuotesHook["opportunityOptions"][number];
type DraftLineItem = {
  productId: string;
  qty: number;
  // Negotiated unit price, only for "Customised App" products (set on the quote, not the catalog).
  unitPrice?: number;
};

const ALL_CATEGORIES = "__all__";

function parsePriceInput(value: string) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : null;
}

type DraftAdjustment = {
  id: string;
  label: string;
  kind: "fee" | "discount";
  amountZar: number;
  /** Percentage discount of the product subtotal; amountZar is recalculated from it. */
  percent?: number;
};

/** Unpaid invoices are proforma invoices; a paid invoice is the tax invoice. */
function invoiceStatusLabel(status: string) {
  if (status === "Partially Paid") return "Partially paid";
  return status === "Paid" || status === "Cancelled" ? status : "Proforma";
}

function statusTone(status: string) {
  if (status === "Accepted" || status === "Paid") return "bg-emerald-100 text-emerald-700";
  if (status === "Sent") return "bg-blue-100 text-blue-700";
  if (status === "Approved") return "bg-violet-100 text-violet-700";
  if (status === "Partially Paid") return "bg-amber-100 text-amber-800";
  if (status === "Declined" || status === "Cancelled") return "bg-red-100 text-red-700";
  return "bg-muted text-foreground";
}

export function QuotesWorkspace({
  search,
  onSearchChange,
  onPreviewClose,
}: {
  search: QuoteWorkspaceSearch;
  onSearchChange: (search: QuoteWorkspaceSearch) => Promise<unknown>;
  // Host override for closing the document preview (Deals returns to the originating deal).
  onPreviewClose?: () => void;
}) {
  const navigate = ({ search: next }: { search: QuoteWorkspaceSearch }) => onSearchChange(next);
  const { can, isReadOnly, session, profile } = useSession();
  const canView = can("quotes");
  const canReview = profile === "Sales Manager" || profile === "Admin";
  // Revert/delete invoices, shipping details, and delivery notes are Sales Manager only.
  const canManageInvoices = profile === "Sales Manager";
  const {
    quotes: allQuotes,
    archivedQuotes: allArchivedQuotes,
    invoicedQuotes,
    invoices: allInvoices,
    deliveryNotes: allDeliveryNotes,
    reviewQueue: allReviewQueue,
    conversionQueue: allConversionQueue,
    approveQuoteConversions,
    returnQuoteConversion,
    markInvoicesPaid,
    summary: workspaceSummary,
    organizationSuggestions,
    productOptions,
    opportunityOptions,
    importApprovedPdfQuote,
    createQuote,
    updateQuote,
    linkQuoteOpportunity,
    convertQuoteToInvoice,
    markInvoicePaid,
    generateDeliveryNote,
    deleteQuote,
    deleteQuotes,
    setQuotesArchived,
    submitQuoteForReview,
    submitQuotesForReview,
    approveQuoteReview,
    returnQuoteForChanges,
  } = useQuotesPage(canView, canReview);
  // Salesperson filter (Admins and Sales Managers, who see everyone's documents): every list below
  // and the header totals show only the chosen owner's documents.
  // Remembered per signed-in user, so one person's filter never carries over to the next login
  // in the same browser.
  const salespersonStorageKey = session?.userId ? `${SALESPERSON_STORAGE_KEY}:${session.userId}` : null;
  const [storedSalesperson, setStoredSalesperson] = useState(ALL_SALESPEOPLE);
  useEffect(() => {
    if (!salespersonStorageKey) return;
    try {
      window.localStorage.removeItem(SALESPERSON_STORAGE_KEY); // the old shared key
      setStoredSalesperson(window.localStorage.getItem(salespersonStorageKey) || ALL_SALESPEOPLE);
    } catch {
      setStoredSalesperson(ALL_SALESPEOPLE);
    }
  }, [salespersonStorageKey]);
  const setSalesperson = (value: string) => {
    setStoredSalesperson(value || ALL_SALESPEOPLE);
    if (!salespersonStorageKey) return;
    try {
      window.localStorage.setItem(salespersonStorageKey, value || ALL_SALESPEOPLE);
    } catch {
      // In-memory filter still applies.
    }
  };
  const salespeople = useMemo(
    () =>
      salespersonOptions([
        allQuotes,
        allArchivedQuotes,
        allInvoices,
        allDeliveryNotes,
        allReviewQueue,
        allConversionQueue,
      ]),
    [allQuotes, allArchivedQuotes, allInvoices, allDeliveryNotes, allReviewQueue, allConversionQueue],
  );
  const salesperson =
    canReview &&
    storedSalesperson !== ALL_SALESPEOPLE &&
    salespeople.some((name) => name.toLowerCase() === storedSalesperson.toLowerCase())
      ? storedSalesperson
      : ALL_SALESPEOPLE;
  const quotes = useMemo(() => filterBySalesperson(allQuotes, salesperson), [allQuotes, salesperson]);
  const archivedQuotes = useMemo(
    () => filterBySalesperson(allArchivedQuotes, salesperson),
    [allArchivedQuotes, salesperson],
  );
  const invoices = useMemo(() => filterBySalesperson(allInvoices, salesperson), [allInvoices, salesperson]);
  const deliveryNotes = useMemo(
    () => filterBySalesperson(allDeliveryNotes, salesperson),
    [allDeliveryNotes, salesperson],
  );
  const reviewQueue = useMemo(
    () => filterBySalesperson(allReviewQueue, salesperson),
    [allReviewQueue, salesperson],
  );
  const conversionQueue = useMemo(
    () => filterBySalesperson(allConversionQueue, salesperson),
    [allConversionQueue, salesperson],
  );
  const summary =
    salesperson === ALL_SALESPEOPLE
      ? workspaceSummary
      : salespersonSummary(quotes, invoices, deliveryNotes);
  const section = resolveQuoteWorkspaceSection(
    search.opportunity ? "quotes" : search.section,
    canReview,
  );
  const isArchive = section === "archive";
  const [quoteSort, setQuoteSort] = useStoredListSort(
    "cyphersoft:quotes:quotes:sort:v1",
    QUOTE_SORT_OPTIONS,
    DEFAULT_QUOTE_SORT,
  );
  const [archiveSort, setArchiveSort] = useStoredListSort(
    "cyphersoft:quotes:archive:sort:v1",
    ARCHIVED_QUOTE_SORT_OPTIONS,
    DEFAULT_ARCHIVED_QUOTE_SORT,
  );
  const [invoiceSort, setInvoiceSort] = useStoredListSort(
    "cyphersoft:quotes:invoices:sort:v1",
    INVOICE_SORT_OPTIONS,
    DEFAULT_INVOICE_SORT,
  );
  const [deliveryNoteSort, setDeliveryNoteSort] = useStoredListSort(
    "cyphersoft:quotes:delivery-notes:sort:v1",
    DELIVERY_NOTE_SORT_OPTIONS,
    DEFAULT_DELIVERY_NOTE_SORT,
  );
  const sortedQuotes = useMemo(() => sortQuotes(quotes, quoteSort), [quotes, quoteSort]);
  const sortedArchivedQuotes = useMemo(
    () => sortArchivedQuotes(archivedQuotes, archiveSort),
    [archivedQuotes, archiveSort],
  );
  const sortedInvoices = useMemo(() => sortInvoices(invoices, invoiceSort), [invoices, invoiceSort]);
  const sortedDeliveryNotes = useMemo(
    () => sortDeliveryNotes(deliveryNotes, deliveryNoteSort),
    [deliveryNotes, deliveryNoteSort],
  );
  const [approvalFilter, setApprovalFilter] = useState<QuoteApprovalFilter>("all");
  const filteredQuotes = useMemo(
    () => filterQuotesByApproval(sortedQuotes, approvalFilter),
    [sortedQuotes, approvalFilter],
  );
  const visibleQuotes = isArchive ? sortedArchivedQuotes : filteredQuotes;
  const moduleView =
    section === "quotes" || section === "invoices" || isArchive ? "documents" : section;
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectedQuotes = visibleQuotes.filter((quote) => selectedIds.has(quote.id));
  const protectedQuotes = selectedQuotes.filter((quote) => quote.hasInvoice);
  const deletableQuotes = selectedQuotes.filter((quote) => !quote.hasInvoice);
  const view = section === "invoices" ? "invoices" : "quotes";
  const [editingQuote, setEditingQuote] = useState<QuoteRow | null>(null);
  const [deletingQuote, setDeletingQuote] = useState<QuoteRow | null>(null);
  const [deliveryInvoice, setDeliveryInvoice] = useState<InvoiceRow | null>(null);
  const [managedInvoice, setManagedInvoice] = useState<{
    invoice: InvoiceRow;
    action: InvoiceManagerAction;
  } | null>(null);
  const [editingDeliveryNoteId, setEditingDeliveryNoteId] = useState<string | null>(null);
  const [statementInvoice, setStatementInvoice] = useState<StatementInvoice | null>(null);
  const [convertingQuote, setConvertingQuote] = useState<QuoteRow | null>(null);
  const [payingInvoiceIds, setPayingInvoiceIds] = useState<string[] | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<Set<string>>(new Set());
  const [isPaying, setIsPaying] = useState(false);
  const [linkingQuote, setLinkingQuote] = useState<QuoteOpportunityTarget | null>(null);
  const [returningQuote, setReturningQuote] = useState<QuoteRow | null>(null);
  const [returnNote, setReturnNote] = useState("");
  const [approvingQuote, setApprovingQuote] = useState<QuoteRow | null>(null);
  const [approvalNote, setApprovalNote] = useState("");
  const [deliveryNoteExportId, setDeliveryNoteExportId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget>(null);
  const [emailTarget, setEmailTarget] = useState<DocumentEmailTarget | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isCreateQuoteOpen, setIsCreateQuoteOpen] = useState(Boolean(search.opportunity));
  const pageTitle = isArchive
    ? "Archived Quotes"
    : moduleView === "items"
      ? "Quote Reviews"
      : moduleView === "conversions"
        ? "Invoice Approvals"
      : moduleView === "deliveryNotes"
        ? "Delivery Notes"
        : moduleView === "documents" && view === "invoices"
          ? "Invoices"
          : "Quotes";
  const unpaidInvoiceIds = sortedInvoices
    .filter((invoice) => invoice.status !== "Paid" && invoice.status !== "Cancelled")
    .map((invoice) => invoice.id);
  const selectedUnpaidInvoiceIds = unpaidInvoiceIds.filter((id) => selectedInvoiceIds.has(id));

  async function payInvoices(invoiceIds: string[]) {
    setIsPaying(true);
    try {
      if (invoiceIds.length === 1) {
        const result = await markInvoicePaid(invoiceIds[0]);
        toast.success(result.alreadyPaid ? "Invoice already paid" : "Invoice marked paid", {
          description: "The deal is now 100%. Generate the delivery note from the invoice when it ships.",
        });
      } else {
        let paid = 0;
        let skipped = 0;
        for (let index = 0; index < invoiceIds.length; index += 100) {
          const result = await markInvoicesPaid(invoiceIds.slice(index, index + 100));
          paid += result.paid;
          skipped += result.skipped;
        }
        toast.success(`${paid} invoice${paid === 1 ? "" : "s"} marked paid`, {
          description: `Deals moved to 100%.${skipped ? ` ${skipped} skipped (already paid or cancelled).` : ""}`,
        });
      }
      setSelectedInvoiceIds(new Set());
      setPayingInvoiceIds(null);
    } catch (error) {
      toast.error("Payment update failed", {
        description: normalizeError(error, "Failed to mark the invoice as paid.").message,
      });
    } finally {
      setIsPaying(false);
    }
  }

  const pendingReviewCount = reviewQueue.filter(
    (quote) => quote.reviewStatus === "pending_review",
  ).length;

  useEffect(() => {
    setPreviewTarget((current) => {
      if (search.quote || search.invoice || search.deliveryNote) return current;
      // A newly generated delivery-note preview remains open after conversion.
      if (section === "deliveryNotes" && current?.kind === "deliveryNote") return current;
      return null;
    });
    setEmailTarget(null);
  }, [section, search.quote, search.invoice, search.deliveryNote]);

  useEffect(() => {
    setIsCreateQuoteOpen(Boolean(search.opportunity));
  }, [search.opportunity, section]);

  useEffect(() => {
    setEditingQuote(null);
    setDeletingQuote(null);
    setDeliveryInvoice(null);
    setConvertingQuote(null);
    setReturningQuote(null);
    setApprovingQuote(null);
  }, [section]);

  useEffect(() => {
    setSelectedIds(new Set());
    setSelectionMode(false);
    setBulkDeleting(false);
  }, [section]);

  useEffect(() => {
    setSelectedIds((current) =>
      retainVisibleQuoteSelection(
        current,
        visibleQuotes.map((quote) => quote.id),
      ),
    );
  }, [visibleQuotes]);

  useEffect(() => {
    if (search.quote && archivedQuotes.some((quote) => quote.id === search.quote) && !isArchive) {
      void onSearchChange({ section: "archive", quote: search.quote });
    }
  }, [search.quote, archivedQuotes, isArchive, onSearchChange]);

  const accessibleQuoteId =
    allReviewQueue.find((entry) => entry.id === search.quote)?.id ??
    allQuotes.find((entry) => entry.id === search.quote)?.id ??
    allArchivedQuotes.find((entry) => entry.id === search.quote)?.id ??
    invoicedQuotes.find((entry) => entry.id === search.quote)?.id;

  useEffect(() => {
    setPreviewTarget((current) =>
      resolveQuotePreviewTarget(current, search.quote, accessibleQuoteId),
    );
  }, [accessibleQuoteId, search.quote]);

  // `?invoice=<id>` / `?deliveryNote=<id>` open that document's preview once it is in the
  // viewer's own (authorized) list, like `?quote=` above.
  useEffect(() => {
    if (search.invoice && invoices.some((invoice) => invoice.id === search.invoice)) {
      setPreviewTarget((current) =>
        current?.kind === "invoice" && current.id === search.invoice ? current : { kind: "invoice", id: search.invoice! },
      );
    }
  }, [search.invoice, invoices]);
  useEffect(() => {
    if (search.deliveryNote && deliveryNotes.some((note) => note.id === search.deliveryNote)) {
      setPreviewTarget((current) =>
        current?.kind === "deliveryNote" && current.id === search.deliveryNote
          ? current
          : { kind: "deliveryNote", id: search.deliveryNote! },
      );
    }
  }, [search.deliveryNote, deliveryNotes]);

  const quotePreview = useQuery(
    api.quotes.getQuoteDocumentPreview,
    previewTarget?.kind === "quote" ? { quoteId: previewTarget.id as never } : "skip",
  );
  const invoicePreview = useQuery(
    api.quotes.getInvoiceDocumentPreview,
    previewTarget?.kind === "invoice" ? { invoiceId: previewTarget.id as never } : "skip",
  );
  const deliveryNotePreview = useQuery(
    api.quotes.getDeliveryNoteDocumentPreview,
    previewTarget?.kind === "deliveryNote" ? { deliveryNoteId: previewTarget.id as never } : "skip",
  );
  const deliveryNoteExport = useQuery(
    api.quotes.getDeliveryNoteDocumentPreview,
    deliveryNoteExportId ? { deliveryNoteId: deliveryNoteExportId as never } : "skip",
  ) as QuoteDocumentData | undefined;
  const previewDocument = (
    previewTarget?.kind === "invoice"
      ? invoicePreview
      : previewTarget?.kind === "deliveryNote"
        ? deliveryNotePreview
        : quotePreview
  ) as QuoteDocumentData | undefined;

  useEffect(() => {
    if (!deliveryNoteExport || !deliveryNoteExportId) return;
    setDeliveryNoteExportId(null);
    downloadQuoteDocumentPdf(deliveryNoteExport).then(
      () =>
        toast.success("PDF downloaded", {
          description: `${deliveryNoteExport.number} was downloaded as a PDF.`,
        }),
      (error: unknown) =>
        toast.error("Export failed", {
          description: normalizeError(error, "Failed to export the delivery note.").message,
        }),
    );
  }, [deliveryNoteExport, deliveryNoteExportId]);

  if (!canView) {
    return <Card className="m-6 p-8 text-center">Access to Quotes is restricted.</Card>;
  }

  const canCreate = can("quotes", "create");
  const canEdit = can("quotes", "edit");
  const canDelete = can("quotes", "delete");

  const exportCurrentDocument = async () => {
    if (!previewDocument) {
      toast.error("Select a document first", {
        description: "Open a quote, invoice, or delivery note before exporting the PDF.",
      });
      return;
    }

    setIsExportingPdf(true);
    try {
      await downloadQuoteDocumentPdf(previewDocument);
      toast.success("PDF downloaded", {
        description: `${previewDocument.title} ${previewDocument.number} was downloaded as a PDF.`,
      });
    } catch (error) {
      toast.error("Export failed", {
        description: normalizeError(error, "Failed to export the PDF.").message,
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  async function runBulkAction(action: "archive" | "restore" | "delete" | "submit", ids: string[]) {
    if (bulkBusy || !ids.length) return;
    setBulkBusy(true);
    let affected = 0;
    const protectedNumbers: string[] = [];
    const skipped: Record<string, number> = {};
    try {
      for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        if (action === "submit") {
          const result = await submitQuotesForReview(batch);
          affected += result.submitted;
          for (const [reason, count] of Object.entries(result.skipped)) {
            skipped[reason] = (skipped[reason] ?? 0) + count;
          }
        } else if (action === "delete") {
          const result = await deleteQuotes(batch);
          affected += result.affected;
          protectedNumbers.push(...result.protectedQuotes.map((quote) => quote.quoteNumber));
        } else {
          affected += (await setQuotesArchived(batch, action === "archive")).affected;
        }
        setSelectedIds((current) => new Set([...current].filter((id) => !batch.includes(id))));
      }
      if (action === "submit") {
        const skippedText = describeSkippedSubmissions(skipped);
        (affected ? toast.success : toast.info)(
          affected
            ? `${affected} quote${affected === 1 ? "" : "s"} sent to your sales manager for approval`
            : "No quotes were sent for approval",
          { description: skippedText ? `Skipped: ${skippedText}.` : undefined },
        );
      } else {
        toast.success(
          `${affected} quote${affected === 1 ? "" : "s"} ${action === "archive" ? "archived" : action === "restore" ? "restored" : "deleted"}`,
          {
            description: protectedNumbers.length
              ? `Kept invoiced quotes: ${protectedNumbers.join(", ")}.`
              : undefined,
          },
        );
      }
      setBulkDeleting(false);
      setSelectionMode(false);
      setSelectedIds(new Set());
    } catch (error) {
      toast.error("Action could not be completed", {
        description: `${affected ? `${affected} quotes already processed. ` : ""}${normalizeError(error, "Please try again.").message}`,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  function changeSection(next: QuoteWorkspaceSection) {
    setPreviewTarget(null);
    setEmailTarget(null);
    void onSearchChange({ section: next });
  }

  return (
    <>
      <div className="mx-auto w-full max-w-[1400px] space-y-6 px-6 py-6">
        {salesperson !== ALL_SALESPEOPLE ? (
          // A remembered Salesperson filter must never silently hide documents (e.g. new reviews).
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
          >
            <span>
              Showing only <span className="font-semibold">{salesperson}</span>'s documents in every
              Quotes list, including Quote Reviews and Invoice Approvals.
            </span>
            <Button size="sm" variant="outline" className="h-7 bg-white" onClick={() => setSalesperson(ALL_SALESPEOPLE)}>
              Show everyone
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{pageTitle}</h1>
                {isReadOnly("quotes") ? <Badge variant="outline">Read-only</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {moduleView === "items"
                  ? `${pendingReviewCount} pending review${pendingReviewCount === 1 ? "" : "s"}`
                  : moduleView === "conversions"
                    ? `${conversionQueue.length} quote${conversionQueue.length === 1 ? "" : "s"} waiting to become invoices`
                  : isArchive
                    ? `${archivedQuotes.length} archived quotes`
                    : moduleView === "deliveryNotes"
                      ? `${deliveryNotes.length} delivery notes`
                      : moduleView === "sales" || view === "quotes"
                        ? [
                            `${quotes.length} quotes`,
                            `${formatCurrency(summary.totalValue)} total`,
                            `${formatCurrency(summary.linkedValue)} on deals`,
                            summary.unlinkedQuotes > 0
                              ? `${summary.unlinkedQuotes} without a deal`
                              : null,
                            `${formatCurrency(summary.liveValue)} live`,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : `${invoices.length} invoices · ${formatCurrency(summary.invoiceValue)} total invoiced`}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canReview && moduleView !== "sales" ? (
              <SearchSelect
                value={salesperson}
                onChange={setSalesperson}
                options={salespeople}
                placeholder="All salespeople"
                searchPlaceholder="Type a salesperson…"
                emptyText="No salesperson matches."
                clearLabel="All salespeople"
                clearValue={ALL_SALESPEOPLE}
                aria-label="Filter by salesperson"
                className="h-8 w-[200px]"
              />
            ) : null}
            {isArchive ? (
              <SortMenu
                options={ARCHIVED_QUOTE_SORT_OPTIONS}
                value={archiveSort}
                onChange={setArchiveSort}
              />
            ) : moduleView === "documents" && view === "quotes" ? (
              <>
                <Select
                  value={approvalFilter}
                  onValueChange={(value) => {
                    if (isQuoteApprovalFilter(value)) setApprovalFilter(value);
                  }}
                >
                  <SelectTrigger
                    className="h-8 w-[200px]"
                    aria-label="Filter quotes by approval"
                    data-testid="quote-approval-filter"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUOTE_APPROVAL_FILTERS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <SortMenu options={QUOTE_SORT_OPTIONS} value={quoteSort} onChange={setQuoteSort} />
              </>
            ) : moduleView === "documents" && view === "invoices" ? (
              <>
                {canReview ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isPaying || !selectedUnpaidInvoiceIds.length}
                    onClick={() => setPayingInvoiceIds(selectedUnpaidInvoiceIds)}
                  >
                    <ReceiptText className="mr-1 h-4 w-4" />
                    Mark paid ({selectedUnpaidInvoiceIds.length})
                  </Button>
                ) : null}
                <SortMenu
                  options={INVOICE_SORT_OPTIONS}
                  value={invoiceSort}
                  onChange={setInvoiceSort}
                />
              </>
            ) : moduleView === "deliveryNotes" ? (
              <SortMenu
                options={DELIVERY_NOTE_SORT_OPTIONS}
                value={deliveryNoteSort}
                onChange={setDeliveryNoteSort}
              />
            ) : null}
            {moduleView === "documents" && view === "quotes" && canEdit ? (
              <Button
                variant={selectionMode ? "secondary" : "outline"}
                size="sm"
                className="gap-1.5"
                aria-pressed={selectionMode}
                disabled={bulkBusy || (!selectionMode && !visibleQuotes.length)}
                onClick={() => {
                  setSelectionMode((current) => !current);
                  setSelectedIds(new Set());
                  setBulkDeleting(false);
                }}
              >
                {selectionMode ? (
                  <X className="h-3.5 w-3.5" />
                ) : (
                  <CheckSquare className="h-3.5 w-3.5" />
                )}
                {selectionMode ? "Cancel selection" : "Select Quotes"}
              </Button>
            ) : null}
            {moduleView === "documents" && !isArchive ? (
              <>
                <QuoteFromSettingsSheet
                  trigger={
                    <Button variant="outline" size="sm" className="gap-1.5">
                      <Settings2 className="h-3.5 w-3.5" /> From settings
                    </Button>
                  }
                  sessionName={session?.name ?? "Your name"}
                />
                <Button
                  variant={view === "invoices" ? "default" : "outline"}
                  size="sm"
                  className="gap-1.5"
                  onClick={() => changeSection("invoices")}
                >
                  <ReceiptText className="h-3.5 w-3.5" /> Invoice
                </Button>
                {view === "invoices" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => changeSection("quotes")}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Quotes
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => void exportCurrentDocument()}
                  disabled={!previewDocument || isExportingPdf}
                >
                  <Download className="h-3.5 w-3.5" />{" "}
                  {isExportingPdf ? "Exporting..." : "Export PDF"}
                </Button>
                {view === "quotes" ? (
                  <>
                    {canCreate ? <QuotePdfImportDialog onImport={importApprovedPdfQuote} /> : null}
                    <QuoteSheet
                      key={`create-${search.opportunity ?? "unlinked"}-${search.organization ?? "blank"}`}
                      mode="create"
                      organizationSuggestions={organizationSuggestions}
                      productOptions={productOptions}
                      opportunityOptions={opportunityOptions}
                      canSubmit={canCreate}
                      canManagePricing={canReview}
                      open={isCreateQuoteOpen}
                      onOpenChange={(open) => {
                        setIsCreateQuoteOpen(open);
                        if (!open && search.opportunity) {
                          void navigate({
                            search: {
                              section: "quotes",
                              quote: undefined,
                              opportunity: undefined,
                              organization: undefined,
                            },
                          });
                        }
                      }}
                      initialOrganization={search.organization}
                      initialSourceDealId={search.opportunity}
                      onSubmit={async (payload) => {
                        await createQuote(payload);
                        toast.success("Quote created", {
                          description: `${payload.organizationName.trim()} was saved to the Convex database.`,
                        });
                      }}
                      trigger={
                        <Button size="sm" className="gap-1.5" disabled={!canCreate} data-assistant-target="quotes-new">
                          <Plus className="h-3.5 w-3.5" /> New quote
                        </Button>
                      }
                    />
                  </>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-border">
          <button
            onClick={() => changeSection("quotes")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              moduleView === "documents" && !isArchive
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="h-3.5 w-3.5" /> Quotes
          </button>
          <button
            onClick={() => changeSection("archive")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${isArchive ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
          >
            <Archive className="h-3.5 w-3.5" /> Archive ({archivedQuotes.length})
          </button>
          {canReview ? (
            <button
              onClick={() => changeSection("items")}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
                moduleView === "items"
                  ? "border-primary font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5" /> Items
              {pendingReviewCount ? (
                <Badge className="ml-1 h-5 min-w-5 justify-center px-1.5 text-[10px]">
                  {pendingReviewCount}
                </Badge>
              ) : null}
            </button>
          ) : null}
          {canReview ? (
            <button
              onClick={() => changeSection("conversions")}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
                moduleView === "conversions"
                  ? "border-primary font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <ReceiptText className="h-3.5 w-3.5" /> Invoice approvals
              {conversionQueue.length ? (
                <Badge className="ml-1 h-5 min-w-5 justify-center px-1.5 text-[10px]">
                  {conversionQueue.length}
                </Badge>
              ) : null}
            </button>
          ) : null}
          <button
            onClick={() => changeSection("deliveryNotes")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              moduleView === "deliveryNotes"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5" /> Delivery Notes
          </button>
          <button
            onClick={() => changeSection("sales")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              moduleView === "sales"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Table2 className="h-3.5 w-3.5" /> Sales
          </button>
        </div>

        {moduleView === "documents" && view === "quotes" && selectionMode ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
            <span className="mr-2 text-sm font-medium">{selectedQuotes.length} selected</span>
            <Button
              size="sm"
              disabled={bulkBusy || !selectedQuotes.length}
              onClick={() =>
                void runBulkAction(
                  isArchive ? "restore" : "archive",
                  selectedQuotes.map((quote) => quote.id),
                )
              }
            >
              {isArchive ? (
                <RotateCcw className="mr-1 h-4 w-4" />
              ) : (
                <Archive className="mr-1 h-4 w-4" />
              )}
              {isArchive ? "Restore selected" : "Archive selected"}
            </Button>
            {!isArchive && !canReview ? (
              <Button
                size="sm"
                variant="outline"
                disabled={bulkBusy || !selectedQuotes.length}
                onClick={() =>
                  void runBulkAction(
                    "submit",
                    selectedQuotes.map((quote) => quote.id),
                  )
                }
              >
                <Send className="mr-1 h-4 w-4" />
                Send for approval
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={bulkBusy || !selectedQuotes.length}
                onClick={() => setBulkDeleting(true)}
              >
                <Trash2 className="mr-1 h-4 w-4" />
                Delete selected
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy || !selectedQuotes.length}
              onClick={() => setSelectedIds(new Set())}
            >
              Clear selection
            </Button>
            {bulkBusy ? (
              <span className="text-sm text-muted-foreground">Processing quotes?</span>
            ) : null}
          </div>
        ) : null}

        {moduleView === "items" ? (
          <QuoteReviewTable
            quotes={reviewQueue}
            onView={(quote) => {
              setPreviewTarget({ kind: "quote", id: quote.id });
              void navigate({ search: { section: "items", quote: quote.id } });
            }}
            onEdit={setEditingQuote}
            onApprove={(quote) => {
              setApprovingQuote(quote);
              setApprovalNote("");
            }}
            onReturn={(quote) => {
              setReturningQuote(quote);
              setReturnNote("");
            }}
          />
        ) : moduleView === "conversions" ? (
          <QuoteConversionQueue
            rows={conversionQueue.map((quote) => ({
              id: quote.id,
              quoteNumber: quote.quoteNumber,
              organization: quote.organization,
              total: quote.total,
              requestedAt: quote.requestedAt,
              requestedBy: quote.requestedBy,
              items: quote.items,
            }))}
            onView={(quoteId) => setPreviewTarget({ kind: "quote", id: quoteId })}
            onApprove={approveQuoteConversions}
            onReturn={returnQuoteConversion}
          />
        ) : moduleView === "sales" ? (
          <SalesModule canEdit={canEdit} />
        ) : moduleView === "deliveryNotes" ? (
          <DeliveryNotesTable
            deliveryNotes={sortedDeliveryNotes}
            exportingId={deliveryNoteExportId}
            onView={(deliveryNote) =>
              setPreviewTarget({ kind: "deliveryNote", id: deliveryNote.id })
            }
            onExport={(deliveryNote) => setDeliveryNoteExportId(deliveryNote.id)}
          />
        ) : view === "quotes" ? (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  {canEdit && selectionMode ? (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Select all quotes"
                        disabled={bulkBusy || !visibleQuotes.length}
                        checked={
                          selectedQuotes.length === visibleQuotes.length && visibleQuotes.length > 0
                            ? true
                            : selectedQuotes.length
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={(checked) =>
                          setSelectedIds(
                            selectAllQuotes(
                              visibleQuotes.map((quote) => quote.id),
                              checked === true,
                            ),
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>Quote</TableHead>
                  <TableHead>Organization</TableHead>
                  <TableHead>Products</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {!visibleQuotes.length ? (
                  <TableRow>
                    <TableCell
                      colSpan={canEdit && selectionMode ? 10 : 9}
                      className="py-10 text-center text-muted-foreground"
                    >
                      {isArchive
                        ? "No archived quotes yet."
                        : approvalFilter !== "all" && quotes.length
                          ? "No quotes match this approval filter."
                          : "No quotes yet."}
                    </TableCell>
                  </TableRow>
                ) : null}
                {visibleQuotes.map((quote) => (
                  <TableRow
                    key={quote.id}
                    data-state={selectedIds.has(quote.id) ? "selected" : undefined}
                  >
                    {canEdit && selectionMode ? (
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${quote.quoteNumber}`}
                          disabled={bulkBusy}
                          checked={selectedIds.has(quote.id)}
                          onCheckedChange={(checked) =>
                            setSelectedIds((current) =>
                              toggleQuoteSelection(current, quote.id, checked === true),
                            )
                          }
                        />
                      </TableCell>
                    ) : null}
                    <TableCell className="font-medium">
                      <div>
                        <RecordLink
                          kind="quote"
                          id={quote.id}
                          onOpen={() => {
                            setPreviewTarget({ kind: "quote", id: quote.id });
                            void onSearchChange({ section, quote: quote.id });
                          }}
                        >
                          {quote.quoteNumber}
                        </RecordLink>
                      </div>
                      {quote.legacyQuoteNumber ? (
                        <div className="text-[11px] font-normal text-muted-foreground">
                          Legacy #{quote.legacyQuoteNumber}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <div>{quote.organization}</div>
                      {quote.opportunityLinked ? null : canEdit && !quote.archivedAt ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-1 h-6 border-amber-300 px-2 text-[11px] text-amber-700"
                          onClick={() =>
                            setLinkingQuote({
                              id: quote.id,
                              quoteNumber: quote.quoteNumber,
                              organization: quote.organization,
                              sourceDealId: null,
                            })
                          }
                        >
                          Create Deal for Quote
                        </Button>
                      ) : (
                        <Badge
                          variant="outline"
                          className="mt-1 border-amber-300 text-[10px] text-amber-700"
                          title="Not linked to a deal, so Forecast does not count it."
                        >
                          No deal
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <QuoteProductBadges items={quote.items} />
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{quote.date}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusTone(quote.status)}`}
                        >
                          {quote.status}
                        </span>
                        <ReviewBadge status={quote.reviewStatus} />
                        {quote.conversionStatus === "pending" ? (
                          <Badge className="bg-violet-100 text-[10px] text-violet-700 hover:bg-violet-100">
                            Awaiting invoice approval
                          </Badge>
                        ) : quote.conversionStatus === "returned" ? (
                          <Badge
                            variant="outline"
                            className="border-amber-300 text-[10px] text-amber-700"
                            title={quote.conversionNote ?? undefined}
                          >
                            Invoice request returned
                          </Badge>
                        ) : null}
                        {quote.conversionStatus === "returned" && quote.conversionNote ? (
                          <span
                            className="max-w-52 truncate text-[11px] text-muted-foreground"
                            title={quote.conversionNote}
                          >
                            {quote.conversionNote}
                          </span>
                        ) : null}
                        {quote.reviewNote ? (
                          <span
                            className="max-w-52 truncate text-[11px] text-muted-foreground"
                            title={quote.reviewNote}
                          >
                            {quote.reviewNote}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{quote.lines}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(quote.total)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {quote.owner}
                      {isArchive && quote.archivedAt ? (
                        <div className="text-xs text-muted-foreground">
                          Archived {new Date(quote.archivedAt).toLocaleString()}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <QuoteActionsMenu
                        quote={quote}
                        canEdit={canEdit}
                        canDelete={canDelete && !quote.hasInvoice}
                        busy={bulkBusy}
                        onArchiveOrRestore={() =>
                          void runBulkAction(isArchive ? "restore" : "archive", [quote.id])
                        }
                        canSubmitForReview={!canReview}
                        onView={() => {
                          setPreviewTarget({ kind: "quote", id: quote.id });
                          void onSearchChange({ section, quote: quote.id });
                        }}
                        onSend={() =>
                          setEmailTarget({
                            kind: "quote",
                            id: quote.id,
                            number: quote.quoteNumber,
                            organization: quote.organization,
                          })
                        }
                        onEdit={() => setEditingQuote(quote)}
                        onSubmitForReview={() => {
                          void submitQuoteForReview(quote.id)
                            .then(() =>
                              toast.success("Sent for review", {
                                description: `${quote.organization} is now locked until a manager responds.`,
                              }),
                            )
                            .catch((error) =>
                              toast.error("Review submission failed", {
                                description: normalizeError(error, "Failed to submit quote.")
                                  .message,
                              }),
                            );
                        }}
                        onConvert={() => setConvertingQuote(quote)}
                        onLinkOpportunity={() =>
                          setLinkingQuote({
                            id: quote.id,
                            quoteNumber: quote.quoteNumber,
                            organization: quote.organization,
                            sourceDealId: quote.sourceDealId ? String(quote.sourceDealId) : null,
                          })
                        }
                        onDelete={() => setDeletingQuote(quote)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  {canReview ? (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Select all unpaid invoices"
                        checked={
                          unpaidInvoiceIds.length > 0 &&
                          unpaidInvoiceIds.every((id) => selectedInvoiceIds.has(id))
                        }
                        disabled={!unpaidInvoiceIds.length || isPaying}
                        onCheckedChange={(checked) =>
                          setSelectedInvoiceIds(
                            checked === true ? new Set(unpaidInvoiceIds) : new Set(),
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead>Invoice</TableHead>
                  <TableHead>Organization</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedInvoices.map((invoice) => (
                  <TableRow key={invoice.id}>
                    {canReview ? (
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${invoice.invoiceNumber}`}
                          disabled={
                            isPaying || invoice.status === "Paid" || invoice.status === "Cancelled"
                          }
                          checked={selectedInvoiceIds.has(invoice.id)}
                          onCheckedChange={(checked) =>
                            setSelectedInvoiceIds((current) => {
                              const next = new Set(current);
                              if (checked === true) next.add(invoice.id);
                              else next.delete(invoice.id);
                              return next;
                            })
                          }
                        />
                      </TableCell>
                    ) : null}
                    <TableCell className="font-medium uppercase">
                      <RecordLink
                        kind="invoice"
                        id={invoice.id}
                        onOpen={() => setPreviewTarget({ kind: "invoice", id: invoice.id })}
                      >
                        {invoice.invoiceNumber}
                      </RecordLink>
                    </TableCell>
                    <TableCell>{invoice.organization}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{invoice.date}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusTone(invoice.status)}`}
                      >
                        {invoiceStatusLabel(invoice.status)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">{invoice.lines}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(invoice.total)}
                    </TableCell>
                    <TableCell className="text-right text-emerald-700">
                      {invoice.amountPaid ? formatCurrency(invoice.amountPaid) : "-"}
                    </TableCell>
                    <TableCell className={`text-right ${invoice.balanceDue ? "text-amber-700" : "text-muted-foreground"}`}>
                      {invoice.status === "Cancelled" ? "-" : formatCurrency(invoice.balanceDue)}
                    </TableCell>
                    <TableCell className="text-sm">{invoice.owner}</TableCell>
                    <TableCell>
                      <InvoiceActionsMenu
                        invoice={invoice}
                        canSend={canEdit}
                        onView={() => setPreviewTarget({ kind: "invoice", id: invoice.id })}
                        onSend={() =>
                          setEmailTarget({
                            kind: "invoice",
                            id: invoice.id,
                            number: invoice.invoiceNumber,
                            organization: invoice.organization,
                            proforma: invoice.status !== "Paid",
                          })
                        }
                        canMarkPaid={canReview}
                        onMarkPaid={() => setPayingInvoiceIds([invoice.id])}
                        onStatement={() => setStatementInvoice({ id: invoice.id, organization: invoice.organization })}
                        canManage={canManageInvoices}
                        onManage={(action) => setManagedInvoice({ invoice, action })}
                        onDeliveryNote={() => {
                          if (invoice.deliveryNoteId) {
                            setPreviewTarget({
                              kind: "deliveryNote",
                              id: invoice.deliveryNoteId,
                            });
                          } else {
                            setDeliveryInvoice(invoice);
                          }
                        }}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

        <QuoteSheet
          key={editingQuote?.id ?? "edit-quote"}
          mode="edit"
          open={!!editingQuote}
          quote={editingQuote}
          organizationSuggestions={organizationSuggestions}
          productOptions={productOptions}
          opportunityOptions={opportunityOptions}
          canSubmit={canEdit}
          canManagePricing={canReview}
          onOpenChange={(open) => {
            if (!open) {
              setEditingQuote(null);
            }
          }}
          onSubmit={async (payload) => {
            if (!editingQuote) {
              return;
            }
            const result = await updateQuote({
              quoteId: editingQuote.id,
              ...payload,
            });
            toast.success(
              result.submittedForReview ? "Quote updated and sent for approval" : "Quote updated",
              {
                description: result.submittedForReview
                  ? `${payload.organizationName.trim()} is locked until a Sales Manager approves the revised quote.`
                  : `${payload.organizationName.trim()} was updated.`,
              },
            );
            setEditingQuote(null);
          }}
        />

        <Dialog
          open={!!previewTarget}
          onOpenChange={(open) => {
            if (!open) {
              setPreviewTarget(null);
              if (onPreviewClose) {
                onPreviewClose();
              } else {
                void navigate({
                  search: { section, quote: undefined },
                });
              }
            }
          }}
        >
          <DialogContent
            closeVariant="prominent"
            className="max-h-[95vh] overflow-y-auto border-none bg-transparent p-0 shadow-none sm:max-w-[1040px]"
          >
            <DialogHeader className="sr-only">
              <DialogTitle>Document preview</DialogTitle>
              <DialogDescription>
                Preview the selected quote, invoice, or delivery note.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 pb-6">
              {/* Export sits on the left so it never overlaps the dialog's top-right close button. */}
              <div className="flex justify-start gap-2 px-2">
                <Button
                  variant="outline"
                  className="gap-1.5 bg-white"
                  onClick={() => void exportCurrentDocument()}
                  disabled={!previewDocument || isExportingPdf}
                >
                  <Download className="h-3.5 w-3.5" />{" "}
                  {isExportingPdf ? "Exporting..." : "Export PDF"}
                </Button>
                {previewTarget?.kind === "deliveryNote" && canManageInvoices ? (
                  <Button
                    variant="outline"
                    className="gap-1.5 bg-white"
                    onClick={() => setEditingDeliveryNoteId(previewTarget.id)}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit items
                  </Button>
                ) : null}
              </div>
              {previewDocument ? (
                <div>
                  <QuoteDocumentPreview document={previewDocument} />
                </div>
              ) : (
                <Card className="p-10 text-center text-sm text-muted-foreground">
                  Loading document preview...
                </Card>
              )}
            </div>
          </DialogContent>
        </Dialog>

        <InvoiceManagerDialogs
          invoice={managedInvoice?.invoice ?? null}
          action={managedInvoice?.action ?? null}
          onClose={() => setManagedInvoice(null)}
        />
        <DeliveryNoteItemsDialog
          deliveryNoteId={editingDeliveryNoteId}
          onClose={() => setEditingDeliveryNoteId(null)}
        />
        <CustomerStatementDialog invoice={statementInvoice} onClose={() => setStatementInvoice(null)} />

        <QuoteEmailDialog
          target={emailTarget}
          open={!!emailTarget}
          onOpenChange={(open) => {
            if (!open) {
              setEmailTarget(null);
            }
          }}
        />

        <QuoteOpportunityDialog
          quote={linkingQuote}
          opportunityOptions={opportunityOptions}
          onClose={() => setLinkingQuote(null)}
          onSave={async (target, choice) => {
            try {
              await linkQuoteOpportunity(target.id, choice);
              setLinkingQuote(null);
              toast.success(
                "createNew" in choice
                  ? "Deal created for quote"
                  : choice.sourceDealId
                    ? "Quote linked to deal"
                    : "Quote unlinked from deal",
                { description: `${target.quoteNumber} · ${target.organization}` },
              );
            } catch (error) {
              toast.error("Could not save the deal", {
                description: normalizeError(error, "Failed to link the quote to a deal.").message,
              });
            }
          }}
        />

        <AlertDialog
          open={!!payingInvoiceIds}
          onOpenChange={(open) => {
            if (!open && !isPaying) setPayingInvoiceIds(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Mark {payingInvoiceIds?.length === 1 ? "this invoice" : `${payingInvoiceIds?.length ?? 0} invoices`} as paid?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This records the remaining balance as paid today, turns the proforma invoice into an
                invoice, and closes the deal at 100%. For a part payment use Record payment instead.
                A Sales Manager then generates the delivery note from the invoice.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPaying}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={isPaying}
                onClick={(event) => {
                  event.preventDefault();
                  if (payingInvoiceIds) void payInvoices(payingInvoiceIds);
                }}
              >
                {isPaying ? "Marking paid..." : "Mark paid"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={!!convertingQuote}
          onOpenChange={(open) => {
            if (!open) setConvertingQuote(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {canReview ? "Create the invoice now?" : "Send for invoice approval?"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {canReview
                  ? "This creates an approved, unpaid invoice from the quote and moves its deal to 80%. Stock is deducted and the delivery note is created when the invoice is marked paid."
                  : "Your sales manager will be asked to approve this quote as an invoice. Once approved, the invoice appears under Invoices and the deal moves to 80%."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (!convertingQuote) return;
                  const quote = convertingQuote;
                  setConvertingQuote(null);
                  void convertQuoteToInvoice(quote.id)
                    .then((result) => {
                      if (result.status === "requested") {
                        toast.success("Sent for invoice approval", {
                          description: `${quote.quoteNumber} is waiting for your sales manager.`,
                        });
                        return;
                      }
                      toast.success("Invoice created", {
                        description: `${quote.quoteNumber} is now an approved invoice. Mark it paid once payment arrives.`,
                      });
                      void onSearchChange({ section: "invoices" });
                    })
                    .catch((error) => {
                      toast.error("Conversion failed", {
                        description: normalizeError(error, "Failed to convert the quote.").message,
                      });
                    });
                }}
              >
                {canReview ? "Create invoice" : "Send for approval"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Dialog
          open={!!approvingQuote}
          onOpenChange={(open) => {
            if (!open) {
              setApprovingQuote(null);
              setApprovalNote("");
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Approve quote</DialogTitle>
              <DialogDescription>
                Approval unlocks this revision for customer email and invoice conversion.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="quote-approval-note">Approval note (optional)</Label>
              <Textarea
                id="quote-approval-note"
                value={approvalNote}
                onChange={(event) => setApprovalNote(event.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="Add a note for the salesperson..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setApprovingQuote(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!approvingQuote) return;
                  const quote = approvingQuote;
                  void approveQuoteReview(quote.id, approvalNote.trim() || undefined)
                    .then(() => {
                      toast.success("Quote approved", {
                        description: `${quote.organization} can now be sent or converted.`,
                      });
                      setApprovingQuote(null);
                      setApprovalNote("");
                    })
                    .catch((error) =>
                      toast.error("Approval failed", {
                        description: normalizeError(error, "Failed to approve quote.").message,
                      }),
                    );
                }}
              >
                Approve quote
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog
          open={!!returningQuote}
          onOpenChange={(open) => {
            if (!open) {
              setReturningQuote(null);
              setReturnNote("");
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Return quote for changes</DialogTitle>
              <DialogDescription>
                Tell {returningQuote?.owner ?? "the salesperson"} what must be updated before they
                resubmit the quote.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="quote-return-note">Review note</Label>
              <Textarea
                id="quote-return-note"
                value={returnNote}
                onChange={(event) => setReturnNote(event.target.value)}
                placeholder="Explain the required changes..."
                maxLength={1000}
                rows={5}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReturningQuote(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (!returningQuote || !returnNote.trim()) return;
                  const quote = returningQuote;
                  void returnQuoteForChanges(quote.id, returnNote)
                    .then(() => {
                      toast.success("Quote returned", {
                        description: `${quote.owner} can now revise and resubmit it.`,
                      });
                      setReturningQuote(null);
                      setReturnNote("");
                    })
                    .catch((error) =>
                      toast.error("Return failed", {
                        description: normalizeError(error, "Failed to return quote.").message,
                      }),
                    );
                }}
                disabled={!returnNote.trim()}
              >
                Return for changes
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <AlertDialog
          open={!!deliveryInvoice}
          onOpenChange={(open) => {
            if (!open) setDeliveryInvoice(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Generate delivery note?</AlertDialogTitle>
              <AlertDialogDescription>
                This creates the delivery note with every invoiced item and deducts them from tracked
                product stock. For a partial delivery, edit the note afterwards and untick the items
                not delivered; their stock is returned.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  if (!deliveryInvoice) return;
                  const invoice = deliveryInvoice;
                  setDeliveryInvoice(null);
                  void generateDeliveryNote(invoice.id)
                    .then((result) => {
                      toast.success(
                        result.alreadyGenerated
                          ? "Delivery note already generated"
                          : "Delivery note generated",
                        {
                          description: result.alreadyGenerated
                            ? "No additional stock was deducted."
                            : `${result.deductedUnits} tracked stock unit${result.deductedUnits === 1 ? "" : "s"} deducted.`,
                        },
                      );
                      setPreviewTarget({ kind: "deliveryNote", id: result.id });
                    })
                    .catch((error) => {
                      toast.error("Delivery note failed", {
                        description: normalizeError(error, "Failed to generate the delivery note.")
                          .message,
                      });
                    });
                }}
              >
                Generate and deduct stock
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={bulkDeleting}
          onOpenChange={(open) => {
            if (!bulkBusy) setBulkDeleting(open);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {deletableQuotes.length} selected quotes?</AlertDialogTitle>
              <AlertDialogDescription>
                These quotes will be permanently deleted. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="max-h-48 overflow-y-auto text-sm">
              {deletableQuotes.length ? (
                <p>Delete: {deletableQuotes.map((quote) => quote.quoteNumber).join(", ")}</p>
              ) : null}
              {protectedQuotes.length ? (
                <p className="mt-2">
                  Protected because they have invoices:{" "}
                  {protectedQuotes.map((quote) => quote.quoteNumber).join(", ")}. You can archive
                  them instead.
                </p>
              ) : null}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={bulkBusy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={bulkBusy || !deletableQuotes.length}
                onClick={(event) => {
                  event.preventDefault();
                  void runBulkAction(
                    "delete",
                    selectedQuotes.map((quote) => quote.id),
                  );
                }}
              >
                Delete {deletableQuotes.length} quotes
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={!!deletingQuote}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingQuote(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete quote?</AlertDialogTitle>
              <AlertDialogDescription>
                {deletingQuote
                  ? `${deletingQuote.quoteNumber} for ${deletingQuote.organization} will be permanently deleted. This cannot be undone.`
                  : "This quote will be permanently deleted. This cannot be undone."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (!deletingQuote) {
                    return;
                  }

                  void deleteQuote(deletingQuote.id)
                    .then(() => {
                      toast.success("Quote deleted", {
                        description: `${deletingQuote.organization} was removed.`,
                      });
                      setDeletingQuote(null);
                    })
                    .catch((error) => {
                      toast.error("Delete failed", {
                        description: normalizeError(error, "Failed to delete quote.").message,
                      });
                    });
                }}
              >
                Delete quote
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </>
  );
}

function QuoteReviewTable({
  quotes,
  onView,
  onEdit,
  onApprove,
  onReturn,
}: {
  quotes: QuoteRow[];
  onView: (quote: QuoteRow) => void;
  onEdit: (quote: QuoteRow) => void;
  onApprove: (quote: QuoteRow) => void;
  onReturn: (quote: QuoteRow) => void;
}) {
  const [filter, setFilter] = useState<"pending_review" | "approved" | "changes_requested">(
    "pending_review",
  );
  const visibleQuotes = quotes.filter((quote) => quote.reviewStatus === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["pending_review", "Pending"],
            ["approved", "Approved"],
            ["changes_requested", "Returned"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "default" : "outline"}
            onClick={() => setFilter(value)}
          >
            {label} ({quotes.filter((quote) => quote.reviewStatus === value).length})
          </Button>
        ))}
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Quote</TableHead>
              <TableHead>Organization</TableHead>
              <TableHead>Salesperson</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="w-64">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleQuotes.length ? (
              visibleQuotes.map((quote) => (
                <TableRow key={quote.id}>
                  <TableCell className="font-medium">{quote.quoteNumber}</TableCell>
                  <TableCell>{quote.organization}</TableCell>
                  <TableCell>{quote.owner}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {quote.reviewSubmittedAt
                      ? new Date(quote.reviewSubmittedAt).toLocaleString()
                      : "—"}
                  </TableCell>
                  <TableCell>
                    <ReviewBadge status={quote.reviewStatus} />
                  </TableCell>
                  <TableCell className="text-right font-medium">
                    {formatCurrency(quote.total)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => onView(quote)}>
                        View
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onEdit(quote)}
                        disabled={quote.reviewStatus !== "pending_review"}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => onApprove(quote)}
                        disabled={quote.reviewStatus !== "pending_review"}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onReturn(quote)}
                        disabled={quote.reviewStatus !== "pending_review"}
                      >
                        Return
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                  No{" "}
                  {filter === "pending_review"
                    ? "pending"
                    : filter === "approved"
                      ? "approved"
                      : "returned"}{" "}
                  quote reviews.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

function ReviewBadge({ status }: { status: string }) {
  const label =
    status === "pending_review"
      ? "Pending review"
      : status === "changes_requested"
        ? "Changes requested"
        : status === "approved"
          ? "Approved"
          : "Draft";
  const className =
    status === "approved"
      ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
      : status === "changes_requested"
        ? "bg-amber-100 text-amber-700 hover:bg-amber-100"
        : status === "pending_review"
          ? "bg-blue-100 text-blue-700 hover:bg-blue-100"
          : "";
  return (
    <Badge variant={className ? "default" : "outline"} className={className}>
      {label}
    </Badge>
  );
}

function QuoteFromSettingsSheet({
  trigger,
  sessionName,
}: {
  trigger: ReactNode;
  sessionName: string;
}) {
  const senderSettings = useQuery(api.quotes.getMySenderSettings, {});
  const updateSenderSettings = useMutation(api.quotes.updateMySenderSettings);
  const [open, setOpen] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [representative, setRepresentative] = useState("");
  const [website, setWebsite] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const defaults = {
    companyName: senderSettings?.companyName ?? "",
    representative: senderSettings?.representative ?? sessionName,
    website: senderSettings?.website ?? "",
  };

  const resetForm = () => {
    setCompanyName(defaults.companyName);
    setRepresentative(defaults.representative);
    setWebsite(defaults.website);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      resetForm();
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateSenderSettings({
        companyName,
        representative,
        website,
      });
      toast.success("From settings saved", {
        description: "Your quote and invoice sender details were updated.",
      });
      setOpen(false);
    } catch (error) {
      toast.error("Save failed", {
        description: normalizeError(error, "Failed to save your sender settings.").message,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent className="overflow-y-auto sm:max-w-[520px]">
        <SheetHeader>
          <div className="text-xs font-semibold uppercase text-muted-foreground">Quotes module</div>
          <SheetTitle className="text-xl font-semibold">From settings</SheetTitle>
          <SheetDescription>
            Set the sender details shown in the From section of your quotes and invoices.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-8 space-y-5">
          <div className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
            These values are saved per user. Your quotes and invoices will use your own sender
            profile.
          </div>

          <div className="space-y-2">
            <Label htmlFor="quote-from-company-name">Company name</Label>
            <Input
              id="quote-from-company-name"
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="Your Company (Pty) Ltd"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="quote-from-representative">Your name</Label>
            <Input
              id="quote-from-representative"
              value={representative}
              onChange={(event) => setRepresentative(event.target.value)}
              placeholder={sessionName}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="quote-from-website">Company site</Label>
            <Input
              id="quote-from-website"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              placeholder="https://example.com"
            />
          </div>
        </div>

        <div className="mt-8 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {senderSettings?.updatedAt
              ? `Last updated ${new Date(senderSettings.updatedAt).toLocaleString()}`
              : "Using defaults until you save changes."}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={resetForm} disabled={isSaving}>
              Reset
            </Button>
            <Button onClick={() => void handleSave()} disabled={isSaving}>
              {isSaving ? "Saving..." : "Save settings"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DeliveryNotesTable({
  deliveryNotes,
  exportingId,
  onView,
  onExport,
}: {
  deliveryNotes: DeliveryNoteRow[];
  exportingId: string | null;
  onView: (deliveryNote: DeliveryNoteRow) => void;
  onExport: (deliveryNote: DeliveryNoteRow) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Delivery note</TableHead>
            <TableHead>Invoice</TableHead>
            <TableHead>Organization</TableHead>
            <TableHead>Date</TableHead>
            <TableHead className="text-right">Lines</TableHead>
            <TableHead>Owner</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {deliveryNotes.length ? (
            deliveryNotes.map((deliveryNote) => (
              <TableRow key={deliveryNote.id}>
                <TableCell className="font-medium">{deliveryNote.deliveryNoteNumber}</TableCell>
                <TableCell>{deliveryNote.invoiceNumber}</TableCell>
                <TableCell>{deliveryNote.organization}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{deliveryNote.date}</TableCell>
                <TableCell className="text-right">{deliveryNote.lines}</TableCell>
                <TableCell className="text-sm">{deliveryNote.owner}</TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuLabel>{deliveryNote.organization}</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => onView(deliveryNote)}>
                        <Eye className="h-4 w-4" /> View
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => onExport(deliveryNote)}
                        disabled={exportingId === deliveryNote.id}
                      >
                        <Download className="h-4 w-4" />
                        {exportingId === deliveryNote.id ? "Preparing PDF..." : "Export PDF"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                No delivery notes yet. A Sales Manager generates one from a paid invoice (Invoices → … → Generate delivery note).
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </Card>
  );
}

function QuoteActionsMenu({
  quote,
  canEdit,
  canDelete,
  canSubmitForReview,
  onView,
  onSend,
  onEdit,
  onSubmitForReview,
  onConvert,
  onLinkOpportunity,
  onDelete,
  onArchiveOrRestore,
  busy,
}: {
  quote: QuoteRow;
  canEdit: boolean;
  canDelete: boolean;
  canSubmitForReview: boolean;
  onView: () => void;
  onSend: () => void;
  onEdit: () => void;
  onSubmitForReview: () => void;
  onConvert: () => void;
  onLinkOpportunity: () => void;
  onDelete: () => void;
  onArchiveOrRestore: () => void;
  busy: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel>{quote.organization}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onView}>
          <Eye className="h-4 w-4" />
          View
        </DropdownMenuItem>
        {!quote.archivedAt ? (
          <>
            <DropdownMenuItem onClick={onSend} disabled={!canEdit || !quote.isApproved}>
              <Mail className="h-4 w-4" />
              Send
            </DropdownMenuItem>
            {canSubmitForReview &&
            (quote.reviewStatus === "draft" || quote.reviewStatus === "changes_requested") ? (
              <DropdownMenuItem onClick={onSubmitForReview} disabled={!canEdit}>
                <Send className="h-4 w-4" />
                Send for Review
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onClick={onEdit}
              disabled={
                !canEdit ||
                quote.reviewStatus === "pending_review" ||
                Boolean(quote.convertedInvoiceId)
              }
            >
              <Pencil className="h-4 w-4" />
              Edit quote
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onLinkOpportunity} disabled={!canEdit}>
              <Link2 className="h-4 w-4" />
              {quote.opportunityLinked ? "Change deal" : "Create Deal for Quote"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={onConvert}
              disabled={!canEdit || !quote.isApproved || quote.conversionStatus === "pending"}
            >
              <ReceiptText className="h-4 w-4" />
              {quote.conversionStatus === "pending"
                ? "Waiting for invoice approval"
                : "Convert to invoice"}
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem onClick={onArchiveOrRestore} disabled={!canEdit || busy}>
          {quote.archivedAt ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          {quote.archivedAt ? "Restore quote" : "Archive quote"}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onDelete}
          disabled={!canDelete || busy}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
          Delete quote
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InvoiceActionsMenu({
  invoice,
  canSend,
  onView,
  onSend,
  onMarkPaid,
  onDeliveryNote,
  canMarkPaid,
  canManage,
  onManage,
  onStatement,
}: {
  invoice: InvoiceRow;
  canSend: boolean;
  canMarkPaid: boolean;
  onView: () => void;
  onSend: () => void;
  onMarkPaid: () => void;
  /** Sales Manager/Admin (same people who record payments): the organization's customer statement. */
  onStatement: () => void;
  onDeliveryNote: () => void;
  canManage: boolean;
  onManage: (action: InvoiceManagerAction) => void;
}) {
  // Delivery notes, shipping details and revert apply once money has come in.
  const paid = invoice.status === "Paid" || invoice.status === "Partially Paid";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>{invoice.organization}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onView}>
          <Eye className="h-4 w-4" />
          View
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onSend} disabled={!canSend}>
          <Mail className="h-4 w-4" />
          Send
        </DropdownMenuItem>
        {canMarkPaid && invoice.status !== "Paid" && invoice.status !== "Cancelled" ? (
          <>
            <DropdownMenuItem onClick={() => onManage("payment")}>
              <Wallet className="h-4 w-4" />
              Record payment
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onMarkPaid}>
              <ReceiptText className="h-4 w-4" />
              Mark as paid (full balance)
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem
          onClick={onDeliveryNote}
          // Anyone may view an existing note; only a Sales Manager generates one.
          disabled={!paid || (invoice.deliveryNoteId ? false : !canManage)}
        >
          <PackageCheck className="h-4 w-4" />
          {invoice.deliveryNoteId ? "View delivery note" : "Generate delivery note"}
        </DropdownMenuItem>
        {canMarkPaid ? (
          <DropdownMenuItem onClick={onStatement}>
            <ScrollText className="h-4 w-4" />
            Statement
          </DropdownMenuItem>
        ) : null}
        {canManage ? (
          <>
            <DropdownMenuSeparator />
            {paid ? (
              <>
                <DropdownMenuItem onClick={() => onManage("shipping")}>
                  <Truck className="h-4 w-4" />
                  Ship via / tracking
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onManage("revert")}>
                  <Undo2 className="h-4 w-4" />
                  Revert to proforma
                </DropdownMenuItem>
              </>
            ) : invoice.status !== "Cancelled" ? (
              // Unpaid proforma: back to an approved quote, deal 80% -> 50%.
              <DropdownMenuItem onClick={() => onManage("revertToQuote")}>
                <Undo2 className="h-4 w-4" />
                Revert to quote
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onManage("delete")}
            >
              <Trash2 className="h-4 w-4" />
              Delete invoice
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Saved quote lines as editable draft lines, keeping each line's stored unit price.
function draftLinesFromQuote(quote?: QuoteRow | null): DraftLineItem[] {
  return (
    quote?.items?.map((item) => ({
      productId: item.productId,
      qty: item.quantity,
      unitPrice: item.unitPriceZar,
    })) ?? []
  );
}

function QuoteSheet({
  mode,
  quote,
  organizationSuggestions,
  productOptions,
  opportunityOptions,
  canSubmit,
  canManagePricing,
  onSubmit,
  trigger,
  open: controlledOpen,
  onOpenChange,
  initialOrganization,
  initialSourceDealId,
}: {
  mode: "create" | "edit";
  quote?: QuoteRow | null;
  organizationSuggestions: OrganizationSuggestion[];
  productOptions: ProductOption[];
  opportunityOptions: OpportunityOption[];
  canSubmit: boolean;
  canManagePricing: boolean;
  onSubmit: (payload: {
    organizationName: string;
    sourceDealId?: string | null;
    status?: string;
    items: { productId: string; quantity: number; unitPriceZar?: number }[];
    taxRatePercent?: number;
    shippingZar?: number;
    adjustments?: DraftAdjustment[];
    allocation?: QuoteAllocationPayload;
  }) => Promise<void>;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialOrganization?: string;
  initialSourceDealId?: string;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [organization, setOrganization] = useState(quote?.organization ?? initialOrganization ?? "");
  const [sourceDealId, setSourceDealId] = useState(
    quote?.sourceDealId ? String(quote.sourceDealId) : (initialSourceDealId ?? "none"),
  );
  const [status, setStatus] = useState<string>(quote?.status ?? "Draft");
  // Managers/Admins: who the quote is for (a team member id, or "webshop"). "" = default.
  const [allocation, setAllocation] = useState(() => initialAllocation(quote));
  const assignableOwners = useAssignableOwners(canManagePricing);
  const [items, setItems] = useState<DraftLineItem[]>(() => draftLinesFromQuote(quote));
  const [selectedProduct, setSelectedProduct] = useState("");
  const [qtyInput, setQtyInput] = useState("1");
  const qtyInputRef = useRef<HTMLInputElement>(null);
  // Optional: only narrows the Add product list. Never required.
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES);
  const [priceInput, setPriceInput] = useState("");
  const priceInputRef = useRef<HTMLInputElement>(null);
  // The line being corrected with the pencil: its original product and the draft values.
  const [editingLine, setEditingLine] = useState<{
    originalProductId: string;
    productId: string;
    qty: string;
    price: string;
  } | null>(null);
  const [taxRate, setTaxRate] = useState(String(quote?.taxRatePercent ?? 15));
  const [shippingAmount, setShippingAmount] = useState(String(quote?.shippingZar ?? 0));
  const [adjustments, setAdjustments] = useState<DraftAdjustment[]>(() => quote?.adjustments ?? []);
  const [adjustmentLabel, setAdjustmentLabel] = useState("");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentMode, setAdjustmentMode] = useState<"percent" | "amount">("percent");

  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  const selectedOrganization = useMemo(
    () =>
      organizationSuggestions.find(
        (option) => option.name.toLowerCase() === organization.trim().toLowerCase(),
      ) ?? null,
    [organizationSuggestions, organization],
  );

  // A line's product, or the name/price saved on the quote when that product was deleted or
  // retired from the catalogue, so such lines still show and can be removed.
  const lineProduct = (productId: string) => {
    const product = productOptions.find((entry) => entry.id === productId);
    if (product) return { name: product.name, price: product.price, missing: false };
    const saved = quote?.items?.find((item) => item.productId === productId);
    return saved ? { name: saved.productName, price: saved.unitPriceZar, missing: true } : null;
  };

  // "Customised App" products have no catalog price: the salesperson types it on the line.
  const isNegotiatedProduct = (productId: string) =>
    isNegotiatedPriceCategory(productOptions.find((entry) => entry.id === productId)?.category);
  const linePrice = (item: DraftLineItem) =>
    isNegotiatedProduct(item.productId) ? (item.unitPrice ?? 0) : (lineProduct(item.productId)?.price ?? 0);

  const categoryOptions = useMemo(
    () =>
      [
        ...new Set(
          productOptions
            .map((product) => product.category?.trim() ?? "")
            .filter((category) => category.length > 0),
        ),
      ].sort((left, right) => left.localeCompare(right)),
    [productOptions],
  );
  const filteredProductOptions = useMemo(
    () =>
      categoryFilter === ALL_CATEGORIES
        ? productOptions
        : productOptions.filter((product) => product.category?.trim() === categoryFilter),
    [productOptions, categoryFilter],
  );
  const selectedNeedsPrice = Boolean(selectedProduct) && isNegotiatedProduct(selectedProduct);
  const canAddLine =
    Boolean(selectedProduct) &&
    Number.parseInt(qtyInput, 10) > 0 &&
    (!selectedNeedsPrice || parsePriceInput(priceInput) !== null);

  const totalLines = items.length;
  const lineSubtotal = items.reduce((sum, item) => sum + linePrice(item) * item.qty, 0);
  // Percentage discounts follow the product subtotal (same rounding as the server).
  const resolvedAdjustments = resolveDiscountAmounts(lineSubtotal, adjustments);
  const discounts = roundMoney(
    resolvedAdjustments
      .filter((adjustment) => adjustment.kind === "discount")
      .reduce((sum, adjustment) => sum + adjustment.amountZar, 0),
  );
  const subtotal = Math.max(roundMoney(lineSubtotal - discounts), 0);
  const parsedTaxRate = Number(taxRate) || 0;
  const parsedShipping = Math.max(Number(shippingAmount) || 0, 0);
  const tax = roundMoney(subtotal * (parsedTaxRate / 100));
  const quoteTotal = roundMoney(subtotal + tax + parsedShipping);

  const resetFromQuote = () => {
    setOrganization(quote?.organization ?? initialOrganization ?? "");
    setSourceDealId(
      quote?.sourceDealId ? String(quote.sourceDealId) : (initialSourceDealId ?? "none"),
    );
    setStatus(quote?.status ?? "Draft");
    setAllocation(initialAllocation(quote));
    setItems(draftLinesFromQuote(quote));
    setSelectedProduct("");
    setQtyInput("1");
    setPriceInput("");
    setCategoryFilter(ALL_CATEGORIES);
    setEditingLine(null);
    setTaxRate(String(quote?.taxRatePercent ?? 15));
    setShippingAmount(String(quote?.shippingZar ?? 0));
    setAdjustments(quote?.adjustments ?? []);
    setAdjustmentLabel("");
    setAdjustmentAmount("");
    setAdjustmentMode("percent");
  };

  // Lines not saved yet: closing the sheet with X asks before discarding them.
  const hasUnsavedLines =
    mode === "create"
      ? items.length > 0
      : JSON.stringify(items) !== JSON.stringify(draftLinesFromQuote(quote));

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && hasUnsavedLines && !window.confirm("Close this quote? The products you added will not be saved.")) {
      return;
    }
    setOpen(nextOpen);
    if (nextOpen) {
      resetFromQuote();
    }
  };

  const handleAddLine = () => {
    const parsedQty = Number.parseInt(qtyInput, 10);
    if (!selectedProduct || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      return;
    }
    const unitPrice = selectedNeedsPrice ? parsePriceInput(priceInput) : undefined;
    if (unitPrice === null) {
      priceInputRef.current?.focus();
      return;
    }
    const priceField = unitPrice !== undefined ? { unitPrice } : {};

    setItems((current) => {
      const existing = current.find((entry) => entry.productId === selectedProduct);
      if (existing) {
        // Same product again: quantities merge; a newly typed negotiated price replaces the old one.
        return current.map((entry) =>
          entry.productId === selectedProduct ? { ...entry, qty: entry.qty + parsedQty, ...priceField } : entry,
        );
      }
      return [...current, { productId: selectedProduct, qty: parsedQty, ...priceField }];
    });
    setSelectedProduct("");
    setQtyInput("1");
    setPriceInput("");
    // Straight on to the next product with the keyboard.
    window.setTimeout(() => document.getElementById("quote-add-product")?.focus(), 0);
  };

  const handleRemoveLine = (productId: string) => {
    setItems((current) => current.filter((entry) => entry.productId !== productId));
    if (editingLine?.originalProductId === productId) setEditingLine(null);
  };

  const startEditLine = (item: DraftLineItem) =>
    setEditingLine({
      originalProductId: item.productId,
      productId: item.productId,
      qty: String(item.qty),
      price: item.unitPrice !== undefined ? String(item.unitPrice) : "",
    });

  const cancelEditLine = () => setEditingLine(null);

  // Saves a corrected line; moving it to a product already on the quote merges the two lines.
  const saveEditLine = () => {
    if (!editingLine) return;
    const qty = Number.parseInt(editingLine.qty, 10);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Enter a quantity of 1 or more.");
      return;
    }
    const { originalProductId, productId } = editingLine;
    let unitPrice: number | undefined;
    if (isNegotiatedProduct(productId)) {
      const parsed = parsePriceInput(editingLine.price);
      if (parsed === null) {
        toast.error("Enter the negotiated price (more than R0).");
        return;
      }
      unitPrice = parsed;
    }
    const priceField = unitPrice !== undefined ? { unitPrice } : {};
    setItems((current) => {
      const others = current.filter((entry) => entry.productId !== originalProductId);
      const index = current.findIndex((entry) => entry.productId === originalProductId);
      const duplicate = others.find((entry) => entry.productId === productId);
      if (duplicate) {
        return others.map((entry) =>
          entry.productId === productId ? { ...entry, qty: entry.qty + qty, ...priceField } : entry,
        );
      }
      const next = [...others];
      next.splice(index < 0 ? next.length : index, 0, { productId, qty, ...priceField });
      return next;
    });
    setEditingLine(null);
  };

  const adjustmentValue = Number(adjustmentAmount);
  const adjustmentValueValid =
    Number.isFinite(adjustmentValue) &&
    adjustmentValue > 0 &&
    (adjustmentMode === "amount" || adjustmentValue <= 100);
  const canAddAdjustment =
    adjustmentValueValid && (adjustmentMode === "percent" || Boolean(adjustmentLabel.trim()));

  const handleAddAdjustment = () => {
    if (!canAddAdjustment) return;
    const value = Math.round(adjustmentValue * 100) / 100;
    const percentLabel = `${value.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}%`;
    setAdjustments((current) => [
      ...current,
      adjustmentMode === "percent"
        ? {
            id: `adjustment-${Date.now()}-${current.length}`,
            label: adjustmentLabel.trim() || `Less ${percentLabel}`,
            kind: "discount",
            amountZar: roundMoney(lineSubtotal * (value / 100)),
            percent: value,
          }
        : {
            id: `adjustment-${Date.now()}-${current.length}`,
            label: adjustmentLabel.trim(),
            kind: "discount",
            amountZar: value,
          },
    ]);
    setAdjustmentLabel("");
    setAdjustmentAmount("");
  };

  const defaultAllocation = assignableOwners.find((owner) => owner.isCurrentUser)?.id ?? "";
  const allocationValue = allocation || defaultAllocation;
  const allocationOptions = [
    ...assignableOwners.map((owner) => ({
      value: owner.id,
      label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
    })),
    // An existing quote whose owner is no longer an active team member still shows its owner.
    ...(allocation && allocation !== WEB_SHOP_ALLOCATION && !assignableOwners.some((owner) => owner.id === allocation)
      ? [{ value: allocation, label: quote?.owner ?? "Current owner" }]
      : []),
    { value: WEB_SHOP_ALLOCATION, label: "Web Shop" },
  ];
  // Only send an allocation the user actually changed, so legacy owners are left untouched.
  const allocationPayload =
    canManagePricing && allocationValue && allocationValue !== initialAllocation(quote)
      ? allocationValue === WEB_SHOP_ALLOCATION
        ? ({ kind: "webshop" } as const)
        : ({ kind: "user", userId: allocationValue } as const)
      : undefined;

  const handleSave = async () => {
    try {
      await onSubmit({
        organizationName: organization.trim(),
        sourceDealId: sourceDealId === "none" ? null : sourceDealId,
        status,
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.qty,
          ...(isNegotiatedProduct(item.productId) && item.unitPrice !== undefined
            ? { unitPriceZar: item.unitPrice }
            : {}),
        })),
        ...(canManagePricing
          ? {
              taxRatePercent: parsedTaxRate,
              shippingZar: parsedShipping,
              adjustments: resolvedAdjustments,
            }
          : {}),
        ...(allocationPayload ? { allocation: allocationPayload } : {}),
      });
      if (mode === "create") {
        setOpen(false);
        resetFromQuote();
      }
    } catch (error) {
      toast.error(mode === "create" ? "Create failed" : "Update failed", {
        description: normalizeError(
          error,
          mode === "create" ? "Failed to create quote." : "Failed to update quote.",
        ).message,
      });
      throw error;
    }
  };

  const content = (
    <SheetContent
      className="overflow-y-auto sm:max-w-[620px]"
      onEscapeKeyDown={(event) => {
        // Escape while a line is being edited cancels that edit, not the whole quote.
        if (editingLine) {
          event.preventDefault();
          cancelEditLine();
        }
      }}
    >
      <SheetHeader>
        <div className="text-xs font-semibold uppercase text-muted-foreground">Quote</div>
        <SheetTitle className="text-xl font-semibold">
          {mode === "create" ? "New quote" : "Edit quote"}
        </SheetTitle>
        <SheetDescription>
          {formatCurrency(quoteTotal)} · {totalLines} line(s)
        </SheetDescription>
      </SheetHeader>

      <div className={`mt-8 grid gap-4 ${canManagePricing ? "grid-cols-2" : "grid-cols-1"}`}>
        <div className="space-y-2">
          <Label htmlFor="quote-organization">Organization</Label>
          <Input
            id="quote-organization"
            value={organization}
            onChange={(event) => setOrganization(event.target.value)}
            placeholder="Type a new organization or select an existing one"
            list="quote-organization-options"
          />
          <datalist id="quote-organization-options">
            {organizationSuggestions.map((option) => (
              <option key={option.id} value={option.name} />
            ))}
          </datalist>
        </div>
        <div className="space-y-2">
          <Label htmlFor="quote-opportunity">Opportunity</Label>
          <Select value={sourceDealId} onValueChange={setSourceDealId}>
            <SelectTrigger id="quote-opportunity">
              <SelectValue placeholder="Select an opportunity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not linked</SelectItem>
              {opportunityOptions.map((opportunity) => (
                <SelectItem key={String(opportunity.id)} value={String(opportunity.id)}>
                  {opportunity.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canManagePricing ? (
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {quoteStatuses.map((quoteStatus) => (
                  <SelectItem key={quoteStatus} value={quoteStatus}>
                    {quoteStatus}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {canManagePricing ? (
          <div className="space-y-2">
            <Label htmlFor="quote-allocated-to">Allocated to</Label>
            <Select value={allocationValue} onValueChange={setAllocation}>
              <SelectTrigger id="quote-allocated-to">
                <SelectValue placeholder="Select a team member" />
              </SelectTrigger>
              <SelectContent>
                {allocationOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      {selectedOrganization ? (
        <div className="mt-3 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          Existing organization: {selectedOrganization.name}
          {selectedOrganization.contactName ? ` · contact ${selectedOrganization.contactName}` : ""}
        </div>
      ) : null}

      <div className="mt-8">
        <Label>Line items</Label>

        {items.length > 0 ? (
          <Table className="mt-3 text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit</TableHead>
                <TableHead className="text-right">Line</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const product = lineProduct(item.productId);
                if (!product) {
                  return null;
                }

                if (editingLine?.originalProductId === item.productId) {
                  const draftProduct = productOptions.find((entry) => entry.id === editingLine.productId) ?? product;
                  const draftQty = Number.parseInt(editingLine.qty, 10);
                  const draftNegotiated = isNegotiatedProduct(editingLine.productId);
                  const draftPrice = draftNegotiated ? (parsePriceInput(editingLine.price) ?? 0) : draftProduct.price;
                  return (
                    <TableRow
                      key={item.productId}
                      className="bg-muted/40"
                      onKeyDown={(event) => {
                        // Enter saves and Escape cancels this line only; neither reaches the sheet.
                        if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelEditLine();
                        }
                      }}
                    >
                      <TableCell className="min-w-[180px]">
                        <SearchSelect
                          value={editingLine.productId}
                          onChange={(productId) =>
                            setEditingLine((current) => (current ? { ...current, productId } : current))
                          }
                          options={productOptions.map((entry) => ({ value: entry.id, label: entry.name }))}
                          placeholder="Search for a product"
                          searchPlaceholder="Type a product name…"
                          emptyText="No product matches."
                          aria-label="Line product"
                          className="w-full"
                          modal
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min="1"
                          autoFocus
                          aria-label="Line quantity"
                          className="ml-auto h-8 w-20 text-right"
                          value={editingLine.qty}
                          onChange={(event) =>
                            setEditingLine((current) => (current ? { ...current, qty: event.target.value } : current))
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              saveEditLine();
                            }
                          }}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        {draftNegotiated ? (
                          <Input
                            type="number"
                            min="0.01"
                            step="0.01"
                            aria-label="Negotiated unit price"
                            placeholder="Price"
                            className="ml-auto h-8 w-24 text-right"
                            value={editingLine.price}
                            onChange={(event) =>
                              setEditingLine((current) => (current ? { ...current, price: event.target.value } : current))
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                saveEditLine();
                              }
                            }}
                          />
                        ) : (
                          formatCurrency(draftProduct.price)
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(draftPrice * (Number.isFinite(draftQty) ? draftQty : 0))}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-emerald-600"
                            aria-label="Save line"
                            onClick={saveEditLine}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label="Cancel edit"
                            onClick={cancelEditLine}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                }

                return (
                  <TableRow key={item.productId}>
                    <TableCell className="max-w-[240px] truncate font-medium" title={product.name}>
                      {product.name}
                      {product.missing ? (
                        <span className="block text-xs font-normal text-muted-foreground">
                          No longer in the product list
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">{item.qty}</TableCell>
                    <TableCell className="text-right">{formatCurrency(linePrice(item))}</TableCell>
                    <TableCell className="text-right font-medium">
                      {formatCurrency(linePrice(item) * item.qty)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={`Edit ${product.name}`}
                          title="Edit this line"
                          disabled={editingLine !== null}
                          onClick={() => startEditLine(item)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={`Remove ${product.name}`}
                          onClick={() => handleRemoveLine(item.productId)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : null}

        <Card className="mt-6 space-y-4 border p-4 shadow-sm">
          {/* minmax(0, 1fr): a long product name is cut short with "…" instead of pushing Qty off the card. */}
          <div className="grid gap-3 md:grid-cols-[150px_minmax(0,1fr)_110px]">
            {/* Optional category filter: only narrows the product list, never a required step. */}
            <div className="min-w-0 space-y-2">
              <Label>Category</Label>
              <Select
                value={categoryFilter}
                onValueChange={(value) => {
                  setCategoryFilter(value);
                  if (
                    value !== ALL_CATEGORIES &&
                    selectedProduct &&
                    productOptions.find((product) => product.id === selectedProduct)?.category?.trim() !== value
                  ) {
                    setSelectedProduct("");
                  }
                }}
              >
                <SelectTrigger aria-label="Filter products by category">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_CATEGORIES}>All categories</SelectItem>
                  {categoryOptions.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="quote-add-product">Add product</Label>
              {/* Type to search the catalogue (modal so it works inside the sheet). */}
              <SearchSelect
                id="quote-add-product"
                value={selectedProduct}
                onChange={setSelectedProduct}
                options={filteredProductOptions.map((product) => ({ value: product.id, label: product.name }))}
                placeholder="Search for a product"
                searchPlaceholder="Type a product name…"
                emptyText="No product matches."
                aria-label="Add product"
                className="w-full"
                modal
                onSelected={() => {
                  // Product chosen: go to Qty (1 selected) so Enter adds the line.
                  qtyInputRef.current?.focus();
                  qtyInputRef.current?.select();
                }}
              />
            </div>
            <div className="space-y-2">
              <Label>Qty</Label>
              <Input
                ref={qtyInputRef}
                type="number"
                min="1"
                placeholder="1"
                value={qtyInput}
                onChange={(event) => setQtyInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    // Negotiated product without a price yet: go to Price instead of adding.
                    if (selectedNeedsPrice && parsePriceInput(priceInput) === null) {
                      priceInputRef.current?.focus();
                      return;
                    }
                    handleAddLine();
                  }
                }}
              />
            </div>
          </div>
          {selectedNeedsPrice ? (
            <div className="max-w-60 space-y-2">
              <Label htmlFor="quote-negotiated-price">Price (R), negotiated</Label>
              <Input
                id="quote-negotiated-price"
                ref={priceInputRef}
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Enter the agreed unit price"
                value={priceInput}
                onChange={(event) => setPriceInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    handleAddLine();
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                This product has no fixed price. The price you enter is used on this quote only.
              </p>
            </div>
          ) : null}
          <Button
            type="button"
            size="sm"
            onClick={handleAddLine}
            className="gap-1"
            disabled={!canAddLine}
            title={
              !selectedProduct
                ? "Choose a product first"
                : selectedNeedsPrice && parsePriceInput(priceInput) === null
                  ? "Enter the negotiated price"
                  : "Enter a quantity of 1 or more"
            }
          >
            <Plus className="h-3.5 w-3.5" /> Add line
          </Button>
        </Card>

        {canManagePricing ? (
          <Card className="mt-6 space-y-4 border p-4 shadow-sm">
            <div>
              <div className="font-medium">Shipping, discounts, and tax</div>
              <p className="text-xs text-muted-foreground">
                Discounts reduce the taxable product subtotal. Shipping is added after tax.
              </p>
            </div>
            <div className="max-w-48 space-y-2">
              <Label htmlFor="quote-shipping">Shipping / delivery</Label>
              <Input
                id="quote-shipping"
                type="number"
                min="0"
                step="0.01"
                value={shippingAmount}
                onChange={(event) => setShippingAmount(event.target.value)}
                placeholder="0.00"
              />
            </div>
            {adjustments.length ? (
              <div className="space-y-2">
                {resolvedAdjustments.map((adjustment) => (
                  <div
                    key={adjustment.id}
                    className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                  >
                    <Badge variant="outline">Discount</Badge>
                    <span className="min-w-0 flex-1 truncate">{adjustment.label}</span>
                    {adjustment.percent !== undefined ? (
                      <span className="text-muted-foreground">
                        {adjustment.percent.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}%
                      </span>
                    ) : null}
                    <span className="font-medium">−{formatCurrency(adjustment.amountZar)}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() =>
                        setAdjustments((current) =>
                          current.filter((entry) => entry.id !== adjustment.id),
                        )
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_140px_auto]">
              <Input
                value={adjustmentLabel}
                onChange={(event) => setAdjustmentLabel(event.target.value)}
                placeholder={adjustmentMode === "percent" ? "Description (optional)" : "Discount description"}
              />
              <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Discount type">
                {(["percent", "amount"] as const).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    size="sm"
                    variant={adjustmentMode === mode ? "secondary" : "ghost"}
                    className="h-8 px-3"
                    aria-pressed={adjustmentMode === mode}
                    title={mode === "percent" ? "Percentage of the product subtotal" : "Fixed Rand amount"}
                    onClick={() => setAdjustmentMode(mode)}
                  >
                    {mode === "percent" ? "%" : "R"}
                  </Button>
                ))}
              </div>
              <Input
                type="number"
                min="0.01"
                max={adjustmentMode === "percent" ? "100" : undefined}
                step="0.01"
                value={adjustmentAmount}
                onChange={(event) => setAdjustmentAmount(event.target.value)}
                placeholder={adjustmentMode === "percent" ? "Percent" : "Amount (R)"}
              />
              <Button variant="outline" onClick={handleAddAdjustment} disabled={!canAddAdjustment}>
                Add discount
              </Button>
            </div>
            {adjustmentMode === "percent" && adjustmentValueValid ? (
              <p className="text-xs text-muted-foreground">
                {formatCurrency(roundMoney(lineSubtotal * (adjustmentValue / 100)))} off the products now; it
                recalculates when lines or quantities change.
              </p>
            ) : null}
            <div className="max-w-48 space-y-2">
              <Label htmlFor="quote-tax-rate">Tax rate (%)</Label>
              <Input
                id="quote-tax-rate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={taxRate}
                onChange={(event) => setTaxRate(event.target.value)}
              />
            </div>
          </Card>
        ) : null}

        <div className="mt-6 ml-auto max-w-sm space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Products</span>
            <span>{formatCurrency(lineSubtotal)}</span>
          </div>
          {discounts ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Discounts</span>
              <span>−{formatCurrency(discounts)}</span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span className="text-muted-foreground">Tax ({parsedTaxRate}%)</span>
            <span>{formatCurrency(tax)}</span>
          </div>
          {parsedShipping ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Shipping</span>
              <span>{formatCurrency(parsedShipping)}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t pt-2 text-lg font-bold">
            <span>Quote total</span>
            <span>{formatCurrency(quoteTotal)}</span>
          </div>
        </div>
      </div>

      <div className="mt-8 flex items-center gap-3">
        <Button onClick={() => void handleSave()} disabled={!canSubmit}>
          {mode === "create" ? "Save quote" : "Save changes"}
        </Button>
      </div>
    </SheetContent>
  );

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      {content}
    </Sheet>
  );
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof ConvexError) {
    return new Error(String(error.data));
  }
  if (error instanceof Error && error.message) {
    return error;
  }
  return new Error(fallbackMessage);
}

// One badge per distinct product on the quote, in line order.
function QuoteProductBadges({ items }: { items: { productId: string; productName: string }[] }) {
  const products = [...new Map(items.map((item) => [item.productId, item.productName])).entries()];
  if (!products.length) return <span className="text-sm text-muted-foreground">-</span>;
  return (
    <div className="flex max-w-64 flex-col items-start gap-1">
      {products.map(([productId, name]) => (
        <Badge key={productId} variant="secondary" className="whitespace-normal text-left">
          {name}
        </Badge>
      ))}
    </div>
  );
}
