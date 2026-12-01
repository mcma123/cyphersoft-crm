import { useEffect, useMemo, useState } from "react";
import { ownerSelectOptions, ownerSelectionPayload, useAssignableOwners } from "@/hooks/use-assignable-owners";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";
import {
  CONTACT_POSITIONS,
  DECISION_ROLES,
  INFLUENCE_LEVELS,
  PREFERRED_COMMUNICATION_METHODS,
  RELATIONSHIP_STRENGTHS,
} from "@/features/contacts/domain/contact";
import { useSession } from "@/lib/use-session";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import {
  createDefaultDemoViewConfiguration,
  demoFilterValue,
  demoViewCriteria,
  demoViewSort,
  normalizeDemoViewConfiguration,
  withDemoFilter,
  withDemoViewSort,
  type DemoDisplayMode,
  type DemoViewFilterColumn,
} from "@/features/demos/application/demo-views";
import { sortRecords, type ListSort } from "../../../../convex/listSort.lib";
import { DEMO_SORT_ACCESSORS, DEMO_SORT_OPTIONS } from "@/features/demos/application/demo-sort";
import type { ScheduleDemoInput } from "./schedule-demo-dialog";
import { useRecordCompletedDemo } from "./use-record-completed-demo";
import type { DemoMeetingSummary } from "./demo-online-meeting";

type DemoListResult = {
  demos: Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    contactId: string | null;
    contactName: string | null;
    salespersonUserId: string | null;
    salespersonName: string;
    scheduledDate: string;
    scheduledTime: string;
    type: string;
    productLabel: string;
    attendeeLabels: string[];
    status: string;
    outcome: string | null;
    notes: string | null;
    nextAction: string | null;
    followUpDate: string | null;
    sourceLeadId: string | null;
    sourceDealId: string | null;
    meeting: DemoMeetingSummary | null;
    createdAt: string;
    updatedAt: string;
  }>;
  summary: {
    scheduled: number;
    completed: number;
    closedSales: number;
    followUps: number;
    conversion: number;
  };
  filters: {
    organizations: Array<{ id: string; name: string }>;
    bookingOrganizations: Array<{ id: string; name: string }>;
    salespeople: string[];
    regions?: string[];
    statuses: string[];
    outcomes: string[];
    types: string[];
  };
};

type OrganizationContactResult = {
  contacts: Array<{
    id: string;
    fullName: string;
    contactRole: string;
    title: string | null;
    position: string;
    department: string | null;
    organizationId: string | null;
    organizationName: string | null;
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    preferredCommunicationMethod: string | null;
    relationshipStrength: string | null;
    ownerName: string;
    decisionRole: string | null;
    influenceLevel: string | null;
    isPrimaryForOrganization: boolean;
    notes: string | null;
  }>;
};

