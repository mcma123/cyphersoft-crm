import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  Archive,
  ArchiveRestore,
  Building2,
  Download,
  GitMerge,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ArchiveScopeToggle, type ArchiveScope } from "@/components/archive-scope-toggle";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import { archiveSummary } from "../../../../convex/recordArchive.lib";
import { ImportDataButton } from "@/components/import-data-button";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  RecordMergeDialog,
  type MergeField,
  type MergePreview,
} from "@/components/record-merge-dialog";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { parseCurrency } from "@/core/utils/money";
import type { AccountFilter, AccountFilterColumn } from "@/features/accounts/application/filter-accounts";
import {
  accountViewSort,
  allAccountViewColumns,
  createDefaultAccountViewConfiguration,
  normalizeAccountViewConfiguration,
  withAccountViewSort,
} from "@/features/accounts/application/account-views";
import { ACCOUNT_SORT_OPTIONS } from "@/features/accounts/application/account-sort";
import { SortMenu, type ListSort } from "@/components/sort-menu";
import { accountImportColumns } from "@/features/accounts/ui/account-form";
import { accountTableColumns } from "@/features/accounts/ui/account-table-columns";
import { AccountsFilterPopover } from "@/features/accounts/ui/accounts-filter-popover";
import {
  useAccountMerge,
  useAccountsPage,
  useAccountViewCounts,
} from "@/features/accounts/ui/use-accounts-page";
import {
  readStoredAccountColumns,
  writeStoredAccountColumns,
} from "@/features/accounts/ui/use-visible-account-columns";
import {
  exportAccountsFile,
  type AccountExportFormat,
} from "@/features/accounts/infrastructure/export-accounts-file";
import {
  ownerSelectOptions,
  ownerSelectValue,
  ownerSelectionPayload,
  useAssignableOwners,
} from "@/hooks/use-assignable-owners";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useSession } from "@/lib/use-session";
import { toast } from "sonner";
import { showArchiveErrorToast } from "@/lib/archive-error-toast";
import { Route as AccountsRoute } from "@/routes/accounts";
import { DropdownOptionSelect } from "@/features/dropdown-options/ui/dropdown-option-select";

type AccountRow = ReturnType<typeof useAccountsPage>["rows"][number];

type AccountFormValues = {
  name: string;
  contactName: string;
  industry: string;
  website: string;
  city: string;
  employeeBand: string;
  // Selected owner: a CRM user id, or "legacy:<name>" for an unchanged non-user owner.
  ownerSelection: string;
  notes: string;
  dealsCount: string;
  openDeals: string;
  touchpoints: string;
  lastContactAt: string;
  totalValueZar: string;
};

const accountMergeFields: readonly MergeField[] = [
  { field: "name", label: "Account name" },
  { field: "contactName", label: "Primary contact" },
  { field: "industry", label: "Industry" },
  { field: "website", label: "Website" },
  { field: "city", label: "City" },
  { field: "employeeBand", label: "Employee band" },
  { field: "ownerName", label: "Owner" },
  { field: "dealsCount", label: "Deals count" },
  { field: "openDeals", label: "Open deals" },
  { field: "touchpoints", label: "Touchpoints" },
  { field: "lastContactAt", label: "Last contact" },
  { field: "totalValueZar", label: "Total value" },
  { field: "notes", label: "Notes" },
];

