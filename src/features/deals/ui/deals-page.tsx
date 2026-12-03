import { useEffect, useMemo, useState } from "react";
import { RecordLink } from "@/components/record-link";
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  CheckSquare,
  Download,
  FileText,
  Handshake,
  LayoutGrid,
  ListChecks,
  PhoneCall,
  Loader2,
  Mail,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  UserX,
  X,
  BadgeCheck,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CUSTOMER_APPROVAL } from "@/features/deals/application/bulk-update-deals";
import { ArchiveScopeToggle, type ArchiveScope } from "@/components/archive-scope-toggle";
import { archiveSummary } from "../../../../convex/recordArchive.lib";
import { ImportDataButton } from "@/components/import-data-button";
import { NoAccess } from "@/components/no-access";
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
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/core/utils/money";
import { dealImportColumns } from "@/features/deals/application/deal-spreadsheet";
import {
  resolveDealQuoteAction,
  type DealQuoteLink,
  viewLinkedDocumentsLabel,
} from "@/features/deals/application/deal-quote-links";
import { allDealViewColumns } from "@/features/deals/application/deal-views";
import { DEAL_SORT_OPTIONS } from "@/features/deals/application/deal-sort";
import { SortMenu } from "@/components/sort-menu";
import type { DealFilter } from "@/features/deals/application/filter-deals";
import {
  DEAL_CLASSIFICATIONS,
  dealStageLabel,
  type Deal,
  type DealStage,
  type DealStatus,
} from "@/features/deals/domain/deal";
import {
  exportDealsFile,
  type DealExportFormat,
} from "@/features/deals/infrastructure/export-deals-file";
import { DealFormDialog } from "@/features/deals/ui/deal-form-dialog";
import { LeadBulkActivityDialog } from "@/features/leads/ui/lead-bulk-activity-dialog";
import { DealDetailSheet } from "@/features/deals/ui/deal-detail-sheet";
import { LeadTaskAction } from "@/features/tasks/ui";
import { DealQuotePickerDialog } from "@/features/deals/ui/deal-quote-picker-dialog";
import { DealViewsBar } from "@/features/deals/ui/deal-views-bar";
import { dealStatusBadgeClass, dealTableColumns } from "@/features/deals/ui/deal-table-columns";
import { DealsFilterPopover } from "@/features/deals/ui/deals-filter-popover";
import { useDealViewsWorkspace } from "@/features/deals/ui/use-deal-views-workspace";
import {
  useDealById,
  useDealsPage,
  useSelectableDealIds,
} from "@/features/deals/ui/use-deals-page";
import { useLinkedDealQuotes } from "@/features/deals/ui/use-linked-deal-quotes";
import {
  getDealsQuoteSearch,
  toDealsQuoteSearch,
} from "@/features/deals/application/deal-workspace-navigation";
import { QuotePreviewDialog } from "@/features/quotes/ui/quote-preview-dialog";
import { QuotesWorkspace } from "@/features/quotes/ui/quotes-workspace";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useSession } from "@/lib/use-session";
import { Route as DealsRoute } from "@/routes/deals";
import { toast } from "sonner";
import { useAddRecordTag, useRecordTagOptions } from "@/features/dropdown-options/ui/record-tag-select";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";
import { readableErrorMessage, showArchiveErrorToast } from "@/lib/archive-error-toast";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { useAssignableOwners } from "@/hooks/use-assignable-owners";
import { bulkUpdateSummary } from "../../../../convex/bulkUpdate.lib";
import { DEAL_BULK_STATUSES, DEAL_BULK_UPDATE_LABELS } from "../../../../convex/dealBulkUpdate.lib";
import { LOSS_REASONS } from "../../../../convex/lossReasons.lib";

// Radix selects cannot hold "", so clearing the loss reason uses a sentinel.
const NO_LOSS_REASON = "__none__";
import { kanbanColumnClassName, useKanbanDrag } from "@/components/kanban-drag";
import {
  canDropDealOnStage,
  dealKanbanColumn,
  isManualStageChoice,
  isManualStatusChoice,
} from "@/features/deals/domain/deal";

