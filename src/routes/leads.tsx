import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  GitMerge,
  Loader2,
  Plus,
  Search,
  Table2,
  Target,
  Trash2,
  UserRoundCheck,
  Mail,
  PencilLine,
  PhoneCall,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ImportDataButton } from "@/components/import-data-button";
import {
  RecordMergeDialog,
  type MergeField,
  type MergePreview,
} from "@/components/record-merge-dialog";
import { NoAccess } from "@/components/no-access";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Textarea } from "@/components/ui/textarea";
import { LeadMeetingAction } from "@/features/calendar/ui";
import {
  bulkOpportunityClassifications,
  findBulkOpportunityClassification,
  type BulkOpportunityProbability,
} from "@/features/leads/application/bulk-opportunity-classification";
import type { LeadFilter } from "@/features/leads/application/filter-leads";
import { allLeadViewColumns } from "@/features/leads/application/lead-views";
import { formatLeadTerm } from "@/features/leads/domain";
import { parseLeadPageSize } from "@/features/leads/application/lead-pagination";
import {
  leadImportAcceptedHeaders,
  leadImportColumns,
} from "@/features/leads/application/lead-spreadsheet";
import { LeadDetailSheet } from "@/features/leads/ui/lead-detail-sheet";
import { LeadReassignmentDialog } from "@/features/leads/ui/lead-reassignment-dialog";
import { LeadBulkUpdateDialog } from "@/features/leads/ui/lead-bulk-update-dialog";
import { LeadBulkActivityDialog } from "@/features/leads/ui/lead-bulk-activity-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { bulkUpdateSummary } from "../../convex/bulkUpdate.lib";
import { formatFollowUpOption } from "../../convex/leadFollowUp.lib";
import { leadLinkColumns, leadTableColumns } from "@/features/leads/ui/lead-table-columns";
import { RecordLink } from "@/components/record-link";
import { LeadViewsBar } from "@/features/leads/ui/lead-views-bar";
import { LeadArchiveDialog } from "@/features/leads/ui/lead-archive-dialog";
import { ArchiveScopeToggle, type ArchiveScope } from "@/components/archive-scope-toggle";
import { archiveSummary } from "../../convex/recordArchive.lib";
import { LeadsFilterPopover } from "@/features/leads/ui/leads-filter-popover";
import { SortMenu, type AddedPeriod, type ListSort } from "@/components/sort-menu";
import { isAddedPeriod, PERIOD_GROUP_LABELS, periodFieldForSort } from "../../convex/addedPeriod.lib";
import { LEAD_SORT_OPTIONS } from "@/features/leads/application/lead-sort";
import { useLeadViewsWorkspace } from "@/features/leads/ui/use-lead-views-workspace";
import {
  useAssignableLeadOwners,
  useLeadById,
  useLeadMerge,
  useLeadsPage,
  useSelectableLeadIds,
} from "@/features/leads/ui/use-leads-page";
import { LeadTaskAction } from "@/features/tasks/ui";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useSession } from "@/lib/use-session";
import { ORGANIZATION_TERMS } from "@/features/organizations/domain/organization";
import { toast } from "sonner";
import { showArchiveErrorToast } from "@/lib/archive-error-toast";
import { kanbanColumnClassName, useKanbanDrag } from "@/components/kanban-drag";
import { LEAD_BOARD_COLUMNS, canDropLeadOnColumn } from "@/features/leads/domain/lead-board";
import { LEAD_SOURCES } from "../../convex/leadSources.lib";
import { RecordTagSelect } from "@/features/dropdown-options/ui/record-tag-select";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";

export const Route = createFileRoute("/leads")({
  validateSearch: (search: Record<string, unknown>): { lead?: string; added?: AddedPeriod } => ({
    ...(typeof search.lead === "string" ? { lead: search.lead } : {}),
    ...(isAddedPeriod(search.added) && search.added !== "any" ? { added: search.added } : {}),
  }),
  head: () => ({ meta: [{ title: "Leads | Cyphersoft CRM" }] }),
  component: LeadsPage,
});

const leadMergeFields: readonly MergeField[] = [
  { field: "name", label: "Display name" },
  { field: "firstName", label: "First name" },
  { field: "lastName", label: "Last name" },
  { field: "contactName", label: "Contact name" },
  { field: "company", label: "Organization" },
  { field: "title", label: "Title" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "mobile", label: "Mobile" },
  { field: "source", label: "Source" },
  { field: "leadSource", label: "Lead source" },
  { field: "score", label: "Score" },
  { field: "status", label: "Status" },
  { field: "ownerName", label: "Owner" },
  { field: "value", label: "Value" },
  { field: "annualRevenue", label: "Annual revenue" },
  { field: "rating", label: "Rating" },
  { field: "description", label: "Description" },
  { field: "organizationType", label: "Organization type" },
  { field: "terms", label: "Terms" },
  { field: "streetAddress", label: "Street address" },
  { field: "state", label: "Region" },
  { field: "dataSource", label: "Data source" },
  { field: "leadConversionTime", label: "Lead conversion time" },
  { field: "overallSalesDuration", label: "Overall sales duration" },
  { field: "lossReason", label: "Reason for loss" },
  { field: "tag", label: "Tag" },
  { field: "productInterested", label: "Product Interested" },
  { field: "organizationId", label: "Linked organization" },
];

