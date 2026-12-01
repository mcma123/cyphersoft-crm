import { useEffect, useMemo } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { formatCurrency, parseCurrency } from "@/core/utils/money";
import type { ArchiveScope } from "../../../../convex/recordArchive.lib";
import type {
  AccountFilter,
  AccountFilterColumn,
} from "@/features/accounts/application/filter-accounts";
import { DEFAULT_LIST_SORT, sortRecords, type ListSort } from "../../../../convex/listSort.lib";
import { ACCOUNT_SORT_ACCESSORS, ACCOUNT_SORT_OPTIONS } from "@/features/accounts/application/account-sort";

function formatLastContact(value: string) {
  return value || "-";
}

function formatContact(value: string) {
  return value || "-";
}

function normalizeImportString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function useAccountsPage(
  canView: boolean,
  filters: readonly AccountFilter[] = [],
  search = "",
  archiveScope: ArchiveScope = "active",
  sort: ListSort = DEFAULT_LIST_SORT,
) {
  const overview = useQuery(
    api.accounts.getOverview,
    canView
      ? { filters: filters.map((filter) => ({ ...filter })), search: search.trim(), archiveScope }
      : "skip",
  );
  const accountsForExport = useQuery(api.accounts.listAccountsForExport, canView ? {} : "skip");
  const ensureSeedData = useMutation(api.accounts.ensureSeedData);
  const createAccount = useMutation(api.accounts.createAccount);
  const updateAccount = useMutation(api.accounts.updateAccount);
  const deleteAccount = useMutation(api.accounts.deleteAccount);
  const deleteAccountsMutation = useMutation(api.accounts.deleteAccounts);
  const setAccountsArchivedMutation = useMutation(api.accounts.setAccountsArchived);

  // Backend mutations accept at most 100 ids; larger selections are sent in batches.
  async function setAccountsArchived(accountIds: string[], archived: boolean) {
    const totals = { affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < accountIds.length; index += 100) {
      const result = await setAccountsArchivedMutation({
        accountIds: accountIds.slice(index, index + 100) as never,
        archived,
      });
      totals.affected += result.affected;
      totals.unchanged += result.unchanged;
      totals.forbidden += result.forbidden;
    }
    return totals;
  }

  async function deleteAccounts(accountIds: string[]) {
    let deleted = 0;
    for (let index = 0; index < accountIds.length; index += 100) {
      deleted += (
        await deleteAccountsMutation({ accountIds: accountIds.slice(index, index + 100) as never })
      ).deleted;
    }
    return { deleted };
  }
  const importAccounts = useMutation(api.accounts.importAccounts);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData().catch(() => {});
  }, [canView, ensureSeedData]);

  // The whole filtered list is loaded, so the chosen sort is applied client-side.
  const sortedAccounts = useMemo(
    () => sortRecords(overview?.accounts ?? [], sort, ACCOUNT_SORT_OPTIONS, ACCOUNT_SORT_ACCESSORS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [overview?.accounts, sort.key, sort.dir],
  );

  const rows = sortedAccounts.map((account) => ({
    id: account.id,
    name: account.name,
    contact: formatContact(account.contactName),
    contactName: account.contactName,
    dealsCount: account.dealsCount,
    dealsLabel: `${account.dealsCount}`,
    openDeals: account.openDeals,
    openDealsLabel: `${account.openDeals} open`,
    touchpoints: account.touchpoints,
    lastContact: formatLastContact(account.lastContactAt),
    lastContactAt: account.lastContactAt,
    totalValue: formatCurrency(account.totalValueZar),
    totalValueZar: account.totalValueZar,
    owner: account.ownerName,
    ownerName: account.ownerName,
    industry: account.industry,
    city: account.city,
    website: account.website,
    employeeBand: account.employeeBand,
    notes: account.notes,
    archivedAt: account.archivedAt,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  }));

  return {
    summary: overview?.summary ?? {
      totalAccounts: 0,
      openDeals: 0,
      totalDeals: 0,
      totalTouchpoints: 0,
    },
    rows,
    accountsForExport: accountsForExport ?? [],
    createAccount,
    updateAccount,
    deleteAccount,
    deleteAccounts,
    setAccountsArchived,
    importAccounts: async (rowsToImport: Record<string, unknown>[]) =>
      importAccounts({
        rows: rowsToImport.map((row) => ({
          name: normalizeImportString(row.name),
          industry: normalizeImportString(row.industry),
          website: normalizeImportString(row.website),
          city: normalizeImportString(row.city),
          employeeBand: normalizeImportString(row.employees),
          totalValueZar: parseCurrency(
            typeof row.revenue === "string" || typeof row.revenue === "number" ? row.revenue : 0,
          ),
          openDeals:
            typeof row.openDeals === "number"
              ? row.openDeals
              : Number.parseInt(String(row.openDeals ?? "0"), 10) || 0,
          ownerName: normalizeImportString(row.owner),
        })),
      }),
  };
}

// Counts for "All Accounts" and each saved Account view (same filtering as the list).
export function useAccountViewCounts(enabled: boolean) {
  const counts = useQuery(api.accounts.getSavedViewCounts, enabled ? {} : "skip");
  return {
    total: counts?.total,
    byViewId: Object.fromEntries((counts?.views ?? []).map((view) => [String(view.viewId), view.total])) as Record<
      string,
      number | undefined
    >,
  };
}

export function useAccountFilterOptions(column: AccountFilterColumn, enabled: boolean) {
  return useQuery(api.accounts.listAccountFilterOptions, enabled ? { column } : "skip");
}

export function useAccountMerge(recordIds: string[], enabled: boolean) {
  const preview = useQuery(
    api.accounts.getMergePreview,
    enabled ? { recordIds: recordIds as never } : "skip",
  );
  const mergeMutation = useMutation(api.accounts.mergeAccounts);
  return {
    preview,
    merge: (input: {
      masterId: string;
      fieldChoices: Array<{ field: string; sourceId: string }>;
      confirmWeakMatch: boolean;
    }) =>
      mergeMutation({
        recordIds: recordIds as never,
        masterId: input.masterId as never,
        fieldChoices: input.fieldChoices as never,
        confirmWeakMatch: input.confirmWeakMatch,
      }),
  };
}