export function DealsPage() {
  const navigate = useNavigate({ from: "/deals" });
  const search = DealsRoute.useSearch();
  const { can, session } = useSession();
  const canView = can("deals");
  const canCreate = can("deals", "create");
  const canEdit = can("deals", "edit");
  const canDelete = can("deals", "delete");
  const canExport = can("deals", "export");
  const canViewQuotes = can("quotes");
  const isQuotesSection = search.section === "quotes";
  const deepLinkedDeal = useDealById(search.deal, canView);
  const linkedDealQuotes = useLinkedDealQuotes(canViewQuotes);
  const dealViewsWorkspace = useDealViewsWorkspace(canView);
  const {
    filters,
    searchText,
    displayMode: view,
    visibleColumns,
    sort,
    addedPeriod,
  } = dealViewsWorkspace.activeConfiguration;
  const debouncedSearch = useDebouncedValue(searchText);
  const [archiveScope, setArchiveScope] = useState<ArchiveScope>("active");
  const {
    overview,
    dealStages,
    dealStatuses,
    createDeal,
    updateDeal,
    updateStage,
    updateStatus,
    bulkUpdateClassification,
    deleteDeal,
    deleteDeals,
    setDealsArchived,
    bulkUpdateFields,
    archiveLinkedLeads,
    importDeals,
    logDealActivity,
    recordDealWhatsAppContact,
    bulkLogDealActivity,
  } = useDealsPage(canView, filters, debouncedSearch, archiveScope, sort, addedPeriod);
  const [isBulkActivityOpen, setIsBulkActivityOpen] = useState(false);
  const selectableDeals = useSelectableDealIds(
    canView && (canEdit || canDelete),
    filters,
    debouncedSearch,
    archiveScope,
    addedPeriod,
  );
  const [pendingArchiveAction, setPendingArchiveAction] = useState<
    "archive" | "restore" | "linked-leads" | null
  >(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isFieldUpdateOpen, setIsFieldUpdateOpen] = useState(false);
  const [emailDealIds, setEmailDealIds] = useState<string[]>([]);
  const assignableOwners = useAssignableOwners(canEdit && isFieldUpdateOpen);
  const assignableOwnersKey = assignableOwners.map((owner) => `${owner.id}:${owner.fullName}`).join("|");
  // Memoized: the shared dialog resets its form when the field list identity changes.
  const leadSourceOptions = useDropdownOptions("leadSource", isFieldUpdateOpen);
  const lossReasonOptions = useDropdownOptions("lossReason", isFieldUpdateOpen);
  const tagOptions = useRecordTagOptions(isFieldUpdateOpen);
  const addTag = useAddRecordTag();
  const bulkUpdateFieldDefs = useMemo<BulkUpdateFieldDef[]>(() => [
    {
      key: "owner",
      label: DEAL_BULK_UPDATE_LABELS.owner,
      type: "select",
      options: assignableOwners.map((owner) => ({
        value: owner.id,
        label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
      })),
    },
    {
      key: "status",
      label: DEAL_BULK_UPDATE_LABELS.status,
      type: "select",
      options: DEAL_BULK_STATUSES.map((status) => ({ value: status, label: status })),
    },
    { key: "closeDate", label: DEAL_BULK_UPDATE_LABELS.closeDate, type: "date", allowEmpty: true },
    leadSourceOptions?.length
      ? {
          key: "leadSource",
          label: DEAL_BULK_UPDATE_LABELS.leadSource,
          type: "select",
          options: leadSourceOptions.map((source) => ({ value: source, label: source })),
        }
      : { key: "leadSource", label: DEAL_BULK_UPDATE_LABELS.leadSource, type: "text", placeholder: "For example: Website" },
    {
      key: "lossReason",
      label: DEAL_BULK_UPDATE_LABELS.lossReason,
      type: "select",
      options: [
        { value: NO_LOSS_REASON, label: "No reason (clear)" },
        ...(lossReasonOptions ?? LOSS_REASONS).map((reason) => ({ value: reason, label: reason })),
      ],
    },
    {
      key: "tag",
      label: DEAL_BULK_UPDATE_LABELS.tag,
      type: "combobox",
      placeholder: "Choose or type a tag",
      allowEmpty: true,
      choices: tagOptions ?? [],
      onCreate: addTag,
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [assignableOwnersKey, leadSourceOptions?.join("|"), lossReasonOptions?.join("|"), tagOptions?.join("|")]);
  const displayedColumns = dealTableColumns.filter((column) => visibleColumns.includes(column.key));
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedDealIds, setSelectedDealIds] = useState<Set<string>>(() => new Set());
  // Kanban cards are grouped client-side so a dragged deal shows in its new stage right away.
  const kanbanDeals = overview.stages.flatMap((stage) => stage.deals);
  const boardDrag = useKanbanDrag<(typeof kanbanDeals)[number], string>({
    enabled: canEdit && archiveScope === "active" && !selectionMode,
    getId: (deal) => deal.id,
    getColumn: (deal) => dealKanbanColumn(deal),
    canDrop: canDropDealOnStage,
    onMove: async (deal, stage) => {
      try {
        await updateStage(deal.id, stage as (typeof dealStages)[number]);
        toast.success("Stage updated", { description: `${deal.name} is now in ${stage}.` });
      } catch (error) {
        toast.error("Update failed", {
          description: error instanceof Error ? error.message : "Failed to update stage.",
        });
        throw error;
      }
    },
  });
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [pendingBulkClassification, setPendingBulkClassification] = useState<
    (typeof DEAL_CLASSIFICATIONS)[number] | null
  >(null);
  const [isUpdatingClassification, setIsUpdatingClassification] = useState(false);
  const [isCustomerApprovalOpen, setIsCustomerApprovalOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [deletingDeal, setDeletingDeal] = useState<Deal | null>(null);
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);
  const [quotePickerDeal, setQuotePickerDeal] = useState<Deal | null>(null);
  const [previewQuoteId, setPreviewQuoteId] = useState<string | null>(null);

  const allDealsSelected =
    overview.deals.length > 0 && overview.deals.every((deal) => selectedDealIds.has(deal.id));

  useEffect(() => {
    setIsCreateOpen(!isQuotesSection && search.create === "1");
  }, [isQuotesSection, search.create]);

  useEffect(() => {
    if (!isQuotesSection) return;
    setSelectedDeal(null);
    setEditingDeal(null);
    setDeletingDeal(null);
    setQuotePickerDeal(null);
    setIsBulkDeleteOpen(false);
    setPendingBulkClassification(null);
  }, [isQuotesSection]);

  // ?status=<status> (dashboard cards): show All Deals, active scope, filtered to that status only.
  useEffect(() => {
    if (isQuotesSection || !search.status) return;
    if (dealViewsWorkspace.activeViewId !== null) {
      dealViewsWorkspace.activateView(null);
      return;
    }
    dealViewsWorkspace.updateActiveConfiguration({
      filters: [{ column: "status", value: search.status }],
      searchText: "",
      addedPeriod: "any",
    });
    setArchiveScope("active");
    void navigate({ search: (current) => ({ ...current, status: undefined }), replace: true });
  }, [dealViewsWorkspace, isQuotesSection, navigate, search.status]);

  useEffect(() => {
    if (!isQuotesSection && search.deal && deepLinkedDeal) setSelectedDeal(deepLinkedDeal);
  }, [deepLinkedDeal, isQuotesSection, search.deal]);

  useEffect(() => {
    cancelSelection();
    setSelectedDeal(null);
    setEditingDeal(null);
    setDeletingDeal(null);
  }, [dealViewsWorkspace.activeViewId, archiveScope]);

  async function runArchiveAction() {
    const action = pendingArchiveAction;
    const dealIds = Array.from(selectedDealIds);
    if (!action || !dealIds.length) return;
    setIsArchiving(true);
    try {
      if (action === "linked-leads") {
        const result = await archiveLinkedLeads(dealIds);
        toast.success("Linked leads archived", {
          description: result.linked
            ? `${result.linked} linked lead${result.linked === 1 ? "" : "s"}: ${archiveSummary(result, true)}`
            : "None of the selected deals has a linked lead.",
        });
      } else {
        const archived = action === "archive";
        const result = await setDealsArchived(dealIds, archived);
        toast.success(archived ? "Deals archived" : "Deals restored", {
          description: archiveSummary(result, archived),
        });
      }
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, {
        archived: action !== "restore",
        fallback: "Failed to update the selected deals.",
      });
    } finally {
      setIsArchiving(false);
      setPendingArchiveAction(null);
    }
  }

  useEffect(() => {
    if (!selectedDeal) return;
    const refreshedDeal = overview.deals.find((deal) => deal.id === selectedDeal.id);
    if (refreshedDeal && refreshedDeal !== selectedDeal) setSelectedDeal(refreshedDeal);
  }, [overview.deals, selectedDeal]);

  function handleCreateDialogChange(open: boolean) {
    setIsCreateOpen(open);
    void navigate({
      search: (current) => ({
        ...current,
        create: open ? "1" : undefined,
      }),
      replace: true,
    });
  }

  function openCreateDialog() {
    handleCreateDialogChange(true);
  }

  function startSelection() {
    setSelectionMode(true);
    setSelectedDealIds(new Set());
    setSelectedDeal(null);
  }

  function handleFiltersChange(nextFilters: DealFilter[]) {
    dealViewsWorkspace.updateActiveConfiguration({ filters: nextFilters });
    cancelSelection();
    setSelectedDeal(null);
  }

  function handleSearchChange(value: string) {
    dealViewsWorkspace.updateActiveConfiguration({ searchText: value });
    cancelSelection();
    setSelectedDeal(null);
  }

  function cancelSelection() {
    setSelectionMode(false);
    setSelectedDealIds(new Set());
    setIsBulkDeleteOpen(false);
    setPendingBulkClassification(null);
  }

  function toggleDealSelection(dealId: string) {
    setSelectedDealIds((current) => {
      const next = new Set(current);
      if (next.has(dealId)) {
        next.delete(dealId);
      } else {
        next.add(dealId);
      }
      return next;
    });
  }

  function handleExport(format: DealExportFormat) {
    try {
      exportDealsFile(overview.deals, format);
      toast.success(`Deals exported as ${format === "xlsx" ? "Excel" : "CSV"}.`);
    } catch (error) {
      toast.error("Export failed", {
        description: error instanceof Error ? error.message : "Could not export deals.",
      });
    }
  }

  function openQuote(quote: DealQuoteLink) {
    setQuotePickerDeal(null);
    if (quote.canEdit === false) {
      // Quotes the viewer cannot edit are not in their Quotes workspace; preview them in place.
      setPreviewQuoteId(quote.id);
      return;
    }
    void navigate({
      // With a deal drawer open, closing the quote preview brings the user back to it.
      search: toDealsQuoteSearch({ section: "quotes", quote: quote.id }, selectedDeal?.id),
    });
  }

  function viewLinkedQuotes(deal: Deal) {
    const action = resolveDealQuoteAction(linkedDealQuotes.byDealId.get(deal.id) ?? []);
    if (action.kind === "direct") {
      openQuote(action.quote);
    } else if (action.kind === "choose") {
      setQuotePickerDeal(deal);
    }
  }

  if (!canView) {
    return <NoAccess moduleName="Deals" />;
  }
  if (isQuotesSection && !canViewQuotes) {
    return <NoAccess moduleName="Quotes" />;
  }

  const subpageNavigation = (
    <div className="mx-auto w-full max-w-[1400px] px-6 pt-6">
      <nav aria-label="Deals subpages" className="flex items-center gap-1 border-b border-border">
        <button
          type="button"
          aria-current={!isQuotesSection ? "page" : undefined}
          className={`border-b-2 px-3 py-2 text-sm ${!isQuotesSection ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
          onClick={() => void navigate({ search: {} })}
        >
          Pipeline
        </button>
        {canViewQuotes ? (
          <button
            type="button"
            aria-current={isQuotesSection ? "page" : undefined}
            className={`border-b-2 px-3 py-2 text-sm ${isQuotesSection ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
            onClick={() => void navigate({ search: toDealsQuoteSearch({}) })}
          >
            Quotes
          </button>
        ) : null}
      </nav>
    </div>
  );

  if (isQuotesSection) {
    return (
      <AppShell>
        {subpageNavigation}
        <QuotesWorkspace
          search={getDealsQuoteSearch(search)}
          onSearchChange={(next) => navigate({ search: toDealsQuoteSearch(next) })}
          onPreviewClose={
            search.returnDeal
              ? () => void navigate({ search: { deal: search.returnDeal } })
              : undefined
          }
        />
      </AppShell>
    );
  }

  return (
    <AppShell>
      {subpageNavigation}
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Handshake className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Deals</h1>
              <p className="text-sm text-muted-foreground">
                {overview.summary.totalDeals} opportunities - {overview.summary.openDeals} open -{" "}
                {formatCurrency(overview.summary.totalPipelineValue)} in pipeline
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchText}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search deals…"
                aria-label="Search deals"
                className="h-9 pl-9 pr-9"
              />
              {searchText ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  onClick={() => handleSearchChange("")}
                  aria-label="Clear deal search"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
            {canCreate ? (
              <ImportDataButton
                entityLabel="deals"
                expectedColumns={[...dealImportColumns]}
                onImport={async (rows) => {
                  const result = await importDeals(rows);
                  cancelSelection();
                  return result;
                }}
              />
            ) : null}
            {canExport ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={overview.deals.length === 0}
                  >
                    <Download className="h-3.5 w-3.5" /> Export
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Export deals</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => handleExport("xlsx")}>
                    Excel workbook (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport("csv")}>
                    CSV file (.csv)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <SortMenu
              options={DEAL_SORT_OPTIONS}
              value={sort}
              onChange={(next) => dealViewsWorkspace.updateActiveConfiguration({ sort: next })}
              period={addedPeriod}
              // Picking a period lists those deals newest first.
              onPeriodChange={(nextPeriod) =>
                dealViewsWorkspace.updateActiveConfiguration({
                  addedPeriod: nextPeriod,
                  ...(nextPeriod === "any" ? {} : { sort: { key: "createdAt", dir: "desc" } }),
                })
              }
            />
            <DealsFilterPopover
              filters={filters}
              visibleColumns={visibleColumns}
              onFiltersChange={handleFiltersChange}
              onVisibleColumnsChange={(columns) =>
                dealViewsWorkspace.updateActiveConfiguration({ visibleColumns: columns })
              }
              onResetVisibleColumns={() =>
                dealViewsWorkspace.updateActiveConfiguration({
                  visibleColumns: [...allDealViewColumns],
                })
              }
            />
            {canEdit || canDelete ? (
              <>
                <Button
                  variant={selectionMode ? "secondary" : "outline"}
                  size="sm"
                  className="gap-1.5"
                  onClick={selectionMode ? cancelSelection : startSelection}
                  disabled={
                    !selectionMode && (selectableDeals.isLoading || selectableDeals.total === 0)
                  }
                >
                  {selectionMode ? (
                    <X className="h-3.5 w-3.5" />
                  ) : (
                    <CheckSquare className="h-3.5 w-3.5" />
                  )}
                  {selectionMode ? "Cancel selection" : "Select deals"}
                </Button>
                {selectionMode && canEdit ? (
                  archiveScope === "archived" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={selectedDealIds.size === 0 || isArchiving}
                      onClick={() => setPendingArchiveAction("restore")}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Restore ({selectedDealIds.size})
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedDealIds.size === 0 || isArchiving}
                        onClick={() => setPendingArchiveAction("archive")}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive ({selectedDealIds.size})
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedDealIds.size === 0 || isArchiving}
                        onClick={() => setPendingArchiveAction("linked-leads")}
                      >
                        <UserX className="h-3.5 w-3.5" />
                        Archive linked leads
                      </Button>
                    </>
                  )
                ) : null}
                {selectionMode && canEdit && archiveScope === "active" ? (
                  <Select
                    value={pendingBulkClassification?.stage ?? ""}
                    disabled={selectedDealIds.size === 0 || isUpdatingClassification}
                    onValueChange={(stage) =>
                      setPendingBulkClassification(
                        DEAL_CLASSIFICATIONS.find((option) => option.stage === stage) ?? null,
                      )
                    }
                  >
                    <SelectTrigger className="h-9 w-[245px]" aria-label="Change deal stage">
                      <SelectValue
                        placeholder={
                          isUpdatingClassification
                            ? "Updating deals…"
                            : "Change stage / probability"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {DEAL_CLASSIFICATIONS.map((classification) => (
                        <SelectItem key={classification.stage} value={classification.stage}>
                          {classification.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
                {selectionMode && canEdit && archiveScope === "active" ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={selectedDealIds.size === 0}
                      onClick={() => setIsFieldUpdateOpen(true)}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Bulk update
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={selectedDealIds.size === 0}
                      onClick={() => setIsBulkActivityOpen(true)}
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      Log activity ({selectedDealIds.size})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={selectedDealIds.size === 0}
                      onClick={() => setEmailDealIds(Array.from(selectedDealIds))}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email selected ({selectedDealIds.size})
                    </Button>
                  </>
                ) : null}
                {selectionMode && canDelete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsBulkDeleteOpen(true)}
                    disabled={selectedDealIds.size === 0}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete selected ({selectedDealIds.size})
                  </Button>
                ) : null}
              </>
            ) : null}
            <Button size="sm" className="gap-1.5" onClick={openCreateDialog} disabled={!canCreate}>
              <Plus className="h-3.5 w-3.5" /> New deal
            </Button>
          </div>
        </div>

        <DealViewsBar workspace={dealViewsWorkspace} />

        <div className="flex items-center gap-1 border-b border-border">
          <button
            data-assistant-target="deals-kanban"
            onClick={() => dealViewsWorkspace.updateActiveConfiguration({ displayMode: "kanban" })}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              view === "kanban"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Kanban
          </button>
          <button
            onClick={() => dealViewsWorkspace.updateActiveConfiguration({ displayMode: "table" })}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              view === "table"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Table2 className="h-3.5 w-3.5" /> Table
          </button>
          <div className="ml-auto pb-1">
            <ArchiveScopeToggle value={archiveScope} onChange={setArchiveScope} />
          </div>
        </div>

        {selectionMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2">
            <div className="text-sm text-muted-foreground">
              {selectedDealIds.size} of {selectableDeals.total} filtered deals selected
            </div>
            {selectedDealIds.size < selectableDeals.total ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedDealIds(new Set(selectableDeals.ids))}
                disabled={selectableDeals.isLoading}
              >
                Select all {selectableDeals.total}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedDealIds(new Set())}
              >
                Clear selection
              </Button>
            )}
          </div>
        ) : null}

        {view === "kanban" ? (
          <div className="grid grid-cols-1 gap-3 overflow-x-auto md:grid-cols-5">
            {overview.stages.map((stage) => {
              const stageDeals = kanbanDeals.filter((deal) => boardDrag.columnOf(deal) === stage.name);
              return (
              <div
                key={stage.id}
                className={`min-w-[220px] rounded-lg bg-muted/40 p-3 transition ${kanbanColumnClassName(
                  boardDrag.columnState(stage.name),
                )}`}
                {...boardDrag.columnProps(stage.name)}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div>
                    <div className="text-sm font-semibold">{dealStageLabel(stage.name)}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {stageDeals.length} -{" "}
                      {formatCurrency(stageDeals.reduce((sum, deal) => sum + deal.value, 0))}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={openCreateDialog}
                    disabled={!canCreate}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
                <div className="space-y-2">
                  {stageDeals.map((deal) => {
                    const isSelected = selectedDealIds.has(deal.id);
                    const dragProps = boardDrag.cardProps(deal);
                    return (
                      <Card
                        key={deal.id}
                        {...dragProps}
                        className={`cursor-pointer p-3 transition hover:shadow-md ${
                          isSelected ? "border-primary bg-primary/10" : ""
                        } ${dragProps.draggable ? "active:cursor-grabbing" : ""} ${
                          boardDrag.isDragging(deal) || boardDrag.isPending(deal) ? "opacity-60" : ""
                        }`}
                        onClick={
                          selectionMode
                            ? () => toggleDealSelection(deal.id)
                            : () => setSelectedDeal(deal)
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          {selectionMode ? (
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleDealSelection(deal.id)}
                              onClick={(event) => event.stopPropagation()}
                              aria-label={`Select ${deal.name}`}
                            />
                          ) : null}
                          <div className="min-w-0">
                            <div className="text-sm font-medium leading-tight">
                              <RecordLink
                                kind="deal"
                                id={deal.id}
                                onOpen={() =>
                                  selectionMode ? toggleDealSelection(deal.id) : setSelectedDeal(deal)
                                }
                              >
                                {deal.name}
                              </RecordLink>
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {deal.account}
                            </div>
                          </div>
                          {!selectionMode ? (
                            <DealActionsMenu
                              deal={deal}
                              stages={dealStages}
                              statuses={dealStatuses}
                              canEdit={canEdit}
                              canDelete={canDelete}
                              linkedQuoteCount={linkedDealQuotes.byDealId.get(deal.id)?.length ?? 0}
                              viewDocumentsLabel={viewLinkedDocumentsLabel(linkedDealQuotes.byDealId.get(deal.id) ?? [])}
                              linkedQuotesLoading={linkedDealQuotes.isLoading}
                              onViewQuotes={() => viewLinkedQuotes(deal)}
                              onEdit={() => setEditingDeal(deal)}
                              onStageChange={(stageValue) => {
                                void updateStage(deal.id, stageValue)
                                  .then(() => {
                                    toast.success("Stage updated", {
                                      description: `${deal.name} is now in ${stageValue}.`,
                                    });
                                  })
                                  .catch((error) => {
                                    toast.error("Update failed", {
                                      description:
                                        error instanceof Error
                                          ? error.message
                                          : "Failed to update stage.",
                                    });
                                  });
                              }}
                              onStatusChange={(statusValue) => {
                                void updateStatus(deal.id, statusValue)
                                  .then(() => {
                                    toast.success("Status updated", {
                                      description: `${deal.name} is now marked ${statusValue}.`,
                                    });
                                  })
                                  .catch((error) => {
                                    toast.error("Update failed", {
                                      description:
                                        error instanceof Error
                                          ? error.message
                                          : "Failed to update status.",
                                    });
                                  });
                              }}
                              onDelete={() => setDeletingDeal(deal)}
                            />
                          ) : null}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <Badge variant="outline">{dealStageLabel(deal.stage)}</Badge>
                          <Badge className={dealStatusBadgeClass(deal.status)}>{deal.status}</Badge>
                        </div>
                        <div className="mt-2 text-sm font-semibold text-primary">
                          {formatCurrency(deal.value)}
                        </div>
                        <Progress value={deal.probability} className="mt-2 h-1" />
                        <div className="mt-2 flex items-center justify-between">
                          <span className="text-[11px] text-muted-foreground">
                            {deal.probability}%
                          </span>
                          <Avatar className="h-5 w-5">
                            <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
                              {deal.owner
                                .split(" ")
                                .map((part) => part[0])
                                .join("")}
                            </AvatarFallback>
                          </Avatar>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>
        ) : (
          <>
            <Card className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {selectionMode ? (
                      <TableHead className="w-12">
                        <Checkbox
                          checked={
                            allDealsSelected
                              ? true
                              : selectedDealIds.size > 0
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={(checked) => {
                            setSelectedDealIds(
                              checked ? new Set(overview.deals.map((deal) => deal.id)) : new Set(),
                            );
                          }}
                          aria-label="Select all deals"
                        />
                      </TableHead>
                    ) : null}
                    {displayedColumns.map((column) => (
                      <TableHead key={column.key}>{column.label}</TableHead>
                    ))}
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.deals.map((deal) => {
                    const isSelected = selectedDealIds.has(deal.id);

                    return (
                      <TableRow
                        key={deal.id}
                        className={`cursor-pointer ${isSelected ? "bg-primary/10 hover:bg-primary/15" : ""}`}
                        onClick={
                          selectionMode
                            ? () => toggleDealSelection(deal.id)
                            : () => setSelectedDeal(deal)
                        }
                      >
                        {selectionMode ? (
                          <TableCell onClick={(event) => event.stopPropagation()}>
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleDealSelection(deal.id)}
                              aria-label={`Select ${deal.name}`}
                            />
                          </TableCell>
                        ) : null}
                        {displayedColumns.map((column) => (
                          <TableCell key={column.key} className={column.cellClassName}>
                            {column.key === "name" ? (
                              <RecordLink
                                kind="deal"
                                id={deal.id}
                                onOpen={() =>
                                  selectionMode ? toggleDealSelection(deal.id) : setSelectedDeal(deal)
                                }
                              >
                                {column.render(deal)}
                              </RecordLink>
                            ) : (
                              column.render(deal)
                            )}
                          </TableCell>
                        ))}
                        <TableCell>
                          <DealActionsMenu
                            deal={deal}
                            stages={dealStages}
                            statuses={dealStatuses}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            linkedQuoteCount={linkedDealQuotes.byDealId.get(deal.id)?.length ?? 0}
                              viewDocumentsLabel={viewLinkedDocumentsLabel(linkedDealQuotes.byDealId.get(deal.id) ?? [])}
                            linkedQuotesLoading={linkedDealQuotes.isLoading}
                            onViewQuotes={() => viewLinkedQuotes(deal)}
                            onEdit={() => setEditingDeal(deal)}
                            onStageChange={(stageValue) => {
                              void updateStage(deal.id, stageValue)
                                .then(() => {
                                  toast.success("Stage updated", {
                                    description: `${deal.name} is now in ${stageValue}.`,
                                  });
                                })
                                .catch((error) => {
                                  toast.error("Update failed", {
                                    description:
                                      error instanceof Error
                                        ? error.message
                                        : "Failed to update stage.",
                                  });
                                });
                            }}
                            onStatusChange={(statusValue) => {
                              void updateStatus(deal.id, statusValue)
                                .then(() => {
                                  toast.success("Status updated", {
                                    description: `${deal.name} is now marked ${statusValue}.`,
                                  });
                                })
                                .catch((error) => {
                                  toast.error("Update failed", {
                                    description:
                                      error instanceof Error
                                        ? error.message
                                        : "Failed to update status.",
                                  });
                                });
                            }}
                            onDelete={() => setDeletingDeal(deal)}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!overview.deals.length ? (
                    <TableRow>
                      <TableCell
                        colSpan={displayedColumns.length + 1 + (selectionMode ? 1 : 0)}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {filters.length > 0 || searchText.trim()
                          ? "No deals match the current search and filters."
                          : "No deals are available in the pipeline."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </Card>
          </>
        )}

        <BulkFieldUpdateDialog
          open={isFieldUpdateOpen}
          onOpenChange={setIsFieldUpdateOpen}
          fields={bulkUpdateFieldDefs}
          selectedCount={selectedDealIds.size}
          noun={{ singular: "deal", plural: "deals" }}
          onApply={async (updates) => {
            try {
              const result = await bulkUpdateFields(
                Array.from(selectedDealIds),
                updates.map((update) =>
                  update.field === "lossReason" && update.value === NO_LOSS_REASON
                    ? { ...update, value: "" }
                    : update,
                ),
              );
              toast.success("Deals updated", { description: bulkUpdateSummary(result) });
            } catch (error) {
              toast.error("Update failed", {
                description: readableErrorMessage(error, "Failed to update the selected deals."),
              });
              throw error;
            }
          }}
        />

        <RecordBulkEmailDialog
          module="deals"
          ids={emailDealIds}
          noun="deal"
          open={emailDealIds.length > 0}
          onOpenChange={(open) => {
            if (!open) setEmailDealIds([]);
          }}
        />

        <AlertDialog
          open={isCustomerApprovalOpen}
          onOpenChange={(open) => {
            if (!open && !isUpdatingClassification) setIsCustomerApprovalOpen(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Mark {selectedDealIds.size} selected deals as customer approved?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Deals at {CUSTOMER_APPROVAL.from}% (quote approved) move to {CUSTOMER_APPROVAL.to}%
                (customer approved, ready to invoice). Selected deals at any other probability are
                skipped.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isUpdatingClassification}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={isUpdatingClassification || selectedDealIds.size === 0}
                onClick={async (event) => {
                  event.preventDefault();
                  try {
                    setIsUpdatingClassification(true);
                    const result = await bulkUpdateClassification(
                      Array.from(selectedDealIds),
                      CUSTOMER_APPROVAL.to,
                      CUSTOMER_APPROVAL.from,
                    );
                    toast.success(`${result.changed} deals marked customer approved`, {
                      description:
                        result.skipped > 0
                          ? `${result.skipped} selected deals were not at ${CUSTOMER_APPROVAL.from}% and were skipped.`
                          : `The selected deals are now at ${CUSTOMER_APPROVAL.to}%.`,
                    });
                    setIsCustomerApprovalOpen(false);
                  } catch (error) {
                    toast.error("Bulk update failed", {
                      description:
                        error instanceof Error
                          ? error.message
                          : "Failed to update the selected deals.",
                    });
                  } finally {
                    setIsUpdatingClassification(false);
                  }
                }}
              >
                {isUpdatingClassification ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Updating…
                  </span>
                ) : (
                  "Mark customer approved"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={pendingBulkClassification !== null}
          onOpenChange={(open) => {
            if (!open && !isUpdatingClassification) setPendingBulkClassification(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Update {selectedDealIds.size} selected deals?</AlertDialogTitle>
              <AlertDialogDescription>
                Set every selected deal to {pendingBulkClassification?.label}. Stage and probability
                will be updated together. Closed deals will be reopened as On Track when an active
                stage is selected.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isUpdatingClassification}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={isUpdatingClassification || !pendingBulkClassification}
                onClick={async (event) => {
                  event.preventDefault();
                  if (!pendingBulkClassification) return;
                  try {
                    setIsUpdatingClassification(true);
                    const result = await bulkUpdateClassification(
                      Array.from(selectedDealIds),
                      pendingBulkClassification.probability,
                    );
                    toast.success(`${result.changed} deals updated`, {
                      description:
                        result.unchanged > 0
                          ? `${result.unchanged} selected deals were already classified or unavailable.`
                          : `The selected deals are now ${pendingBulkClassification.label}.`,
                    });
                    setPendingBulkClassification(null);
                  } catch (error) {
                    toast.error("Bulk update failed", {
                      description:
                        error instanceof Error
                          ? error.message
                          : "Failed to update the selected deals.",
                    });
                  } finally {
                    setIsUpdatingClassification(false);
                  }
                }}
              >
                {isUpdatingClassification ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Updating…
                  </span>
                ) : (
                  "Update deals"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={Boolean(pendingArchiveAction)}
          onOpenChange={(open) => {
            if (!open && !isArchiving) setPendingArchiveAction(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {pendingArchiveAction === "restore"
                  ? `Restore ${selectedDealIds.size} selected deals?`
                  : pendingArchiveAction === "linked-leads"
                    ? `Archive the leads linked to ${selectedDealIds.size} selected deals?`
                    : `Archive ${selectedDealIds.size} selected deals?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {pendingArchiveAction === "restore"
                  ? "Restored deals return to the pipeline, Campaigns, and search."
                  : pendingArchiveAction === "linked-leads"
                    ? "Each selected deal's source lead is archived. Leads you do not own are skipped unless you are a sales manager or administrator. The deals themselves are not changed."
                    : "Archived deals leave the pipeline, Campaigns, counts, and search, but keep their history. You can restore them from the Archived view. You can only archive deals you own unless you are a sales manager or administrator."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isArchiving}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={isArchiving || selectedDealIds.size === 0}
                onClick={(event) => {
                  event.preventDefault();
                  void runArchiveAction();
                }}
              >
                {isArchiving
                  ? "Updating..."
                  : pendingArchiveAction === "restore"
                    ? "Restore deals"
                    : pendingArchiveAction === "linked-leads"
                      ? "Archive leads"
                      : "Archive deals"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={isBulkDeleteOpen} onOpenChange={setIsBulkDeleteOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {selectedDealIds.size} selected deals?</AlertDialogTitle>
              <AlertDialogDescription>
                The selected deals will be permanently removed. Their activity will be deleted,
                booked demos will be detached, and linked source leads will return to Qualified.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  try {
                    const result = await deleteDeals(Array.from(selectedDealIds));
                    toast.success(`${result.deleted} deals deleted`);
                    cancelSelection();
                  } catch (error) {
                    toast.error("Bulk delete failed", {
                      description:
                        error instanceof Error
                          ? error.message
                          : "Failed to delete the selected deals.",
                    });
                  }
                }}
              >
                Delete deals
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <DealFormDialog
          open={isCreateOpen}
          mode="create"
          onOpenChange={handleCreateDialogChange}
          onSubmit={async (values) => {
            try {
              await createDeal(values);
              toast.success("Deal created", {
                description: `${values.name.trim()} was saved to the Convex database.`,
              });
            } catch (error) {
              toast.error("Create failed", {
                description: error instanceof Error ? error.message : "Failed to create deal.",
              });
              throw error;
            }
          }}
        />
        <DealFormDialog
          open={!!editingDeal}
          mode="edit"
          deal={editingDeal}
          onOpenChange={(open) => {
            if (!open) {
              setEditingDeal(null);
            }
          }}
          onSubmit={async (values) => {
            if (editingDeal) {
              try {
                await updateDeal(editingDeal.id, values);
                toast.success("Deal updated", {
                  description: `${values.name.trim()} was updated.`,
                });
              } catch (error) {
                toast.error("Update failed", {
                  description: error instanceof Error ? error.message : "Failed to update deal.",
                });
                throw error;
              }
            }
            setEditingDeal(null);
          }}
        />
        {selectedDeal ? (
          <DealDetailSheet
            deal={selectedDeal}
            open
            canEdit={canEdit}
            canEditDetails={canView}
            canBookDemo={canEdit && can("demos", "edit")}
            linkedQuoteCount={linkedDealQuotes.byDealId.get(selectedDeal.id)?.length ?? 0}
            viewDocumentsLabel={viewLinkedDocumentsLabel(linkedDealQuotes.byDealId.get(selectedDeal.id) ?? [])}
            linkedQuotesLoading={linkedDealQuotes.isLoading}
            currentUserName={session?.name ?? "Current user"}
            onOpenChange={(open) => {
              if (!open) {
                setSelectedDeal(null);
                void navigate({
                  search: (current) => ({ ...current, deal: undefined }),
                  replace: true,
                });
              }
            }}
            onLogActivity={(values) => logDealActivity(selectedDeal.id, values)}
            onWhatsAppContact={() => recordDealWhatsAppContact(selectedDeal.id)}
            onViewQuotes={() => viewLinkedQuotes(selectedDeal)}
            onCreateQuote={canViewQuotes && can("quotes", "create") ? () => {
              setSelectedDeal(null);
              void navigate({ search: toDealsQuoteSearch({ section: "quotes", opportunity: selectedDeal.id, organization: selectedDeal.account }) });
            } : undefined}
            onUpdateDeal={async (values) => {
              await updateDeal(selectedDeal.id, values);
            }}
            taskAction={
              can("tasks", "create") ? (
                <LeadTaskAction
                  lead={{
                    id: selectedDeal.id,
                    name: selectedDeal.contactName || selectedDeal.name,
                    company: selectedDeal.account,
                    contactName: selectedDeal.contactName,
                    linkedEntityType: "deal",
                  }}
                />
              ) : undefined
            }
          />
        ) : null}
        <LeadBulkActivityDialog
          noun="deal"
          open={isBulkActivityOpen}
          onOpenChange={setIsBulkActivityOpen}
          selectedCount={selectedDealIds.size}
          canLogDemo={can("demos", "edit")}
          onApply={async (input) => {
            try {
              const result = await bulkLogDealActivity(Array.from(selectedDealIds), input);
              toast.success("Activity logged", {
                description: [
                  result.calls ? `${result.calls} call${result.calls === 1 ? "" : "s"}` : null,
                  result.demos ? `${result.demos} completed demo${result.demos === 1 ? "" : "s"}` : null,
                  result.skipped ? `${result.skipped} skipped (archived or not available)` : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
              });
            } catch (error) {
              toast.error("Activity was not logged", {
                description:
                  error instanceof Error ? error.message : "Failed to log activity on the selected deals.",
              });
              throw error;
            }
          }}
        />
        <DealQuotePickerDialog
          dealName={quotePickerDeal?.name ?? "Deal"}
          quotes={quotePickerDeal ? (linkedDealQuotes.byDealId.get(quotePickerDeal.id) ?? []) : []}
          open={quotePickerDeal !== null}
          onOpenChange={(open) => {
            if (!open) setQuotePickerDeal(null);
          }}
          onSelect={openQuote}
        />
        <QuotePreviewDialog
          quoteId={previewQuoteId}
          open={previewQuoteId !== null}
          onOpenChange={(open) => {
            if (!open) setPreviewQuoteId(null);
          }}
        />
        <AlertDialog
          open={!!deletingDeal}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingDeal(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete deal?</AlertDialogTitle>
              <AlertDialogDescription>
                {deletingDeal
                  ? `${deletingDeal.name} will be removed from the working set.`
                  : "This deal will be removed from the working set."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (deletingDeal) {
                    void deleteDeal(deletingDeal.id)
                      .then(() => {
                        toast.success("Deal deleted", {
                          description: `${deletingDeal.name} was removed.`,
                        });
                        setDeletingDeal(null);
                      })
                      .catch((error) => {
                        toast.error("Delete failed", {
                          description:
                            error instanceof Error ? error.message : "Failed to delete deal.",
                        });
                      });
                  }
                }}
              >
                Delete deal
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}

function DealActionsMenu({
  deal,
  stages,
  statuses,
  canEdit,
  canDelete,
  linkedQuoteCount,
  viewDocumentsLabel,
  linkedQuotesLoading,
  onViewQuotes,
  onEdit,
  onStageChange,
  onStatusChange,
  onDelete,
}: {
  deal: Deal;
  stages: readonly DealStage[];
  statuses: readonly DealStatus[];
  canEdit: boolean;
  canDelete: boolean;
  linkedQuoteCount: number;
  // "View proforma invoice" once the quote was approved as an invoice (deal-quote-links.ts).
  viewDocumentsLabel?: string;
  linkedQuotesLoading: boolean;
  onViewQuotes: () => void;
  onEdit: () => void;
  onStageChange: (stage: DealStage) => void;
  onStatusChange: (status: DealStatus) => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>{deal.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={onViewQuotes}
          disabled={linkedQuotesLoading || linkedQuoteCount === 0}
        >
          {linkedQuotesLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileText className="h-4 w-4" />
          )}
          {linkedQuotesLoading
            ? "Loading quotes"
            : linkedQuoteCount === 0
              ? "No linked quote"
              : (viewDocumentsLabel ?? "View quote")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onEdit} disabled={!canEdit}>
          <Pencil className="h-4 w-4" />
          Edit deal
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!canEdit}>Update stage</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {stages.map((stage) => (
              <DropdownMenuItem
                key={stage}
                onClick={() => onStageChange(stage)}
                disabled={deal.stage === stage || !isManualStageChoice(stage, deal.stage)}
              >
                {dealStageLabel(stage)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={!canEdit}>Update status</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {statuses.map((status) => (
              <DropdownMenuItem
                key={status}
                onClick={() => onStatusChange(status)}
                disabled={deal.status === status || !isManualStatusChoice(status, deal.status)}
              >
                {status}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={onDelete}
          disabled={!canDelete}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
          Delete deal
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