const leadFormFields: ReadonlyArray<{
  name: string;
  label: string;
  type?: React.HTMLInputTypeAttribute;
  options?: readonly string[];
}> = [
  { name: "leadOwner", label: "Lead Owner" },
  { name: "firstName", label: "First Name" },
  { name: "lastName", label: "Last Name" },
  { name: "contactName", label: "Contact's Name" },
  { name: "company", label: "Organization" },
  { name: "title", label: "Title" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "mobile", label: "Mobile", type: "tel" },
  { name: "email", label: "Email", type: "email" },
  { name: "leadSource", label: "Lead Source", options: LEAD_SOURCES },
  { name: "leadStatus", label: "Lead Status" },
  { name: "rating", label: "Rating" },
  { name: "firstContactDate", label: "First Contact Date", type: "date" },
  { name: "numberOfTimesContacted", label: "No. of Times Contacted", type: "number" },
  { name: "organizationType", label: "Organization Type" },
  { name: "terms", label: "Terms", options: ORGANIZATION_TERMS },
  { name: "streetAddress", label: "Street Address" },
  { name: "state", label: "Region" },
  { name: "leadConversionTime", label: "Lead Conversion Time", type: "number" },
  { name: "overallSalesDuration", label: "Overall Sales Duration", type: "number" },
  { name: "tag", label: "Tag" },
];

type LeadRow = ReturnType<typeof useLeadsPage>["leads"][number];

