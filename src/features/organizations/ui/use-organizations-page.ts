import { useCallback, useEffect, useState } from "react";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { ORGANIZATION_STATUSES, ORGANIZATION_TYPES, type Organization } from "@/features/organizations/domain/organization";
import { useSession } from "@/lib/use-session";
import { ownerSelectionPayload } from "@/hooks/use-assignable-owners";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  deduplicateOrganizationImportRows,
  mapOrganizationImportRow,
} from "@/features/organizations/application/organization-spreadsheet";
import {
  DEFAULT_ORGANIZATION_PAGE_SIZE,
  ORGANIZATION_PAGE_SIZE_OPTIONS,
  type OrganizationPageSize,
} from "@/features/organizations/application/organization-pagination";
import { reassignOrganizationsInBatches } from "@/features/organizations/application/organization-reassignment";
import type { ArchiveScope } from "@/components/archive-scope-toggle";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import {
  createDefaultOrganizationViewConfiguration,
  normalizeOrganizationViewConfiguration,
  organizationViewArchiveScope,
  organizationViewFilter,
  organizationViewSort,
  withOrganizationViewArchiveScope,
  withOrganizationViewFilter,
  withOrganizationViewSort,
  type OrganizationViewFilterColumn,
} from "@/features/organizations/application/organization-views";
import { ORGANIZATION_SORT_OPTIONS } from "@/features/organizations/application/organization-sort";
import type { ListSort } from "../../../../convex/listSort.lib";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";

const ARCHIVE_BATCH_SIZE = 100;

type OrganizationSummary = {
  totalOrganizations: number;
  activeCustomers: number;
  engaged: number;
  atRisk: number;
  totalLearners: number;
};

type OrganizationFilters = {
  regions: string[];
  owners: string[];
  types: readonly string[];
  statuses: readonly string[];
};

export type OrganizationContactDetail = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  title: string | null;
  position: string;
  decisionRole: string | null;
  influenceLevel: string | null;
  isPrimaryForOrganization: boolean;
  email: string | null;
  phone: string | null;
  mobile: string | null;
};

type OrganizationDemoDetail = {
  id: string;
  scheduledDate: string;
  scheduledTime: string;
  type: string;
  status: string;
  productLabel: string;
  nextAction: string | null;
};

type OrganizationDealDetail = {
  id: string;
  name: string;
  stage: string;
  status: string;
  value: number;
  probability: number;
  closeDate: string;
};

type OrganizationDecisionProcessDetail = {
  id: string;
  initiator: string;
  evaluator: string;
  budgetOwner: string;
  signOff: string;
  influencer: string;
  process: string;
  expectedDecisionAt: string | null;
  risks: string | null;
} | null;

export type OrganizationDetailResult = {
  organization: Organization;
  contacts: OrganizationContactDetail[];
  demos: OrganizationDemoDetail[];
  deals: OrganizationDealDetail[];
  decisionProcess: OrganizationDecisionProcessDetail;
} | null;

type ListOrganizationsResult = {
  organizations: Organization[];
  totalCount: number;
  continueCursor: string;
  isDone: boolean;
  summary: OrganizationSummary;
  filters: OrganizationFilters;
};