export function useDemosPage() {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("demos", "view");
  const canEdit = can("demos", "edit");
  const canDelete = can("demos", "delete");
  const canViewContacts = can("organization-contacts", "view");
  const canEditContacts = can("organization-contacts", "edit");
  const assignableOwners = useAssignableOwners(canEdit || canEditContacts);
  const currentOwnerId = assignableOwners.find((owner) => owner.isCurrentUser)?.id ?? "";
  const canDeleteContacts = can("organization-contacts", "delete");
  const viewsWorkspace = useSavedViewsWorkspace({
    module: "demos",
    enabled: canView,
    createDefault: createDefaultDemoViewConfiguration,
    normalize: normalizeDemoViewConfiguration,
  });
  const configuration = viewsWorkspace.activeConfiguration;
  const criteria = demoViewCriteria(configuration);
  const viewCountsResult = useQuery(api.demos.getSavedViewCounts, canView ? {} : "skip");
  const view = configuration.displayMode as DemoDisplayMode;
  const search = configuration.searchText;
  const organizationId = demoFilterValue(configuration, "organizationId");
  const status = demoFilterValue(configuration, "status");
  const outcome = demoFilterValue(configuration, "outcome");
  const type = demoFilterValue(configuration, "type");
  const salespersonName = demoFilterValue(configuration, "salespersonName");
  const regions = regionValues(configuration.filters);
  const setFilter = (column: DemoViewFilterColumn) => (value: string) =>
    viewsWorkspace.updateActiveConfiguration((current) => withDemoFilter(current, column, value));
  const setView = (value: DemoDisplayMode) => viewsWorkspace.updateActiveConfiguration({ displayMode: value });
  const setSearch = (value: string) => viewsWorkspace.updateActiveConfiguration({ searchText: value });
  // The sort is stored in the active view (sortKey/sortDir) and applied client-side below.
  const sort = demoViewSort(configuration);
  const setSort = (value: ListSort) =>
    viewsWorkspace.updateActiveConfiguration((current) => withDemoViewSort(current, value));
  const setOrganizationId = setFilter("organizationId");
  const setStatus = setFilter("status");
  const setOutcome = setFilter("outcome");
  const setType = setFilter("type");
  const setSalespersonName = setFilter("salespersonName");
  // Several regions may be picked; a record in any of them matches.
  const setRegions = (next: string[]) =>
    viewsWorkspace.updateActiveConfiguration((current) => ({ ...current, filters: withRegionValues(current.filters, next) }));
  const ensureSeedData = useMutation(api.organizations.ensureSeedData);

  const result = useQuery(
    api.demos.listDemos,
    canView
      ? {
          search: criteria.search,
          organizationId: criteria.organizationId as never,
          status: criteria.status,
          outcome: criteria.outcome,
          type: criteria.type,
          salespersonName: criteria.salespersonName,
          regions: regions.length ? regions : undefined,
        }
      : "skip",
  ) as DemoListResult | undefined;

  const sortedDemos = useMemo(
    () => sortRecords(result?.demos ?? [], sort, DEMO_SORT_OPTIONS, DEMO_SORT_ACCESSORS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result?.demos, sort.key, sort.dir],
  );

  const organizationContacts = useQuery(api.contacts.listOrganizationContacts, canViewContacts ? {} : "skip") as
    | OrganizationContactResult
    | undefined;
  const scheduleDemo = useMutation(api.demos.scheduleDemo);
  const deleteDemos = useMutation(api.demos.deleteDemos);
  const bulkUpdateDemoFieldsMutation = useMutation(api.demos.bulkUpdateDemoFields);
  const updateDemoStatusMutation = useMutation(api.demos.updateDemoStatus);
  const updateDemoNotesMutation = useMutation(api.demos.updateDemoNotes);
  const completeDemoMutation = useMutation(api.demos.completeDemo);
  const completeDemosMutation = useMutation(api.demos.completeDemos);
  const recordCompletedDemo = useRecordCompletedDemo();
  const rescheduleDemoMutation = useMutation(api.demos.rescheduleDemo);
  const updateContact = useMutation(api.contacts.updateContact);
  const deleteContact = useMutation(api.contacts.deleteContact);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  function salespersonSelection(value: string | undefined) {
    const selection = ownerSelectionPayload(value);
    return {
      salespersonUserId: selection.ownerUserId as never,
      salespersonName: selection.ownerName,
    };
  }

  async function handleScheduleDemo(input: ScheduleDemoInput) {
    return scheduleDemo({
      organizationId: input.organizationId as never,
      sourceLeadId: input.sourceLeadId as never,
      sourceDealId: input.sourceDealId as never,
      ...salespersonSelection(input.salespersonUserId),
      scheduledDate: input.scheduledDate,
      scheduledTime: input.scheduledTime,
      type: input.type || undefined,
      productLabel: input.productLabel,
      attendeeLabels: input.attendeeLabels.length ? input.attendeeLabels : undefined,
      notes: input.notes || undefined,
      nextAction: input.nextAction || undefined,
      followUpDate: input.followUpDate || undefined,
    }) as Promise<{ demoId: string }>;
  }

  async function handleUpdateContact(contactId: string, values: Record<string, string>) {
    await updateContact({
      contactId: contactId as never,
      fullName: values.fullName,
      position: values.position,
      organizationId: values.organizationId as never,
      title: values.title || undefined,
      department: values.department || undefined,
      email: values.email || undefined,
      phone: values.phone || undefined,
      whatsapp: values.whatsapp || undefined,
      ownerUserId: ownerSelectionPayload(values.ownerName).ownerUserId as never,
      ownerName: ownerSelectionPayload(values.ownerName).ownerName,
      decisionRole: values.decisionRole || undefined,
      influenceLevel: values.influenceLevel || undefined,
      preferredCommunicationMethod: values.preferredCommunicationMethod || undefined,
      relationshipStrength: values.relationshipStrength || undefined,
      isPrimaryForOrganization: values.isPrimaryForOrganization === "Yes",
      notes: values.notes || undefined,
    });
  }

  async function handleDeleteContact(contactId: string) {
    await deleteContact({ contactId: contactId as never });
  }

  async function bulkUpdateDemoFields(demoIds: string[], updates: BulkFieldUpdate[]) {
    return runBulkUpdateInBatches(demoIds, (batch) =>
      bulkUpdateDemoFieldsMutation({ demoIds: batch as never, updates }),
    );
  }

  // Board drag and the details view: Cancelled / No-show only.
  async function updateDemoStatus(demoId: string, status: string) {
    await updateDemoStatusMutation({ demoId: demoId as never, status });
  }

  async function completeDemo(
    demoId: string,
    values: { outcome: string; nextAction?: string; followUpDate?: string; completedDate?: string },
  ) {
    await completeDemoMutation({
      demoId: demoId as never,
      outcome: values.outcome,
      nextAction: values.nextAction || undefined,
      followUpDate: values.followUpDate || undefined,
      completedDate: values.completedDate || undefined,
    });
  }

  // Bulk "Demo completed" in batches of 100 with one outcome and (backdated) demo date.
  async function completeDemos(demoIds: string[], outcome: string, completedDate: string) {
    const uniqueIds = Array.from(new Set(demoIds));
    let completed = 0;
    let skipped = 0;
    for (let index = 0; index < uniqueIds.length; index += 100) {
      const result = await completeDemosMutation({
        demoIds: uniqueIds.slice(index, index + 100) as never,
        outcome,
        completedDate,
      });
      completed += result.completed;
      skipped += result.skipped;
    }
    return { completed, skipped };
  }

  async function rescheduleDemo(demoId: string, scheduledDate: string, scheduledTime: string) {
    await rescheduleDemoMutation({ demoId: demoId as never, scheduledDate, scheduledTime });
  }

  async function updateDemoNotes(demoId: string, notes: string) {
    await updateDemoNotesMutation({ demoId: demoId as never, notes });
  }

  // Select All can exceed the 100-record backend cap, so delete in batches.
  async function handleDeleteDemos(demoIds: string[]) {
    const uniqueIds = Array.from(new Set(demoIds));
    let deleted = 0;
    let deletedCalendarEvents = 0;
    for (let index = 0; index < uniqueIds.length; index += 100) {
      const result = await deleteDemos({ demoIds: uniqueIds.slice(index, index + 100) as never });
      deleted += result.deleted;
      deletedCalendarEvents += result.deletedCalendarEvents ?? 0;
    }
    return { deleted, deletedCalendarEvents };
  }

  return {
    ownerOptions: ownerSelectOptions(assignableOwners),
    currentOwnerId,
    canView,
    canEdit,
    canDelete,
    canViewContacts,
    canEditContacts,
    canDeleteContacts,
    isSessionLoading,
    view,
    setView,
    search,
    setSearch,
    organizationId,
    setOrganizationId,
    status,
    setStatus,
    outcome,
    setOutcome,
    type,
    setType,
    salespersonName,
    setSalespersonName,
    regions,
    setRegions,
    viewsWorkspace,
    viewCounts: {
      total: viewCountsResult?.total,
      byViewId: Object.fromEntries(
        (viewCountsResult?.views ?? []).map((item) => [String(item.viewId), item.total]),
      ) as Record<string, number | undefined>,
    },
    sort,
    setSort,
    sortOptions: DEMO_SORT_OPTIONS,
    demos: sortedDemos,
    isLoaded: result !== undefined,
    summary: result?.summary ?? {
      scheduled: 0,
      completed: 0,
      closedSales: 0,
      followUps: 0,
      conversion: 0,
    },
    filters: result?.filters ?? {
      organizations: [],
      bookingOrganizations: [],
      salespeople: [],
      statuses: [],
      outcomes: [],
      types: [],
    },
    constants: {
      positions: CONTACT_POSITIONS,
      decisionRoles: DECISION_ROLES,
      influenceLevels: INFLUENCE_LEVELS,
      preferredCommunicationMethods: PREFERRED_COMMUNICATION_METHODS,
      relationshipStrengths: RELATIONSHIP_STRENGTHS,
    },
    organizationContacts: organizationContacts?.contacts ?? [],
    handleScheduleDemo,
    handleDeleteDemos,
    bulkUpdateDemoFields,
    updateDemoStatus,
    completeDemo,
    completeDemos,
    recordCompletedDemo,
    rescheduleDemo,
    updateDemoNotes,
    assignableOwners,
    handleUpdateContact,
    handleDeleteContact,
  };
}