function LeadsPage() {
  const navigate = useNavigate();
  const routeSearch = Route.useSearch();
  const { can, isReadOnly, session } = useSession();
  const canView = can("leads");
  const canCreate = can("leads", "create");
  const canEdit = can("leads", "edit");
  const canDelete = can("leads", "delete");
  const canAssign = can("leads", "assign");
  const leadViewsWorkspace = useLeadViewsWorkspace(canView);
  const {
    filters,
    searchText,
    displayMode: view,
    visibleColumns,
    pageSize,
    sort,
    addedPeriod,
  } = leadViewsWorkspace.activeConfiguration;
  const debouncedSearch = useDebouncedValue(searchText);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(() => new Set());
  const [archiveScope, setArchiveScope] = useState<ArchiveScope>("active");
  const isArchivedScope = archiveScope === "archived";
  const selectableLeads = useSelectableLeadIds(
    canView && (canEdit || canAssign || canDelete),
    filters,
    debouncedSearch,
    archiveScope,
    sort,
    addedPeriod,
  );
  const assignableOwners = useAssignableLeadOwners(canAssign);
  const {
    leads,
    isLoading,
    pageNumber,
    pageSizeOptions,
    canGoPrevious,
    canGoNext,
    goToPreviousPage,
    goToNextPage,
    resetPagination,
    createLead,
    updateLead,
    importLeads,
    deleteLeads,
    reassignLeads,
    bulkUpdateLeadFields,
    createLeadFollowUpTasks,
    bulkLogLeadActivity,
    setLeadsArchived,
    classifyLeadOpportunities,
    recordLeadWhatsAppContact,
    logLeadActivity,
    convertLeadToDeal,
    updateLeadStatus,
    archiveLeadAsLost,
  } = useLeadsPage(canView, filters, debouncedSearch, pageSize, archiveScope, sort, addedPeriod);
  const boardDrag = useKanbanDrag<(typeof leads)[number], string>({
    enabled: canEdit && !isArchivedScope && !selectionMode,
    getId: (lead) => lead.id,
    getColumn: (lead) => lead.status,
    canDrop: canDropLeadOnColumn,
    onMove: async (lead, status) => {
      try {
        await updateLeadStatus(lead.id, status);
        toast.success("Lead status updated", { description: `${lead.company} moved to ${status}.` });
      } catch (error) {
        toast.error("Status update failed", {
          description: readableErrorMessage(error, "Failed to update the lead status."),
        });
        throw error;
      }
    },
  });
  const [pendingArchive, setPendingArchive] = useState<boolean | null>(null);
  const [isArchivingLeads, setIsArchivingLeads] = useState(false);
  const displayedColumns = leadTableColumns.filter((column) => visibleColumns.includes(column.key));
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  // The open lead is loaded on its own, not only from the current table page: saving a field,
  // logging a call or WhatsApp moves the lead (newest-updated first) or out of a filtered view,
  // and the pop-up must stay open regardless.
  const openedLead = useLeadById(selectedLeadId ?? routeSearch.lead, canView);
  const lastOpenedLead = useRef<(typeof leads)[number] | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isDeletingLeads, setIsDeletingLeads] = useState(false);
  const [isReassignOpen, setIsReassignOpen] = useState(false);
  const [isBulkUpdateOpen, setIsBulkUpdateOpen] = useState(false);
  const [isBulkActivityOpen, setIsBulkActivityOpen] = useState(false);
  const [emailLeadIds, setEmailLeadIds] = useState<string[]>([]);
  const [isReassigningLeads, setIsReassigningLeads] = useState(false);
  const [isClassifyingLeads, setIsClassifyingLeads] = useState(false);
  const [pendingBulkClassification, setPendingBulkClassification] = useState<{
    value: BulkOpportunityProbability;
    label: string;
  } | null>(null);
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const leadMerge = useLeadMerge(Array.from(selectedLeadIds), isMergeOpen);

  useEffect(() => {
    resetPagination();
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setSelectedLeadId(null);
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingBulkClassification(null);
    setPendingArchive(null);
    setArchiveScope("active");
  }, [leadViewsWorkspace.activeViewId, resetPagination]);

  useEffect(() => {
    if (routeSearch.lead) setSelectedLeadId(routeSearch.lead);
  }, [routeSearch.lead]);

  // ?added=<period> (dashboard new-lead cards): All Leads, active scope, newest first, only Leads added
  // in that period.
  useEffect(() => {
    if (!canView || !routeSearch.added) return;
    if (leadViewsWorkspace.activeViewId !== null) {
      leadViewsWorkspace.activateView(null);
      return;
    }
    leadViewsWorkspace.updateActiveConfiguration({
      filters: [],
      searchText: "",
      sort: { key: "createdAt", dir: "desc" },
      addedPeriod: routeSearch.added,
    });
    resetPagination();
    setArchiveScope("active");
    void navigate({ to: "/leads", search: (current) => ({ ...current, added: undefined }), replace: true });
  }, [canView, leadViewsWorkspace, navigate, resetPagination, routeSearch.added]);

  if (!canView) {
    return <NoAccess moduleName="Leads" />;
  }

  // Fresh copy of the open lead; while it (re)loads, its table row or the last copy shown. Closes only
  // when the user closes it or the lead no longer exists (null).
  const selectedLead = !selectedLeadId || openedLead === null
    ? null
    : (openedLead?.id === selectedLeadId ? openedLead : null) ??
      leads.find((lead) => lead.id === selectedLeadId) ??
      (lastOpenedLead.current?.id === selectedLeadId ? lastOpenedLead.current : null);
  lastOpenedLead.current = selectedLead;
  const allLeadsSelected = leads.length > 0 && leads.every((lead) => selectedLeadIds.has(lead.id));

  const toggleLeadSelection = (leadId: string) => {
    setSelectedLeadIds((current) => {
      const next = new Set(current);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  };

  const startSelection = () => {
    setSelectionMode(true);
    setSelectedLeadIds(new Set());
    setSelectedLeadId(null);
    setPendingBulkClassification(null);
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setPendingBulkClassification(null);
  };

  const handleFiltersChange = (nextFilters: LeadFilter[]) => {
    leadViewsWorkspace.updateActiveConfiguration({ filters: nextFilters });
    resetPagination();
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingBulkClassification(null);
  };

  const handleSortChange = (nextSort: ListSort, nextPeriod: AddedPeriod = addedPeriod) => {
    leadViewsWorkspace.updateActiveConfiguration({ sort: nextSort, addedPeriod: nextPeriod });
    resetPagination();
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingBulkClassification(null);
  };

  const handleSearchChange = (value: string) => {
    leadViewsWorkspace.updateActiveConfiguration({ searchText: value });
    resetPagination();
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setSelectedLeadId(null);
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingBulkClassification(null);
  };

  const handleArchiveScopeChange = (scope: ArchiveScope) => {
    setArchiveScope(scope);
    resetPagination();
    setSelectionMode(false);
    setSelectedLeadIds(new Set());
    setSelectedLeadId(null);
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingBulkClassification(null);
    setPendingArchive(null);
  };

  const confirmArchive = async () => {
    if (pendingArchive === null) return;
    const archived = pendingArchive;
    try {
      setIsArchivingLeads(true);
      const result = await setLeadsArchived(Array.from(selectedLeadIds), archived);
      toast.success(archived ? "Leads archived" : "Leads restored", {
        description: archiveSummary(result, archived),
      });
      setPendingArchive(null);
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, {
        archived,
        fallback: archived ? "Failed to archive the selected leads." : "Failed to restore the selected leads.",
      });
    } finally {
      setIsArchivingLeads(false);
    }
  };

  const changePage = (direction: "previous" | "next") => {
    setSelectedLeadId(null);
    if (direction === "previous") goToPreviousPage();
    else goToNextPage();
  };

  const handleConvertLead = async (lead: LeadRow) => {
    try {
      const result = await convertLeadToDeal(lead.id);
      toast.success(result.alreadyConverted ? "Lead already converted" : "Lead converted to deal", {
        // Deals lists opportunities from 40% (quote created); conversion alone does not create a quote.
        description: `${lead.company} appears in the Deals module once a quote is created for it.`,
      });
      setSelectedLeadId(null);
    } catch (error) {
      toast.error("Conversion failed", {
        description: normalizeError(error, "Failed to convert lead to deal.").message,
      });
    }
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Target className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Leads</h1>
                {isReadOnly("leads") ? <Badge variant="outline">Read-only</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Potential sales prospects across all sources.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchText}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search leads…"
                aria-label="Search leads"
                className="h-9 pl-9 pr-9"
              />
              {searchText ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  onClick={() => handleSearchChange("")}
                  aria-label="Clear lead search"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
            <ArchiveScopeToggle value={archiveScope} onChange={handleArchiveScopeChange} />
            <LeadsFilterPopover
              filters={filters}
              visibleColumns={visibleColumns}
              onFiltersChange={handleFiltersChange}
              onVisibleColumnsChange={(columns) =>
                leadViewsWorkspace.updateActiveConfiguration({ visibleColumns: columns })
              }
              onResetVisibleColumns={() =>
                leadViewsWorkspace.updateActiveConfiguration({
                  visibleColumns: [...allLeadViewColumns],
                })
              }
            />
            <SortMenu
              options={LEAD_SORT_OPTIONS}
              value={sort}
              onChange={(nextSort) => handleSortChange(nextSort)}
              period={addedPeriod}
              // The period filters on the date being sorted by (Recently updated, Date added, Last activity);
              // other sorts switch to Date added. Picking a period lists those leads newest first.
              periodLabel={PERIOD_GROUP_LABELS[periodFieldForSort(sort.key)]}
              onPeriodChange={(nextPeriod) =>
                handleSortChange(
                  nextPeriod === "any" ? sort : { key: periodFieldForSort(sort.key), dir: "desc" },
                  nextPeriod,
                )
              }
            />
            {canEdit || canAssign || canDelete ? (
              <Button
                variant={selectionMode ? "secondary" : "outline"}
                size="sm"
                className="gap-1.5"
                onClick={selectionMode ? cancelSelection : startSelection}
                disabled={
                  !selectionMode &&
                  (selectableLeads.isLoading || selectableLeads.total === 0 || isLoading)
                }
              >
                {!selectionMode && selectableLeads.isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : selectionMode ? (
                  <X className="h-3.5 w-3.5" />
                ) : (
                  <CheckSquare className="h-3.5 w-3.5" />
                )}
                {selectionMode ? "Cancel selection" : "Select leads"}
              </Button>
            ) : null}
            {selectionMode ? (
              <>
                {canAssign ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setPendingArchive(!isArchivedScope)}
                    disabled={selectedLeadIds.size === 0 || isArchivingLeads}
                  >
                    {isArchivedScope ? (
                      <ArchiveRestore className="h-3.5 w-3.5" />
                    ) : (
                      <Archive className="h-3.5 w-3.5" />
                    )}
                    {isArchivedScope ? "Restore" : "Archive"} ({selectedLeadIds.size})
                  </Button>
                ) : null}
                {canEdit && !isArchivedScope ? (
                  <Select
                    value={pendingBulkClassification ? String(pendingBulkClassification.value) : ""}
                    disabled={selectedLeadIds.size === 0 || isClassifyingLeads}
                    onValueChange={(value) =>
                      setPendingBulkClassification(findBulkOpportunityClassification(value))
                    }
                  >
                    <SelectTrigger
                      className="h-9 w-[250px]"
                      aria-label="Classify selected opportunities"
                    >
                      <SelectValue
                        placeholder={
                          isClassifyingLeads ? "Classifying…" : "Change opportunity classification"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {bulkOpportunityClassifications.map((classification) => (
                        <SelectItem key={classification.value} value={String(classification.value)}>
                          {classification.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
                {canEdit && !isArchivedScope ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setIsBulkUpdateOpen(true)}
                      disabled={selectedLeadIds.size === 0}
                    >
                      <PencilLine className="h-3.5 w-3.5" />
                      Bulk update ({selectedLeadIds.size})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setIsBulkActivityOpen(true)}
                      disabled={selectedLeadIds.size === 0}
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      Log activity ({selectedLeadIds.size})
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setEmailLeadIds(Array.from(selectedLeadIds))}
                      disabled={selectedLeadIds.size === 0}
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email selected ({selectedLeadIds.size})
                    </Button>
                  </>
                ) : null}
                {canAssign && !isArchivedScope ? (
                  <Button
                    variant="default"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsReassignOpen(true)}
                    disabled={selectedLeadIds.size === 0}
                  >
                    <UserRoundCheck className="h-3.5 w-3.5" />
                    Reassign ({selectedLeadIds.size})
                  </Button>
                ) : null}
                {canEdit && canDelete && !isArchivedScope ? (
                  <Button
                    variant="default"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsMergeOpen(true)}
                    disabled={selectedLeadIds.size < 2 || selectedLeadIds.size > 3}
                    title="Select two or three leads"
                  >
                    <GitMerge className="h-3.5 w-3.5" /> Merge selected ({selectedLeadIds.size})
                  </Button>
                ) : null}
                {canDelete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsBulkDeleteOpen(true)}
                    disabled={selectedLeadIds.size === 0}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete selected ({selectedLeadIds.size})
                  </Button>
                ) : null}
              </>
            ) : null}
            {canCreate ? (
              <ImportDataButton
                entityLabel="leads"
                expectedColumns={[...leadImportColumns]}
                acceptedHeaders={[...leadImportAcceptedHeaders]}
                minimumHeaderMatches={2}
                onImport={async (rows) => {
                  const result = await importLeads(rows);
                  cancelSelection();
                  return result;
                }}
              />
            ) : null}
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => setIsCreateOpen(true)}
              disabled={!canCreate}
            >
              <Plus className="h-3.5 w-3.5" /> New lead
            </Button>
          </div>
        </div>

        <LeadViewsBar workspace={leadViewsWorkspace} />

        <div className="flex items-center gap-1 border-b border-border">
          <button
            onClick={() => leadViewsWorkspace.updateActiveConfiguration({ displayMode: "table" })}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              view === "table"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Table2 className="h-3.5 w-3.5" /> Table
          </button>
          <button
            onClick={() => leadViewsWorkspace.updateActiveConfiguration({ displayMode: "kanban" })}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition ${
              view === "kanban"
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Kanban
          </button>
        </div>

        {isArchivedScope ? (
          <div className="flex items-center gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <Archive className="h-4 w-4" />
            Viewing archived leads. They are hidden from lists, counts, search, and campaigns. Restore
            a lead before editing it.
          </div>
        ) : null}

        {selectionMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
            <span>
              <strong>{selectedLeadIds.size}</strong> of {selectableLeads.total} filtered{" "}
              {isArchivedScope ? "archived " : ""}leads selected across all pages.
            </span>
            {selectedLeadIds.size !== selectableLeads.total ? (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => setSelectedLeadIds(new Set(selectableLeads.leadIds))}
              >
                Select all {selectableLeads.total}
              </Button>
            ) : null}
          </div>
        ) : null}

        {view === "table" ? (
          <Card className="overflow-x-auto">
            <Table className="min-w-max">
              <TableHeader>
                <TableRow>
                  {selectionMode ? (
                    <TableHead className="w-12">
                      <Checkbox
                        checked={
                          allLeadsSelected
                            ? true
                            : selectedLeadIds.size > 0
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={(checked) => {
                          setSelectedLeadIds(
                            checked ? new Set(leads.map((lead) => lead.id)) : new Set(),
                          );
                        }}
                        aria-label="Select all leads on this page"
                      />
                    </TableHead>
                  ) : null}
                  {displayedColumns.map((column) => (
                    <TableHead key={column.key} className="whitespace-nowrap">
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead) => (
                  <TableRow
                    key={lead.id}
                    className={`cursor-pointer transition-colors ${selectedLeadIds.has(lead.id) ? "bg-primary/10 hover:bg-primary/15" : ""}`}
                    onClick={() =>
                      selectionMode ? toggleLeadSelection(lead.id) : setSelectedLeadId(lead.id)
                    }
                  >
                    {selectionMode ? (
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selectedLeadIds.has(lead.id)}
                          onCheckedChange={() => toggleLeadSelection(lead.id)}
                          aria-label={`Select ${lead.firstName} ${lead.lastName}`}
                        />
                      </TableCell>
                    ) : null}
                    {displayedColumns.map((column) => (
                      <TableCell key={column.key} className={column.cellClassName}>
                        {leadLinkColumns.has(column.key) ? (
                          <RecordLink
                            kind="lead"
                            id={lead.id}
                            onOpen={() =>
                              selectionMode ? toggleLeadSelection(lead.id) : setSelectedLeadId(lead.id)
                            }
                          >
                            {column.render(lead)}
                          </RecordLink>
                        ) : (
                          column.render(lead)
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {isLoading ? (
                  <TableRow>
                    <TableCell
                      colSpan={
                        selectionMode ? displayedColumns.length + 1 : displayedColumns.length
                      }
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading leads…
                      </span>
                    </TableCell>
                  </TableRow>
                ) : leads.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={
                        selectionMode ? displayedColumns.length + 1 : displayedColumns.length
                      }
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      {filters.length > 0 || searchText.trim()
                        ? "No leads match the current search and filters."
                        : "No leads are available."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </Card>
        ) : isLoading ? (
          <Card className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading leads…
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            {LEAD_BOARD_COLUMNS.map((column) => {
              const items = leads.filter((lead) => boardDrag.columnOf(lead) === column);
              return (
                <div
                  key={column}
                  className={`rounded-lg bg-muted/40 p-3 transition ${kanbanColumnClassName(
                    boardDrag.columnState(column),
                  )}`}
                  {...boardDrag.columnProps(column)}
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{column}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {items.length}
                      </Badge>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      onClick={() => setIsCreateOpen(true)}
                      disabled={!canCreate}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {items.map((lead) => (
                      <Card
                        key={lead.id}
                        {...boardDrag.cardProps(lead)}
                        onClick={() =>
                          selectionMode ? toggleLeadSelection(lead.id) : setSelectedLeadId(lead.id)
                        }
                        className={`cursor-pointer p-3 transition hover:shadow-md ${selectedLeadIds.has(lead.id) ? "border-primary bg-primary/10 ring-1 ring-primary/30" : ""} ${boardDrag.isDragging(lead) || boardDrag.isPending(lead) ? "opacity-60" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">
                              <RecordLink
                                kind="lead"
                                id={lead.id}
                                onOpen={() =>
                                  selectionMode ? toggleLeadSelection(lead.id) : setSelectedLeadId(lead.id)
                                }
                              >
                                {lead.company}
                              </RecordLink>
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {lead.name}
                            </div>
                          </div>
                          {selectionMode ? (
                            <span onClick={(event) => event.stopPropagation()}>
                              <Checkbox
                                checked={selectedLeadIds.has(lead.id)}
                                onCheckedChange={() => toggleLeadSelection(lead.id)}
                                aria-label={`Select ${lead.firstName} ${lead.lastName}`}
                              />
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <Badge variant="outline" className="bg-background text-[10px]">
                            {lead.leadSource}
                          </Badge>
                          <Avatar className="h-5 w-5">
                            <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
                              {lead.leadOwner
                                .split(" ")
                                .map((part) => part[0])
                                .join("")}
                            </AvatarFallback>
                          </Avatar>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <span className="text-sm text-muted-foreground">
            Page {pageNumber} · {leads.length} lead{leads.length === 1 ? "" : "s"} shown
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="lead-page-size" className="text-sm font-normal text-muted-foreground">
              Leads per page
            </Label>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                setSelectedLeadId(null);
                leadViewsWorkspace.updateActiveConfiguration({
                  pageSize: parseLeadPageSize(value),
                });
                resetPagination();
              }}
            >
              <SelectTrigger id="lead-page-size" className="h-9 w-20" aria-label="Leads per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => changePage("previous")}
              disabled={!canGoPrevious || isLoading}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => changePage("next")}
              disabled={!canGoNext || isLoading}
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <LeadDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          owners={assignableOwners.owners.map((owner) => ({ ...owner, id: String(owner.id) }))}
          ownersLoading={assignableOwners.isLoading}
          onSubmit={async (values) => {
            try {
              await createLead(values);
              cancelSelection();
              toast.success("Lead created", {
                description: `${values.company.trim()} was saved to the Convex database.`,
              });
              setIsCreateOpen(false);
            } catch (error) {
              throw normalizeError(error, "Failed to create lead.");
            }
          }}
        />

        {selectedLead ? (
          <LeadDetailSheet
            lead={selectedLead}
            open={!!selectedLead}
            canEdit={canEdit}
            ownerOptions={assignableOwners.owners.map((owner) => ({
              id: String(owner.id),
              fullName: owner.fullName,
            }))}
            canBookDemo={
              canEdit &&
              can("demos", "edit") &&
              (Boolean(selectedLead.organizationId) || can("organizations", "edit"))
            }
            currentUserName={session?.name ?? "Current user"}
            meetingAction={
              can("calendar", "edit") ? (
                <LeadMeetingAction
                  key={selectedLead.id}
                  leadId={selectedLead.id}
                  company={selectedLead.company}
                  firstName={selectedLead.firstName}
                  lastName={selectedLead.lastName}
                  email={selectedLead.email}
                />
              ) : undefined
            }
            taskAction={can("tasks", "create") ? <LeadTaskAction lead={selectedLead} /> : undefined}
            onOpenChange={(open) => {
              if (!open) {
                setSelectedLeadId(null);
                void navigate({ to: "/leads", search: { lead: undefined }, replace: true });
              }
            }}
            onArchive={
              canAssign && !isArchivedScope
                ? async (lossReason) => {
                    await archiveLeadAsLost(selectedLead.id, lossReason);
                    setSelectedLeadId(null);
                    void navigate({ to: "/leads", search: { lead: undefined }, replace: true });
                  }
                : undefined
            }
            onSaveLead={(values) => updateLead(selectedLead.id, values)}
            onLogActivity={(values) => logLeadActivity(selectedLead.id, values)}
            onClassifyOpportunity={async (probability) => {
              try {
                const result = await classifyLeadOpportunities([selectedLead.id], probability);
                toast.success("Opportunity classification updated", {
                  description: result.changed
                    ? `${selectedLead.company} is now classified at ${probability}%.`
                    : "The opportunity already uses this classification.",
                });
              } catch (error) {
                toast.error("Classification failed", {
                  description: normalizeError(error, "Failed to classify this lead.").message,
                });
              }
            }}
            onWhatsAppContact={() =>
              recordLeadWhatsAppContact(selectedLead.id).catch((error) => {
                toast.error("WhatsApp activity was not recorded", {
                  description: normalizeError(error, "Failed to record WhatsApp contact.").message,
                });
              })
            }
            onCreateQuote={(opportunityId) =>
              void navigate({
                to: "/quotes",
                search: {
                  section: "quotes",
                  opportunity: opportunityId,
                  organization: selectedLead.company,
                },
              })
            }
            onConvert={() => void handleConvertLead(selectedLead)}
          />
        ) : null}

        <LeadBulkUpdateDialog
          open={isBulkUpdateOpen}
          onOpenChange={setIsBulkUpdateOpen}
          selectedCount={selectedLeadIds.size}
          owners={assignableOwners.owners.map((owner) => ({
            id: String(owner.id),
            fullName: owner.fullName,
            isCurrentUser: owner.isCurrentUser,
          }))}
          canAssign={canAssign}
          canViewOrganizations={can("organizations")}
          onApply={async (updates) => {
            try {
              const result = await bulkUpdateLeadFields(Array.from(selectedLeadIds), updates);
              toast.success("Leads updated", { description: bulkUpdateSummary(result) });
            } catch (error) {
              toast.error("Update failed", {
                description: readableErrorMessage(error, "Failed to update the selected leads."),
              });
              throw error;
            }
          }}
          onCreateFollowUps={
            can("tasks", "create")
              ? async (values) => {
                  try {
                    const result = await createLeadFollowUpTasks(Array.from(selectedLeadIds), values);
                    const skipped = [
                      result.skippedOpenFollowUp
                        ? `${result.skippedOpenFollowUp} already had an open follow-up`
                        : "",
                      result.skippedArchived ? `${result.skippedArchived} archived` : "",
                      result.skippedMissing ? `${result.skippedMissing} no longer exist` : "",
                    ].filter(Boolean);
                    toast.success(
                      `${result.created} follow-up task${result.created === 1 ? "" : "s"} due ${formatFollowUpOption(values.dueDate)}`,
                      {
                        description: [
                          values.tag ? `Tagged "${values.tag}".` : "",
                          skipped.length ? `Skipped: ${skipped.join(", ")}.` : "They are in Tasks > My Tasks.",
                        ]
                          .filter(Boolean)
                          .join(" "),
                      },
                    );
                    // Ready for the next batch: clear the selection but stay in selection mode.
                    setSelectedLeadIds(new Set());
                  } catch (error) {
                    toast.error("Follow-up tasks not created", {
                      description: readableErrorMessage(error, "Failed to create the follow-up tasks."),
                    });
                    throw error;
                  }
                }
              : undefined
          }
        />
        <LeadBulkActivityDialog
          open={isBulkActivityOpen}
          onOpenChange={setIsBulkActivityOpen}
          selectedCount={selectedLeadIds.size}
          canLogDemo={can("demos", "edit")}
          onApply={async (input) => {
            try {
              const result = await bulkLogLeadActivity(Array.from(selectedLeadIds), input);
              toast.success("Activity logged", {
                description: [
                  result.calls ? `${result.calls} call${result.calls === 1 ? "" : "s"}` : null,
                  result.demos ? `${result.demos} completed demo${result.demos === 1 ? "" : "s"}` : null,
                  result.skipped
                    ? `${result.skipped} skipped (${[
                        result.skippedDisqualified
                          ? `${result.skippedDisqualified} disqualified, so no demo was recorded`
                          : "",
                        result.skippedArchived ? `${result.skippedArchived} archived` : "",
                      ]
                        .filter(Boolean)
                        .join(", ")})`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · "),
              });
            } catch (error) {
              toast.error("Activity was not logged", {
                description: readableErrorMessage(error, "Failed to log activity on the selected leads."),
              });
              throw error;
            }
          }}
        />
        <RecordBulkEmailDialog
          module="leads"
          ids={emailLeadIds}
          noun="lead"
          open={emailLeadIds.length > 0}
          onOpenChange={(open) => {
            if (!open) setEmailLeadIds([]);
          }}
        />
        <LeadReassignmentDialog
          open={isReassignOpen}
          selectedCount={selectedLeadIds.size}
          owners={assignableOwners.owners.map((owner) => ({ ...owner, id: String(owner.id) }))}
          isLoading={assignableOwners.isLoading}
          isSubmitting={isReassigningLeads}
          onOpenChange={setIsReassignOpen}
          onConfirm={async (owner) => {
            try {
              setIsReassigningLeads(true);
              const result = await reassignLeads(Array.from(selectedLeadIds), owner.id);
              toast.success(`${result.reassigned} leads reassigned to ${owner.fullName}`, {
                description:
                  result.unchanged > 0
                    ? `${result.unchanged} selected leads were already assigned to this owner.`
                    : "Lead ownership was updated successfully.",
              });
              setIsReassignOpen(false);
              cancelSelection();
            } catch (error) {
              toast.error("Lead reassignment failed", {
                description: normalizeError(error, "Failed to reassign the selected leads.")
                  .message,
              });
            } finally {
              setIsReassigningLeads(false);
            }
          }}
        />

        <RecordMergeDialog
          open={isMergeOpen}
          onOpenChange={setIsMergeOpen}
          entityLabel="leads"
          preview={leadMerge.preview as MergePreview | undefined}
          fields={leadMergeFields}
          onMerge={async (input) => {
            try {
              const result = await leadMerge.merge(input);
              toast.success(`${result.mergedIds.length + 1} leads merged`, {
                description: "Activities, notes, demos, tasks, and opportunities were preserved.",
              });
              cancelSelection();
              resetPagination();
            } catch (error) {
              toast.error("Lead merge failed", {
                description: normalizeError(error, "Failed to merge the selected leads.").message,
              });
              throw error;
            }
          }}
        />

        <AlertDialog
          open={pendingBulkClassification !== null}
          onOpenChange={(open) => {
            if (!open && !isClassifyingLeads) setPendingBulkClassification(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Change {selectedLeadIds.size} selected opportunities?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Set the selected Leads to {pendingBulkClassification?.label}. This updates each
                Lead&apos;s primary Forecast opportunity. Missing and disqualified Leads will be
                excluded.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isClassifyingLeads}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={isClassifyingLeads || !pendingBulkClassification}
                onClick={async (event) => {
                  event.preventDefault();
                  if (!pendingBulkClassification) return;
                  try {
                    setIsClassifyingLeads(true);
                    const result = await classifyLeadOpportunities(
                      Array.from(selectedLeadIds),
                      pendingBulkClassification.value,
                    );
                    toast.success(`${result.changed} opportunities classified`, {
                      description:
                        result.unchanged > 0
                          ? `${result.unchanged} selected leads were unchanged or excluded.`
                          : "The selected leads now use this Forecast stage.",
                    });
                    setPendingBulkClassification(null);
                  } catch (error) {
                    toast.error("Classification failed", {
                      description: normalizeError(error, "Failed to classify selected leads.")
                        .message,
                    });
                  } finally {
                    setIsClassifyingLeads(false);
                  }
                }}
              >
                {isClassifyingLeads ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Classifying…
                  </span>
                ) : (
                  "Change classification"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <LeadArchiveDialog
          open={pendingArchive !== null}
          archived={pendingArchive ?? true}
          selectedCount={selectedLeadIds.size}
          isSubmitting={isArchivingLeads}
          onOpenChange={(open) => {
            if (!open) setPendingArchive(null);
          }}
          onConfirm={() => void confirmArchive()}
        />

        <AlertDialog open={isBulkDeleteOpen} onOpenChange={setIsBulkDeleteOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {selectedLeadIds.size} selected leads?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes the selected lead records across all pages. Existing
                converted deals will not be deleted. Sales users can delete only leads assigned to
                them; managers and administrators can delete any selected lead. This action cannot
                be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                disabled={isDeletingLeads}
                onClick={async () => {
                  try {
                    setIsDeletingLeads(true);
                    const result = await deleteLeads(Array.from(selectedLeadIds));
                    toast.success(`${result.deleted} leads deleted`, {
                      description: "The selected lead records were permanently removed.",
                    });
                    setIsBulkDeleteOpen(false);
                    cancelSelection();
                  } catch (error) {
                    toast.error("Bulk delete failed", {
                      description: normalizeError(error, "Failed to delete the selected leads.")
                        .message,
                    });
                  } finally {
                    setIsDeletingLeads(false);
                  }
                }}
              >
                {isDeletingLeads ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Deleting…
                  </span>
                ) : (
                  "Delete leads"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}

function LeadDialog({
  open,
  onOpenChange,
  onSubmit,
  owners,
  ownersLoading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
  owners: Array<{ id: string; fullName: string; username: string; isCurrentUser: boolean }>;
  ownersLoading: boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>({
    leadStatus: "New",
    leadSource: "Website Lead",
    rating: "Warm",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  // The ref blocks a second click before React re-renders the disabled button.
  const submittingRef = useRef(false);
  // Lead Source options are managed in Settings > Dropdown fields.
  const leadSourceOptions = useDropdownOptions("leadSource", open);
  useEffect(() => {
    if (leadSourceOptions && values.leadSource && !leadSourceOptions.includes(values.leadSource)) {
      setValues((current) => ({ ...current, leadSource: "" }));
    }
  }, [leadSourceOptions, values.leadSource]);

  useEffect(() => {
    if (open) {
      setValues({ leadStatus: "New", leadSource: "Website Lead", rating: "Warm" });
      setErrors({});
    }
  }, [open]);

  const setField = (name: string, value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: "" }));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    const nextErrors: Record<string, string> = {};

    if (!values.firstName?.trim()) nextErrors.firstName = "First name is required.";
    if (!values.lastName?.trim()) nextErrors.lastName = "Last name is required.";
    if (!values.company?.trim()) nextErrors.company = "Company is required.";
    if (!values.email?.trim()) nextErrors.email = "Email is required.";
    if (values.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      nextErrors.email = "Invalid email address.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(values);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && submittingRef.current) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New lead</DialogTitle>
          <DialogDescription>
            Capture a new prospect and save it to the Convex database.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {leadFormFields.map((field) => (
              <Field
                key={field.name}
                label={field.label}
                htmlFor={field.name}
                error={errors[field.name]}
              >
                {field.name === "leadOwner" ? (
                  <Select
                    value={values.ownerUserId ?? ""}
                    onValueChange={(value) => setField("ownerUserId", value)}
                    disabled={ownersLoading}
                  >
                    <SelectTrigger id={field.name}>
                      <SelectValue placeholder={ownersLoading ? "Loading users..." : "Select lead owner (defaults to you)"} />
                    </SelectTrigger>
                    <SelectContent>
                      {owners.map((owner) => (
                        <SelectItem key={owner.id} value={owner.id}>
                          {owner.fullName} ({owner.username}){owner.isCurrentUser ? " — You" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : field.name === "tag" ? (
                  <RecordTagSelect
                    id={field.name}
                    value={values.tag ?? ""}
                    onChange={(value) => setField("tag", value)}
                  />
                ) : field.options ? (
                  <Select
                    value={values[field.name] ?? ""}
                    onValueChange={(value) => setField(field.name, value)}
                  >
                    <SelectTrigger id={field.name}>
                      <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                    </SelectTrigger>
                    <SelectContent>
                      {(field.name === "leadSource" ? (leadSourceOptions ?? field.options) : field.options).map((option) => (
                        <SelectItem key={option} value={option}>
                          {field.name === "terms" ? formatLeadTerm(option) : option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id={field.name}
                    type={field.type ?? "text"}
                    min={field.type === "number" ? "0" : undefined}
                    value={values[field.name] ?? ""}
                    onChange={(event) => setField(field.name, event.target.value)}
                  />
                )}
              </Field>
            ))}
            <div className="md:col-span-2">
              {/* Saved as the lead's first Lead note; Description is read-only source details. */}
              <Field label="First note (optional)" htmlFor="note">
                <Textarea
                  id="note"
                  rows={3}
                  value={values.note ?? ""}
                  onChange={(event) => setField("note", event.target.value)}
                  placeholder="Anything to remember about this lead."
                />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="gap-1.5">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Creating lead…
                </>
              ) : (
                "Create lead"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  children,
  error,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof Error && error.message) {
    return error;
  }

  return new Error(fallbackMessage);
}