/** `linkedOrganizationId` (from `/organizations?organization=<id>`) opens that organization even when it is not on the current page. */
export function useOrganizationsPage(linkedOrganizationId?: string) {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("organizations", "view");
  const canCreate = can("organizations", "create");
  const canEdit = can("organizations", "edit");
  const canDelete = can("organizations", "delete");
  const canAssign = can("organizations", "assign");
  // Search, filters, page size, and Active/Archived scope live in the active saved view
  // (or the temporary All Organizations workspace).
  const viewsWorkspace = useSavedViewsWorkspace({
    module: "organizations",
    enabled: canView,
    createDefault: createDefaultOrganizationViewConfiguration,
    normalize: normalizeOrganizationViewConfiguration,
  });
  const viewCountsResult = useQuery(api.organizations.getSavedViewCounts, canView ? {} : "skip");
  const configuration = viewsWorkspace.activeConfiguration;
  const { updateActiveConfiguration } = viewsWorkspace;
  // Several regions may be picked; an organization in any of them matches.
  const regions = regionValues(configuration.filters);
  // Stable effect dependency (the array is rebuilt every render).
  const regionsKey = regions.join("|");
  const type = organizationViewFilter(configuration, "type");
  const status = organizationViewFilter(configuration, "status");
  const ownerName = organizationViewFilter(configuration, "ownerName");
  const archiveScope: ArchiveScope = organizationViewArchiveScope(configuration);
  const query = configuration.searchText;
  const pageSize = (configuration.pageSize ?? DEFAULT_ORGANIZATION_PAGE_SIZE) as OrganizationPageSize;
  const setFilter = (column: OrganizationViewFilterColumn) => (value: string) =>
    updateActiveConfiguration((current) => withOrganizationViewFilter(current, column, value));
  const setRegions = (next: string[]) =>
    updateActiveConfiguration((current) => ({ ...current, filters: withRegionValues(current.filters, next) }));
  const setType = setFilter("type");
  const setStatus = setFilter("status");
  const setOwnerName = setFilter("ownerName");
  const setArchiveScope = (scope: ArchiveScope) =>
    updateActiveConfiguration((current) => withOrganizationViewArchiveScope(current, scope));
  const setQuery = (value: string) => updateActiveConfiguration({ searchText: value });
  // The sort is stored in the active view and applied server-side before pagination.
  const sort = organizationViewSort(configuration);
  const sortArg = { key: sort.key, dir: sort.dir };
  const setSort = (value: ListSort) => updateActiveConfiguration((current) => withOrganizationViewSort(current, value));
  const [selectedId, setSelectedId] = useState<string | null>(linkedOrganizationId ?? null);
  useEffect(() => {
    if (linkedOrganizationId) setSelectedId(linkedOrganizationId);
  }, [linkedOrganizationId]);
  const [pageIndex, setPageIndex] = useState(0);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  const cursor = cursorHistory[pageIndex] ?? null;

  const resetPagination = useCallback(() => {
    setPageIndex(0);
    setCursorHistory([null]);
  }, []);

  const overview = useQuery(
    api.organizations.listOrganizations,
    canView
      ? {
          cursor,
          pageSize,
          search: query || undefined,
          regions: regions.length ? regions : undefined,
          type: type === "all" ? undefined : type,
          status: status === "all" ? undefined : status,
          ownerName: ownerName === "all" ? undefined : ownerName,
          archiveScope,
          sort: sortArg,
        }
      : "skip",
  ) as ListOrganizationsResult | undefined;

  const organizationDetail = useQuery(
    api.organizations.getOrganizationDetail,
    canView && selectedId ? { organizationId: selectedId as never } : "skip",
  ) as OrganizationDetailResult | undefined;

  const selectableOrganizations = useQuery(
    api.organizations.listOrganizationIds,
    canView && (canAssign || canDelete || canEdit)
      ? {
          search: query || undefined,
          regions: regions.length ? regions : undefined,
          type: type === "all" ? undefined : type,
          status: status === "all" ? undefined : status,
          ownerName: ownerName === "all" ? undefined : ownerName,
          archiveScope,
          sort: sortArg,
        }
      : "skip",
  );
  const assignableOwners = useQuery(
    api.organizations.listAssignableOrganizationOwners,
    canAssign ? {} : "skip",
  );

  const ensureSeedData = useMutation(api.organizations.ensureSeedData);
  const createOrganization = useMutation(api.organizations.createOrganization);
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const setOrganizationsArchived = useMutation(api.organizations.setOrganizationsArchived);
  const archiveLinkedLeads = useMutation(api.recordArchives.archiveLinkedLeads);
  const importOrganizations = useMutation(api.organizations.importOrganizations);
  const deleteOrganizations = useMutation(api.organizations.deleteOrganizations);
  const reassignOrganizations = useMutation(api.organizations.reassignOrganizations);
  const bulkUpdateOrganizationFields = useMutation(api.organizations.bulkUpdateOrganizationFields);

  const organizations = overview?.organizations ?? [];
  const filters = overview?.filters ?? {
    regions: [],
    owners: [],
    types: ORGANIZATION_TYPES,
    statuses: ORGANIZATION_STATUSES,
  };
  const summary = overview?.summary ?? {
    totalOrganizations: 0,
    activeCustomers: 0,
    engaged: 0,
    atRisk: 0,
    totalLearners: 0,
  };
  const totalCount = overview?.totalCount ?? 0;

  useEffect(() => {
    resetPagination();
  }, [
    archiveScope,
    ownerName,
    pageSize,
    query,
    regionsKey,
    resetPagination,
    sort.dir,
    sort.key,
    status,
    type,
    viewsWorkspace.activeViewId,
  ]);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  useEffect(() => {
    // A deep-linked organization stays open even when it is not on the current page; its detail loads by id.
    if (selectedId && selectedId === linkedOrganizationId) return;
    if (!organizations.length) {
      if (selectedId !== null) {
        setSelectedId(null);
      }
      return;
    }

    if (!selectedId || !organizations.some((organization) => organization.id === selectedId)) {
      setSelectedId(organizations[0]?.id ?? null);
    }
  }, [organizations, selectedId]);

  async function handleCreateOrganization(values: Record<string, string>) {
    await createOrganization(buildOrganizationPayload(values));
  }

  async function handleUpdateOrganization(organizationId: string, values: Record<string, string>) {
    await updateOrganization({
      organizationId: organizationId as never,
      ...buildOrganizationPayload(values),
    });
  }

  async function handleSetOrganizationsArchived(organizationIds: string[], archived: boolean) {
    const uniqueIds = Array.from(new Set(organizationIds));
    const totals = { affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < uniqueIds.length; index += ARCHIVE_BATCH_SIZE) {
      const result = await setOrganizationsArchived({
        organizationIds: uniqueIds.slice(index, index + ARCHIVE_BATCH_SIZE) as never,
        archived,
      });
      totals.affected += result.affected;
      totals.unchanged += result.unchanged;
      totals.forbidden += result.forbidden;
    }
    if (selectedId && uniqueIds.includes(selectedId)) {
      setSelectedId(null);
    }
    return totals;
  }

  async function handleBulkUpdateOrganizationFields(organizationIds: string[], updates: BulkFieldUpdate[]) {
    return runBulkUpdateInBatches(organizationIds, (batch) =>
      bulkUpdateOrganizationFields({ organizationIds: batch as never, updates }),
    );
  }

  async function handleArchiveLinkedLeads(organizationIds: string[]) {
    const uniqueIds = Array.from(new Set(organizationIds));
    const totals = { linked: 0, affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < uniqueIds.length; index += ARCHIVE_BATCH_SIZE) {
      const result = await archiveLinkedLeads({
        source: "organization",
        ids: uniqueIds.slice(index, index + ARCHIVE_BATCH_SIZE),
      });
      totals.linked += result.linked;
      totals.affected += result.affected;
      totals.unchanged += result.unchanged;
      totals.forbidden += result.forbidden;
    }
    return totals;
  }

  async function handleImportOrganizations(rows: Record<string, unknown>[]) {
    const totals = { created: 0, updated: 0, duplicates: 0, skipped: 0, conflicts: 0, total: 0 };
    const deduplicated = deduplicateOrganizationImportRows(rows.map(mapOrganizationImportRow));
    totals.duplicates = deduplicated.duplicates;
    totals.total = deduplicated.duplicates;
    for (let index = 0; index < deduplicated.rows.length; index += 100) {
      const result = await importOrganizations({ rows: deduplicated.rows.slice(index, index + 100) });
      totals.created += result.created;
      totals.updated += result.updated;
      totals.duplicates += result.duplicates;
      totals.skipped += result.skipped;
      totals.conflicts += result.conflicts;
      totals.total += result.total;
    }
    return totals;
  }

  async function handleDeleteOrganizations(organizationIds: string[]) {
    if (selectedId && organizationIds.includes(selectedId)) {
      setSelectedId(null);
    }

    let deleted = 0;
    let deletedContacts = 0;
    let preservedContacts = 0;
    let deletedDemos = 0;
    for (let index = 0; index < organizationIds.length; index += 25) {
      const result = await deleteOrganizations({
        organizationIds: organizationIds.slice(index, index + 25) as never,
      });
      deleted += result.deleted;
      deletedContacts += result.deletedContacts;
      preservedContacts += result.preservedContacts;
      deletedDemos += result.deletedDemos;
    }
    return { deleted, deletedContacts, preservedContacts, deletedDemos };
  }

  async function handleReassignOrganizations(organizationIds: string[], ownerUserId: string) {
    const result = await reassignOrganizationsInBatches(
      organizationIds,
      ownerUserId,
      (batchOrganizationIds, batchOwnerUserId) =>
        reassignOrganizations({
          organizationIds: batchOrganizationIds as never,
          ownerUserId: batchOwnerUserId as never,
        }),
    );
    resetPagination();
    return result;
  }

  function goToPreviousPage() {
    setPageIndex((current) => Math.max(0, current - 1));
  }

  function goToNextPage() {
    if (!overview || overview.isDone) {
      return;
    }

    const nextIndex = pageIndex + 1;
    setCursorHistory((current) => {
      const next = current.slice(0, nextIndex);
      next[nextIndex] = overview.continueCursor;
      return next;
    });
    setPageIndex(nextIndex);
  }

  function changePageSize(nextPageSize: OrganizationPageSize) {
    if (nextPageSize === pageSize) {
      return;
    }

    updateActiveConfiguration({ pageSize: nextPageSize });
    resetPagination();
  }

  return {
    canView,
    canCreate,
    canEdit,
    canDelete,
    canAssign,
    isSessionLoading,
    regions,
    regionsKey,
    setRegions,
    type,
    setType,
    status,
    setStatus,
    ownerName,
    setOwnerName,
    archiveScope,
    setArchiveScope,
    sort,
    setSort,
    sortOptions: ORGANIZATION_SORT_OPTIONS,
    viewsWorkspace,
    savedViewTotal: viewCountsResult?.total,
    savedViewCounts: Object.fromEntries(
      (viewCountsResult?.views ?? []).map((item) => [String(item.viewId), item.total]),
    ) as Record<string, number | undefined>,
    selectedId,
    setSelectedId,
    query,
    setQuery,
    organizations,
    totalCount,
    selectableOrganizationIds: selectableOrganizations?.organizationIds.map(String) ?? [],
    selectableOrganizationTotal: selectableOrganizations?.total ?? 0,
    isSelectableOrganizationsLoading:
      canView && (canAssign || canDelete || canEdit) && selectableOrganizations === undefined,
    assignableOwners: assignableOwners ?? [],
    isAssignableOwnersLoading: canAssign && assignableOwners === undefined,
    filters,
    summary,
    organizationDetail,
    pageNumber: pageIndex + 1,
    pageSize,
    pageSizeOptions: ORGANIZATION_PAGE_SIZE_OPTIONS,
    pageStart: organizations.length ? pageIndex * pageSize + 1 : 0,
    pageEnd: organizations.length ? pageIndex * pageSize + organizations.length : 0,
    canGoPrevious: pageIndex > 0,
    canGoNext: overview ? !overview.isDone : false,
    goToPreviousPage,
    goToNextPage,
    changePageSize,
    resetPagination,
    handleCreateOrganization,
    handleUpdateOrganization,
    handleSetOrganizationsArchived,
    handleArchiveLinkedLeads,
    handleBulkUpdateOrganizationFields,
    handleImportOrganizations,
    handleDeleteOrganizations,
    handleReassignOrganizations,
  };
}