export function AccountsPage() {
  const navigate = useNavigate({ from: "/accounts" });
  const routeSearch = AccountsRoute.useSearch();
  const { can } = useSession();
  const canView = can("accounts");
  // Filters, search, visible columns, and archive scope live in the private saved-views workspace.
  const viewsWorkspace = useSavedViewsWorkspace({
    module: "accounts",
    enabled: canView,
    createDefault: createDefaultAccountViewConfiguration,
    normalize: normalizeAccountViewConfiguration,
  });
  const viewCounts = useAccountViewCounts(canView);
  const configuration = viewsWorkspace.activeConfiguration;
  const filters = configuration.filters;
  const searchText = configuration.searchText;
  const archiveScope = configuration.options.archiveScope;
  const visibleColumns = configuration.visibleColumns;
  const sort = accountViewSort(configuration);
  const debouncedSearch = useDebouncedValue(searchText);
  const {
    rows,
    summary,
    accountsForExport,
    createAccount,
    updateAccount,
    deleteAccount,
    deleteAccounts,
    setAccountsArchived,
    importAccounts,
  } = useAccountsPage(canView, filters, debouncedSearch, archiveScope, sort);
  const displayedColumns = accountTableColumns.filter((column) =>
    visibleColumns.includes(column.key),
  );
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountRow | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<AccountRow | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(() => new Set());
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const [pendingBulkAction, setPendingBulkAction] = useState<"archive" | "restore" | "delete" | null>(
    null,
  );
  const [isBulkWorking, setIsBulkWorking] = useState(false);
  const merge = useAccountMerge(Array.from(selectedAccountIds), isMergeOpen);

  const activeViewId = viewsWorkspace.activeViewId;
  const activeViewIdRef = useRef(activeViewId);
  activeViewIdRef.current = activeViewId;
  const updateConfigurationRef = useRef(viewsWorkspace.updateActiveConfiguration);
  updateConfigurationRef.current = viewsWorkspace.updateActiveConfiguration;

  // The temporary "All Accounts" workspace starts from browser-persisted column visibility.
  useEffect(() => {
    if (activeViewIdRef.current === null) {
      updateConfigurationRef.current({ visibleColumns: readStoredAccountColumns() });
    }
  }, []);

  // A route ?q= (e.g. from global search) opens the All Accounts workspace with that search.
  useEffect(() => {
    if (routeSearch.q !== undefined && activeViewIdRef.current !== null) {
      viewsWorkspace.activateView(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSearch.q]);

  useEffect(() => {
    if (activeViewId === null && routeSearch.q !== undefined && routeSearch.q !== searchText) {
      updateConfigurationRef.current({ searchText: routeSearch.q });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSearch.q, activeViewId]);

  // Switching views resets selection and the route search, which belongs to All Accounts only.
  useEffect(() => {
    setSelectionMode(false);
    setSelectedAccountIds(new Set());
    setIsMergeOpen(false);
    if (activeViewId !== null && routeSearch.q !== undefined) {
      void navigate({ search: { q: undefined }, replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeViewId]);

  function handleSearchChange(value: string) {
    viewsWorkspace.updateActiveConfiguration({ searchText: value });
    if (activeViewId === null) {
      void navigate({ search: { q: value.trim() ? value : undefined }, replace: true });
    } else if (routeSearch.q !== undefined) {
      void navigate({ search: { q: undefined }, replace: true });
    }
  }

  function setFilters(next: AccountFilter[]) {
    viewsWorkspace.updateActiveConfiguration({ filters: next });
  }

  function setSort(next: ListSort) {
    viewsWorkspace.updateActiveConfiguration((current) => withAccountViewSort(current, next));
  }

  function setVisibleColumns(columns: readonly AccountFilterColumn[]) {
    const ordered = allAccountViewColumns.filter((column) => columns.includes(column));
    const next = ordered.length > 0 ? ordered : [...allAccountViewColumns];
    viewsWorkspace.updateActiveConfiguration({ visibleColumns: next });
    if (activeViewId === null) writeStoredAccountColumns(next);
  }

  function resetVisibleColumns() {
    setVisibleColumns(allAccountViewColumns);
  }

  if (!canView) {
    return <NoAccess moduleName="Accounts" />;
  }

  const canCreate = can("accounts", "create");
  const canEdit = can("accounts", "edit");
  const canDelete = can("accounts", "delete");
  const canExport = can("organizations", "export");

  const isArchivedView = archiveScope === "archived";
  const selectedIds = rows.filter((row) => selectedAccountIds.has(row.id)).map((row) => row.id);
  const allRowsSelected = rows.length > 0 && rows.every((row) => selectedAccountIds.has(row.id));

  function changeArchiveScope(next: ArchiveScope) {
    viewsWorkspace.updateActiveConfiguration((current) => ({
      ...current,
      options: { ...current.options, archiveScope: next },
    }));
    setSelectionMode(false);
    setSelectedAccountIds(new Set());
  }

  function cancelSelection() {
    setSelectionMode(false);
    setSelectedAccountIds(new Set());
  }

  async function runBulkAction() {
    const action = pendingBulkAction;
    if (!action || !selectedIds.length) return;
    setIsBulkWorking(true);
    try {
      if (action === "delete") {
        const result = await deleteAccounts(selectedIds);
        toast.success("Accounts deleted", { description: `${result.deleted} removed.` });
      } else {
        const archived = action === "archive";
        const result = await setAccountsArchived(selectedIds, archived);
        toast.success(archived ? "Accounts archived" : "Accounts restored", {
          description: archiveSummary(result, archived),
        });
      }
      setSelectionMode(false);
      setSelectedAccountIds(new Set());
    } catch (error) {
      if (action === "archive" || action === "restore") {
        showArchiveErrorToast(error, {
          archived: action === "archive",
          fallback: "Failed to update the selected accounts.",
        });
      } else {
        toast.error("Bulk action failed", {
          description: normalizeError(error, "Failed to update the selected accounts.").message,
        });
      }
    } finally {
      setIsBulkWorking(false);
      setPendingBulkAction(null);
    }
  }

  function handleExport(format: AccountExportFormat) {
    try {
      exportAccountsFile(accountsForExport, format);
      toast.success(`Accounts exported as ${format === "xlsx" ? "Excel" : "CSV"}.`);
    } catch (error) {
      toast.error("Export failed", {
        description: error instanceof Error ? error.message : "Could not export accounts.",
      });
    }
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
              <p className="text-sm text-muted-foreground">
                Companies and organizations in your pipeline.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchText}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Search accounts…"
                aria-label="Search accounts"
                className="h-9 pl-9 pr-9"
              />
              {searchText ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  onClick={() => handleSearchChange("")}
                  aria-label="Clear account search"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
            <AccountsFilterPopover
              filters={filters}
              visibleColumns={visibleColumns}
              onFiltersChange={setFilters}
              onVisibleColumnsChange={setVisibleColumns}
              onResetVisibleColumns={resetVisibleColumns}
            />
            <SortMenu options={ACCOUNT_SORT_OPTIONS} value={sort} onChange={setSort} />
            <ArchiveScopeToggle value={archiveScope} onChange={changeArchiveScope} />
            {canEdit && !selectionMode ? (
              <StartSelectionButton
                label="Select accounts"
                disabled={!rows.length}
                onClick={() => {
                  setSelectionMode(true);
                  setSelectedAccountIds(new Set());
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
                    disabled={accountsForExport.length === 0}
                  >
                    <Download className="h-3.5 w-3.5" /> Export
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Export all accounts</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => handleExport("xlsx")}>
                    Excel workbook (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleExport("csv")}>
                    CSV file (.csv)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <ImportDataButton
              entityLabel="accounts"
              expectedColumns={accountImportColumns}
              onImport={importAccounts}
            />
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => setIsCreateOpen(true)}
              disabled={!canCreate}
            >
              New account
            </Button>
          </div>
        </div>

        <SavedViewsBar
          workspace={viewsWorkspace}
          noun={{ singular: "account", plural: "accounts" }}
          totalCount={viewCounts.total}
          viewCounts={viewCounts.byViewId}
        />

        {selectionMode && canEdit ? (
          <SelectionToolbar
            noun="account"
            selectedCount={selectedIds.length}
            selectableCount={rows.length}
            allSelected={allRowsSelected}
            onToggleAll={() =>
              setSelectedAccountIds(
                allRowsSelected ? new Set() : new Set(rows.map((row) => row.id)),
              )
            }
            onCancel={cancelSelection}
          >
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={!selectedIds.length || isBulkWorking}
              onClick={() => setPendingBulkAction(isArchivedView ? "restore" : "archive")}
            >
              {isArchivedView ? (
                <ArchiveRestore className="h-3.5 w-3.5" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
              {isArchivedView ? "Restore" : "Archive"} ({selectedIds.length})
            </Button>
            {canDelete ? (
              <Button
                size="sm"
                variant="destructive"
                className="gap-1.5"
                disabled={!selectedIds.length || isBulkWorking}
                onClick={() => setPendingBulkAction("delete")}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete ({selectedIds.length})
              </Button>
            ) : null}
            {canDelete && !isArchivedView ? (
              <Button
                size="sm"
                className="gap-1.5"
                onClick={() => setIsMergeOpen(true)}
                disabled={selectedAccountIds.size < 2 || selectedAccountIds.size > 3}
                title="Select two or three accounts"
              >
                <GitMerge className="h-3.5 w-3.5" />
                Merge selected ({selectedAccountIds.size})
              </Button>
            ) : null}
          </SelectionToolbar>
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total accounts
            </div>
            <div className="mt-1 text-2xl font-semibold">{summary.totalAccounts}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Open deals
            </div>
            <div className="mt-1 text-2xl font-semibold">{summary.openDeals}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total deals
            </div>
            <div className="mt-1 text-2xl font-semibold">{summary.totalDeals}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total touchpoints
            </div>
            <div className="mt-1 text-2xl font-semibold">{summary.totalTouchpoints}</div>
          </Card>
        </div>

        <Card className="overflow-x-auto">
          <Table className="min-w-max">
            <TableHeader>
              <TableRow>
                {selectionMode ? (
                  <TableHead className="w-12">
                    <Checkbox
                      checked={
                        allRowsSelected
                          ? true
                          : selectedAccountIds.size
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={(checked) =>
                        setSelectedAccountIds(
                          checked ? new Set(rows.map((row) => row.id)) : new Set(),
                        )
                      }
                      aria-label="Select all accounts"
                    />
                  </TableHead>
                ) : null}
                {displayedColumns.map((column) => (
                  <TableHead
                    key={column.key}
                    className="text-[11px] font-bold uppercase tracking-wider"
                  >
                    {column.label}
                  </TableHead>
                ))}
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((account) => (
                <TableRow
                  key={account.id}
                  className={selectedAccountIds.has(account.id) ? "bg-primary/10" : undefined}
                  onClick={() =>
                    selectionMode &&
                    setSelectedAccountIds((current) => {
                      const next = new Set(current);
                      if (next.has(account.id)) next.delete(account.id);
                      else next.add(account.id);
                      return next;
                    })
                  }
                >
                  {selectionMode ? (
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        checked={selectedAccountIds.has(account.id)}
                        onCheckedChange={() =>
                          setSelectedAccountIds((current) => {
                            const next = new Set(current);
                            if (next.has(account.id)) next.delete(account.id);
                            else next.add(account.id);
                            return next;
                          })
                        }
                        aria-label={`Select ${account.name}`}
                      />
                    </TableCell>
                  ) : null}
                  {displayedColumns.map((column) => (
                    <TableCell key={column.key} className={column.cellClassName}>
                      {column.render(account)}
                    </TableCell>
                  ))}
                  <TableCell>
                    <AccountActionsMenu
                      account={account}
                      canEdit={canEdit && !isArchivedView}
                      canDelete={canDelete}
                      onEdit={() => setEditingAccount(account)}
                      onDelete={() => setDeletingAccount(account)}
                    />
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={displayedColumns.length + 1 + (selectionMode ? 1 : 0)}
                    className="h-28 text-center text-muted-foreground"
                  >
                    {searchText.trim() || filters.length > 0
                      ? "No accounts match the current search and filters."
                      : isArchivedView
                        ? "No archived accounts."
                        : "No accounts are available."}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>
      </div>

      <AccountDialog
        open={isCreateOpen}
        title="New account"
        description="Create a company or organization record in the Convex database."
        onOpenChange={setIsCreateOpen}
        onSubmit={async (values) => {
          try {
            await createAccount(buildAccountPayload(values));
            toast.success("Account created", {
              description: `${values.name.trim()} was saved to the Convex database.`,
            });
            setIsCreateOpen(false);
          } catch (error) {
            throw normalizeError(error, "Failed to create account.");
          }
        }}
      />

      <AccountDialog
        open={!!editingAccount}
        title="Edit account"
        description="Update account information in the Convex database."
        account={editingAccount}
        onOpenChange={(open) => {
          if (!open) {
            setEditingAccount(null);
          }
        }}
        onSubmit={async (values) => {
          if (!editingAccount) {
            return;
          }

          try {
            await updateAccount({
              accountId: editingAccount.id as never,
              ...buildAccountPayload(values),
            });
            toast.success("Account updated", {
              description: `${values.name.trim()} was updated.`,
            });
            setEditingAccount(null);
          } catch (error) {
            throw normalizeError(error, "Failed to update account.");
          }
        }}
      />

      <AlertDialog
        open={!!deletingAccount}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingAccount(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete account?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingAccount
                ? `${deletingAccount.name} will be removed from the Convex database.`
                : "This account will be removed from the Convex database."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deletingAccount) {
                  return;
                }

                try {
                  await deleteAccount({ accountId: deletingAccount.id as never });
                  toast.success("Account deleted", {
                    description: `${deletingAccount.name} was removed.`,
                  });
                  setDeletingAccount(null);
                } catch (error) {
                  toast.error("Delete failed", {
                    description: normalizeError(error, "Failed to delete account.").message,
                  });
                }
              }}
            >
              Delete account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <BulkConfirmDialog
        open={Boolean(pendingBulkAction)}
        onOpenChange={(open) => {
          if (!open) setPendingBulkAction(null);
        }}
        title={
          pendingBulkAction === "delete"
            ? "Delete selected accounts?"
            : pendingBulkAction === "restore"
              ? "Restore selected accounts?"
              : "Archive selected accounts?"
        }
        description={
          pendingBulkAction === "delete"
            ? `${selectedIds.length} account${selectedIds.length === 1 ? "" : "s"} will be permanently removed.`
            : pendingBulkAction === "restore"
              ? `${selectedIds.length} account${selectedIds.length === 1 ? "" : "s"} will return to the active list.`
              : `${selectedIds.length} account${selectedIds.length === 1 ? "" : "s"} will be hidden from the active list, options, and exports. You can restore them from Archived. Sales users can archive only accounts they own.`
        }
        confirmLabel={
          pendingBulkAction === "delete"
            ? "Delete accounts"
            : pendingBulkAction === "restore"
              ? "Restore accounts"
              : "Archive accounts"
        }
        destructive={pendingBulkAction === "delete"}
        busy={isBulkWorking}
        confirmDisabled={!selectedIds.length}
        onConfirm={runBulkAction}
      />
      <RecordMergeDialog
        open={isMergeOpen}
        onOpenChange={setIsMergeOpen}
        entityLabel="accounts"
        preview={merge.preview as MergePreview | undefined}
        fields={accountMergeFields}
        onMerge={async (input) => {
          try {
            const result = await merge.merge(input);
            toast.success(`${result.mergedIds.length + 1} accounts merged`, {
              description: "Related records were moved to the master account.",
            });
            setSelectionMode(false);
            setSelectedAccountIds(new Set());
          } catch (error) {
            toast.error("Account merge failed", {
              description: normalizeError(error, "Failed to merge the selected accounts.").message,
            });
            throw error;
          }
        }}
      />
    </AppShell>
  );
}

function AccountActionsMenu({
  account,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: {
  account: AccountRow;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-7 w-7">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>{account.name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEdit} disabled={!canEdit}>
          <Pencil className="h-4 w-4" />
          Edit account
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onDelete}
          disabled={!canDelete}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
          Delete account
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountDialog({
  open,
  title,
  description,
  account,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  title: string;
  description: string;
  account?: AccountRow | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: AccountFormValues) => Promise<void>;
}) {
  const [values, setValues] = useState<AccountFormValues>(emptyAccountForm());
  const [error, setError] = useState<string | null>(null);
  const owners = useAssignableOwners(open);
  const legacyOwnerName = account?.ownerName ?? null;
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    setValues(
      account
        ? {
            name: account.name,
            contactName: account.contact === "-" ? "" : account.contactName,
            industry: account.industry,
            website: account.website,
            city: account.city,
            employeeBand: account.employeeBand,
            ownerSelection: "",
            notes: account.notes,
            dealsCount: `${account.dealsCount}`,
            openDeals: `${account.openDeals}`,
            touchpoints: `${account.touchpoints}`,
            lastContactAt: account.lastContact === "-" ? "" : account.lastContactAt,
            totalValueZar: `${account.totalValueZar}`,
          }
        : emptyAccountForm(),
    );
    setError(null);
  }, [account, open]);

  // Default the owner once the user list loads: the account's owner when editing, otherwise me.
  useEffect(() => {
    if (!open || !owners.length || values.ownerSelection) return;
    const initial = account
      ? ownerSelectValue(owners, null, account.ownerName)
      : (owners.find((owner) => owner.isCurrentUser)?.id ?? "");
    if (initial) setValues((current) => ({ ...current, ownerSelection: initial }));
  }, [account, open, owners, values.ownerSelection]);

  function setField(name: keyof AccountFormValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await onSubmit(values);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Failed to save account.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Account name">
              <Input
                value={values.name}
                onChange={(event) => setField("name", event.target.value)}
                placeholder="Company Pty Ltd"
              />
            </Field>
            <Field label="Contact name">
              <Input
                value={values.contactName}
                onChange={(event) => setField("contactName", event.target.value)}
                placeholder="Jane Doe"
              />
            </Field>
            <Field label="Industry">
              <DropdownOptionSelect
                field="accountIndustry"
                value={values.industry}
                onChange={(value) => setField("industry", value)}
                placeholder="Select an industry"
                emptyLabel="Not set"
              />
            </Field>
            <Field label="Website">
              <Input
                value={values.website}
                onChange={(event) => setField("website", event.target.value)}
                placeholder="company.co.za"
              />
            </Field>
            <Field label="City">
              <Input
                value={values.city}
                onChange={(event) => setField("city", event.target.value)}
                placeholder="Johannesburg"
              />
            </Field>
            <Field label="Company size">
              <DropdownOptionSelect
                field="accountEmployeeBand"
                value={values.employeeBand}
                onChange={(value) => setField("employeeBand", value)}
                placeholder="Select a company size"
                emptyLabel="Not set"
              />
            </Field>
            <Field label="Owner">
              <Select
                value={values.ownerSelection}
                onValueChange={(value) => setField("ownerSelection", value)}
              >
                <SelectTrigger aria-label="Owner">
                  <SelectValue placeholder="Select an owner" />
                </SelectTrigger>
                <SelectContent>
                  {ownerSelectOptions(owners, legacyOwnerName).map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Last contact">
              <Input
                value={values.lastContactAt}
                onChange={(event) => setField("lastContactAt", event.target.value)}
                placeholder="02 Apr"
              />
            </Field>
            <Field label="Deals">
              <Input
                type="number"
                min="0"
                value={values.dealsCount}
                onChange={(event) => setField("dealsCount", event.target.value)}
              />
            </Field>
            <Field label="Open deals">
              <Input
                type="number"
                min="0"
                value={values.openDeals}
                onChange={(event) => setField("openDeals", event.target.value)}
              />
            </Field>
            <Field label="Touchpoints">
              <Input
                type="number"
                min="0"
                value={values.touchpoints}
                onChange={(event) => setField("touchpoints", event.target.value)}
              />
            </Field>
            <Field label="Total value (ZAR)">
              <Input
                type="number"
                min="0"
                value={values.totalValueZar}
                onChange={(event) => setField("totalValueZar", event.target.value)}
              />
            </Field>
            <div className="md:col-span-2">
              <Field label="Notes">
                <Textarea
                  value={values.notes}
                  onChange={(event) => setField("notes", event.target.value)}
                  rows={4}
                />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              Save account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function emptyAccountForm(): AccountFormValues {
  return {
    name: "",
    contactName: "",
    industry: "",
    website: "",
    city: "",
    employeeBand: "",
    ownerSelection: "",
    notes: "",
    dealsCount: "0",
    openDeals: "0",
    touchpoints: "0",
    lastContactAt: "",
    totalValueZar: "0",
  };
}

function buildAccountPayload(values: AccountFormValues) {
  return {
    name: values.name,
    contactName: values.contactName,
    industry: values.industry,
    website: values.website,
    city: values.city,
    employeeBand: values.employeeBand,
    ownerName: ownerSelectionPayload(values.ownerSelection).ownerName,
    ownerUserId: ownerSelectionPayload(values.ownerSelection).ownerUserId as Id<"users"> | undefined,
    notes: values.notes,
    dealsCount: Number.parseInt(values.dealsCount || "0", 10) || 0,
    openDeals: Number.parseInt(values.openDeals || "0", 10) || 0,
    touchpoints: Number.parseInt(values.touchpoints || "0", 10) || 0,
    lastContactAt: values.lastContactAt,
    totalValueZar: parseCurrency(values.totalValueZar),
  };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {message}
    </div>
  );
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof ConvexError || error instanceof Error) {
    return new Error(error.message);
  }

  return new Error(fallbackMessage);
}
