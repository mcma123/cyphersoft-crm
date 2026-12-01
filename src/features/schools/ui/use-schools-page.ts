import { useCallback, useEffect, useState } from "react";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { SCHOOL_STATUSES, SCHOOL_TYPES, type School } from "@/features/schools/domain/school";
import { useSession } from "@/lib/use-session";
import { ownerSelectionPayload } from "@/hooks/use-assignable-owners";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  deduplicateSchoolImportRows,
  mapSchoolImportRow,
} from "@/features/schools/application/school-spreadsheet";
import {
  DEFAULT_SCHOOL_PAGE_SIZE,
  SCHOOL_PAGE_SIZE_OPTIONS,
  type SchoolPageSize,
} from "@/features/schools/application/school-pagination";
import { reassignSchoolsInBatches } from "@/features/schools/application/school-reassignment";
import type { ArchiveScope } from "@/components/archive-scope-toggle";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import {
  createDefaultSchoolViewConfiguration,
  normalizeSchoolViewConfiguration,
  schoolViewArchiveScope,
  schoolViewFilter,
  schoolViewSort,
  withSchoolViewArchiveScope,
  withSchoolViewFilter,
  withSchoolViewSort,
  type SchoolViewFilterColumn,
} from "@/features/schools/application/school-views";
import { SCHOOL_SORT_OPTIONS } from "@/features/schools/application/school-sort";
import type { ListSort } from "../../../../convex/listSort.lib";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";

const ARCHIVE_BATCH_SIZE = 100;

type SchoolSummary = {
  totalSchools: number;
  activeCustomers: number;
  engaged: number;
  atRisk: number;
  totalLearners: number;
};

type SchoolFilters = {
  regions: string[];
  owners: string[];
  types: readonly string[];
  statuses: readonly string[];
};

export type SchoolContactDetail = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  title: string | null;
  position: string;
  decisionRole: string | null;
  influenceLevel: string | null;
  isPrimaryForSchool: boolean;
  email: string | null;
  phone: string | null;
  mobile: string | null;
};

type SchoolDemoDetail = {
  id: string;
  scheduledDate: string;
  scheduledTime: string;
  type: string;
  status: string;
  productLabel: string;
  nextAction: string | null;
};

type SchoolDealDetail = {
  id: string;
  name: string;
  stage: string;
  status: string;
  value: number;
  probability: number;
  closeDate: string;
};