function ownerPayload(value: string | undefined) {
  const selection = ownerSelectionPayload(value);
  return {
    ownerName: selection.ownerName,
    ownerUserId: selection.ownerUserId as Id<"users"> | undefined,
  };
}

function buildOrganizationPayload(values: Record<string, string>) {
  const splitList = (value: string) =>
    value
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);

  const nonNegativeNumber = (value: string | undefined) => {
    const parsed = Number(value ?? "0");
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };

  return {
    name: values.name,
    type: values.type || undefined,
    status: values.status || undefined,
    location: values.location,
    region: values.region,
    website: values.website || undefined,
    phone: values.phone || undefined,
    email: values.email || undefined,
    sizeLabel: values.size || undefined,
    learnerCount: nonNegativeNumber(values.learners),
    gradeBands: splitList(values.grades ?? ""),
    currentSolutions: splitList(values.currentSolutions ?? ""),
    ...ownerPayload(values.owner),
    notes: values.notes || undefined,
    lastContactAt: values.lastContactAt || undefined,
    nextFollowUpAt: values.nextFollowUpAt || undefined,
    contactName: values.contactName || undefined,
    dealsCount: nonNegativeNumber(values.dealsCount),
    openDeals: nonNegativeNumber(values.openDeals),
    touchpoints: nonNegativeNumber(values.touchpoints),
    totalValueZar: nonNegativeNumber(values.totalValueZar),
    industry: values.industry || undefined,
    city: values.city || undefined,
    employeeBand: values.employeeBand || undefined,
    terms: (values.terms || undefined) as "Third term" | "Fourth term" | undefined,
  };
}