type SchoolDecisionProcessDetail = {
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

export type SchoolDetailResult = {
  school: School;
  contacts: SchoolContactDetail[];
  demos: SchoolDemoDetail[];
  deals: SchoolDealDetail[];
  decisionProcess: SchoolDecisionProcessDetail;
} | null;

type ListSchoolsResult = {
  schools: School[];
  totalCount: number;
  continueCursor: string;
  isDone: boolean;
  summary: SchoolSummary;
  filters: SchoolFilters;
};

/** `linkedSchoolId` (from `/schools?school=<id>`) opens that school even when it is not on the current page. */
export function useSchoolsPage(linkedSchoolId?: string) {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("schools", "view");
  const canCreate = can("schools", "create");
  const canEdit = can("schools", "edit");
  const canDelete = can("schools", "delete");
  const canAssign = can("schools", "assign");
  // Search, filters, page size, and Active/Archived scope live in the active saved view
  // (or the temporary All Schools workspace).
  const viewsWorkspace = useSavedViewsWorkspace({
    module: "schools",
    enabled: canView,
    createDefault: createDefaultSchoolViewConfiguration,
    normalize: normalizeSchoolViewConfiguration,
  });
  const viewCountsResult = useQuery(api.schools.getSavedViewCounts, canView ? {} : "skip");
  const configuration = viewsWorkspace.activeConfiguration;
  const { updateActiveConfiguration } = viewsWorkspace;
  // Several regions may be picked; a school in any of them matches.
  const regions = regionValues(configuration.filters);
  // Stable effect dependency (the array is rebuilt every render).
  const regionsKey = regions.join("|");
  const type = schoolViewFilter(configuration, "type");
  const status = schoolViewFilter(configuration, "status");
  const ownerName = schoolViewFilter(configuration, "ownerName");
  const archiveScope: ArchiveScope = schoolViewArchiveScope(configuration);
  const query = configuration.searchText;
  const pageSize = (configuration.pageSize ?? DEFAULT_SCHOOL_PAGE_SIZE) as SchoolPageSize;
  const setFilter = (column: SchoolViewFilterColumn) => (value: string) =>
    updateActiveConfiguration((current) => withSchoolViewFilter(current, column, value));
  const setRegions = (next: string[]) =>
    updateActiveConfiguration((current) => ({ ...current, filters: withRegionValues(current.filters, next) }));
  const setType = setFilter("type");
  const setStatus = setFilter("status");
  const setOwnerName = setFilter("ownerName");
  const setArchiveScope = (scope: ArchiveScope) =>
    updateActiveConfiguration((current) => withSchoolViewArchiveScope(current, scope));
  const setQuery = (value: string) => updateActiveConfiguration({ searchText: value });
  // The sort is stored in the active view and applied server-side before pagination.
  const sort = schoolViewSort(configuration);
  const sortArg = { key: sort.key, dir: sort.dir };
  const setSort = (value: ListSort) => updateActiveConfiguration((current) => withSchoolViewSort(current, value));
  const [selectedId, setSelectedId] = useState<string | null>(linkedSchoolId ?? null);
  useEffect(() => {
    if (linkedSchoolId) setSelectedId(linkedSchoolId);
  }, [linkedSchoolId]);
  const [pageIndex, setPageIndex] = useState(0);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  const cursor = cursorHistory[pageIndex] ?? null;

  const resetPagination = useCallback(() => {
    setPageIndex(0);
    setCursorHistory([null]);
  }, []);

  const overview = useQuery(
    api.schools.listSchools,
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
  ) as ListSchoolsResult | undefined;

  const schoolDetail = useQuery(
    api.schools.getSchoolDetail,
    canView && selectedId ? { schoolId: selectedId as never } : "skip",
  ) as SchoolDetailResult | undefined;

  const selectableSchools = useQuery(
    api.schools.listSchoolIds,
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
    api.schools.listAssignableSchoolOwners,
    canAssign ? {} : "skip",
  );

  const ensureSeedData = useMutation(api.schools.ensureSeedData);
  const createSchool = useMutation(api.schools.createSchool);
  const updateSchool = useMutation(api.schools.updateSchool);
  const setSchoolsArchived = useMutation(api.schools.setSchoolsArchived);
  const archiveLinkedLeads = useMutation(api.recordArchives.archiveLinkedLeads);
  const importSchools = useMutation(api.schools.importSchools);
  const deleteSchools = useMutation(api.schools.deleteSchools);
  const reassignSchools = useMutation(api.schools.reassignSchools);
  const bulkUpdateSchoolFields = useMutation(api.schools.bulkUpdateSchoolFields);

  const schools = overview?.schools ?? [];
  const filters = overview?.filters ?? {
    regions: [],
    owners: [],
    types: SCHOOL_TYPES,
    statuses: SCHOOL_STATUSES,
  };
  const summary = overview?.summary ?? {
    totalSchools: 0,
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
    // A deep-linked school stays open even when it is not on the current page; its detail loads by id.
    if (selectedId && selectedId === linkedSchoolId) return;
    if (!schools.length) {
      if (selectedId !== null) {
        setSelectedId(null);
      }
      return;
    }

    if (!selectedId || !schools.some((school) => school.id === selectedId)) {
      setSelectedId(schools[0]?.id ?? null);
    }
  }, [schools, selectedId]);

  async function handleCreateSchool(values: Record<string, string>) {
    await createSchool(buildSchoolPayload(values));
  }

  async function handleUpdateSchool(schoolId: string, values: Record<string, string>) {
    await updateSchool({
      schoolId: schoolId as never,
      ...buildSchoolPayload(values),
    });
  }

  async function handleSetSchoolsArchived(schoolIds: string[], archived: boolean) {
    const uniqueIds = Array.from(new Set(schoolIds));
    const totals = { affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < uniqueIds.length; index += ARCHIVE_BATCH_SIZE) {
      const result = await setSchoolsArchived({
        schoolIds: uniqueIds.slice(index, index + ARCHIVE_BATCH_SIZE) as never,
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

  async function handleBulkUpdateSchoolFields(schoolIds: string[], updates: BulkFieldUpdate[]) {
    return runBulkUpdateInBatches(schoolIds, (batch) =>
      bulkUpdateSchoolFields({ schoolIds: batch as never, updates }),
    );
  }

  async function handleArchiveLinkedLeads(schoolIds: string[]) {
    const uniqueIds = Array.from(new Set(schoolIds));
    const totals = { linked: 0, affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < uniqueIds.length; index += ARCHIVE_BATCH_SIZE) {
      const result = await archiveLinkedLeads({
        source: "school",
        ids: uniqueIds.slice(index, index + ARCHIVE_BATCH_SIZE),
      });
      totals.linked += result.linked;
      totals.affected += result.affected;
      totals.unchanged += result.unchanged;
      totals.forbidden += result.forbidden;
    }
    return totals;
  }

  async function handleImportSchools(rows: Record<string, unknown>[]) {
    const totals = { created: 0, updated: 0, duplicates: 0, skipped: 0, conflicts: 0, total: 0 };
    const deduplicated = deduplicateSchoolImportRows(rows.map(mapSchoolImportRow));
    totals.duplicates = deduplicated.duplicates;
    totals.total = deduplicated.duplicates;
    for (let index = 0; index < deduplicated.rows.length; index += 100) {
      const result = await importSchools({ rows: deduplicated.rows.slice(index, index + 100) });
      totals.created += result.created;
      totals.updated += result.updated;
      totals.duplicates += result.duplicates;
      totals.skipped += result.skipped;
      totals.conflicts += result.conflicts;
      totals.total += result.total;
    }
    return totals;
  }

  async function handleDeleteSchools(schoolIds: string[]) {
    if (selectedId && schoolIds.includes(selectedId)) {
      setSelectedId(null);
    }

    let deleted = 0;
    let deletedContacts = 0;
    let preservedContacts = 0;
    let deletedDemos = 0;
    for (let index = 0; index < schoolIds.length; index += 25) {
      const result = await deleteSchools({
        schoolIds: schoolIds.slice(index, index + 25) as never,
      });
      deleted += result.deleted;
      deletedContacts += result.deletedContacts;
      preservedContacts += result.preservedContacts;
      deletedDemos += result.deletedDemos;
    }
    return { deleted, deletedContacts, preservedContacts, deletedDemos };
  }

  async function handleReassignSchools(schoolIds: string[], ownerUserId: string) {
    const result = await reassignSchoolsInBatches(
      schoolIds,
      ownerUserId,
      (batchSchoolIds, batchOwnerUserId) =>
        reassignSchools({
          schoolIds: batchSchoolIds as never,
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

  function changePageSize(nextPageSize: SchoolPageSize) {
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
    sortOptions: SCHOOL_SORT_OPTIONS,
    viewsWorkspace,
    savedViewTotal: viewCountsResult?.total,
    savedViewCounts: Object.fromEntries(
      (viewCountsResult?.views ?? []).map((item) => [String(item.viewId), item.total]),
    ) as Record<string, number | undefined>,
    selectedId,
    setSelectedId,
    query,
    setQuery,
    schools,
    totalCount,
    selectableSchoolIds: selectableSchools?.schoolIds.map(String) ?? [],
    selectableSchoolTotal: selectableSchools?.total ?? 0,
    isSelectableSchoolsLoading:
      canView && (canAssign || canDelete || canEdit) && selectableSchools === undefined,
    assignableOwners: assignableOwners ?? [],
    isAssignableOwnersLoading: canAssign && assignableOwners === undefined,
    filters,
    summary,
    schoolDetail,
    pageNumber: pageIndex + 1,
    pageSize,
    pageSizeOptions: SCHOOL_PAGE_SIZE_OPTIONS,
    pageStart: schools.length ? pageIndex * pageSize + 1 : 0,
    pageEnd: schools.length ? pageIndex * pageSize + schools.length : 0,
    canGoPrevious: pageIndex > 0,
    canGoNext: overview ? !overview.isDone : false,
    goToPreviousPage,
    goToNextPage,
    changePageSize,
    resetPagination,
    handleCreateSchool,
    handleUpdateSchool,
    handleSetSchoolsArchived,
    handleArchiveLinkedLeads,
    handleBulkUpdateSchoolFields,
    handleImportSchools,
    handleDeleteSchools,
    handleReassignSchools,
  };
}

function ownerPayload(value: string | undefined) {
  const selection = ownerSelectionPayload(value);
  return {
    ownerName: selection.ownerName,
    ownerUserId: selection.ownerUserId as Id<"users"> | undefined,
  };
}

function buildSchoolPayload(values: Record<string, string>) {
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
