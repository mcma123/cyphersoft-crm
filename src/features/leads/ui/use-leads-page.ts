import { useCallback, useState } from "react";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { LeadFilter, LeadFilterColumn } from "@/features/leads/application/filter-leads";
import {
  DEFAULT_LEAD_PAGE_SIZE,
  LEAD_PAGE_SIZE_OPTIONS,
  type LeadPageSize,
} from "@/features/leads/application/lead-pagination";
import { mapLeadImportRow } from "@/features/leads/application/lead-spreadsheet";
import {
  classifyLeadOpportunitiesInBatches,
  type OpportunityProbability,
} from "@/features/leads/application/bulk-opportunity-classification";
import type { ArchiveScope } from "../../../../convex/recordArchive.lib";
import type { AddedPeriod } from "../../../../convex/addedPeriod.lib";
import type { ListSort } from "../../../../convex/listSort.lib";
import { DEFAULT_LEAD_SORT } from "@/features/leads/application/lead-sort";

export type LeadListItem = FunctionReturnType<typeof api.leads.listLeadsPage>["leads"][number];

export function useLeadById(leadId: string | undefined, canView: boolean) {
  return useQuery(api.leads.getLeadById, canView && leadId ? { leadId: leadId as never } : "skip");
}

function numberValue(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? Math.max(0, value) : 0;
  const parsed = Number.parseFloat(
    String(value ?? "")
      .trim()
      .replace(/[^0-9.-]+/g, ""),
  );
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

export function leadPayload(values: Record<string, string>) {
  return {
    leadOwner: values.leadOwner?.trim() || undefined,
    firstName: values.firstName?.trim() ?? "",
    lastName: values.lastName?.trim() ?? "",
    company: values.company?.trim() ?? "",
    title: values.title?.trim() || undefined,
    phone: values.phone?.trim() || undefined,
    mobile: values.mobile?.trim() || undefined,
    email: values.email?.trim() ?? "",
    leadSource: values.leadSource?.trim() || undefined,
    leadStatus: values.leadStatus?.trim() || undefined,
    industry: values.industry?.trim() || undefined,
    annualRevenue: numberValue(values.annualRevenue),
    rating: values.rating?.trim() || undefined,
    description: values.description?.trim() || undefined,
    firstContactDate: values.firstContactDate?.trim() || undefined,
    numberOfTimesContacted: numberValue(values.numberOfTimesContacted),
    organizationType: values.organizationType?.trim() || undefined,
    terms: (values.terms?.trim() || undefined) as "Third term" | "Fourth term" | undefined,
    streetAddress: values.streetAddress?.trim() || undefined,
    state: values.state?.trim() || undefined,
    dataSource: values.dataSource?.trim() || undefined,
    contactName: values.contactName?.trim() || undefined,
    leadConversionTime: values.leadConversionTime?.trim()
      ? numberValue(values.leadConversionTime)
      : undefined,
    overallSalesDuration: values.overallSalesDuration?.trim()
      ? numberValue(values.overallSalesDuration)
      : undefined,
    lossReason: values.lossReason?.trim() || undefined,
    // "" clears the tag; omitted keeps it.
    tag: values.tag?.trim(),
    // "" lets the server fill it in from the description; omitted keeps it.
    productInterested: values.productInterested?.trim(),
    // Newline-joined list from the lead pop-up; [] lets the server fill it in; omitted keeps it.
    productsInterested:
      values.productsInterested === undefined
        ? undefined
        : values.productsInterested.split("\n").map((name) => name.trim()).filter(Boolean),
  };
}

export function useLeadsPage(
  canView: boolean,
  filters: readonly LeadFilter[] = [],
  search = "",
  pageSize: LeadPageSize = DEFAULT_LEAD_PAGE_SIZE,
  archiveScope: ArchiveScope = "active",
  sort: ListSort = DEFAULT_LEAD_SORT,
  addedPeriod: AddedPeriod = "any",
) {
  const [pageIndex, setPageIndex] = useState(0);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  // Default and custom sorts use different cursor formats, so a sort change restarts at page 1
  // during render, before a stale cursor can reach the query.
  const sortSignature = `${sort.key}:${sort.dir}:${addedPeriod}`;
  const [paginatedSort, setPaginatedSort] = useState(sortSignature);
  if (paginatedSort !== sortSignature) {
    setPaginatedSort(sortSignature);
    setPageIndex(0);
    setCursorHistory([null]);
  }
  const cursor = paginatedSort === sortSignature ? (cursorHistory[pageIndex] ?? null) : null;
  const page = useQuery(
    api.leads.listLeadsPage,
    canView
      ? {
          cursor,
          filters: filters.map((filter) => ({ ...filter })),
          search: search.trim(),
          pageSize,
          archiveScope,
          sort: { key: sort.key, dir: sort.dir },
          addedPeriod,
        }
      : "skip",
  );
  const createLead = useMutation(api.leads.createLead);
  const updateLeadMutation = useMutation(api.leads.updateLead);
  const importLeadsMutation = useMutation(api.leads.importLeads);
  const deleteLeadsMutation = useMutation(api.leads.deleteLeads);
  const reassignLeadsMutation = useMutation(api.leads.reassignLeads);
  const archiveLeadAsLostMutation = useMutation(api.leads.archiveLeadAsLost);
  const setLeadsArchivedMutation = useMutation(api.leads.setLeadsArchived);
  const bulkUpdateLeadFieldsMutation = useMutation(api.leads.bulkUpdateLeadFields);
  const bulkLogLeadActivityMutation = useMutation(api.leads.bulkLogLeadActivity);
  const createLeadFollowUpTasksMutation = useMutation(api.tasks.createLeadFollowUpTasks);
  const classifyLeadOpportunitiesMutation = useMutation(api.leads.classifyLeadOpportunities);
  const recordLeadWhatsAppContactMutation = useMutation(api.leads.recordLeadWhatsAppContact);
  const updateLeadStatus = useMutation(api.leads.updateLeadStatus);
  const addLeadNote = useMutation(api.leads.addLeadNote);
  const logLeadActivityMutation = useMutation(api.leads.logLeadActivity);
  const convertLeadToDeal = useMutation(api.deals.convertLeadToDeal);

  const resetPagination = useCallback(() => {
    setPageIndex(0);
    setCursorHistory([null]);
  }, []);

  const goToNextPage = () => {
    if (!page || page.isDone) return;
    setCursorHistory((current) => {
      const next = current.slice(0, pageIndex + 1);
      next[pageIndex + 1] = page.continueCursor;
      return next;
    });
    setPageIndex((current) => current + 1);
  };

  const goToPreviousPage = () => {
    setPageIndex((current) => Math.max(0, current - 1));
  };

  return {
    leads: page?.leads ?? [],
    isLoading: page === undefined,
    pageNumber: pageIndex + 1,
    pageSize,
    pageSizeOptions: LEAD_PAGE_SIZE_OPTIONS,
    canGoPrevious: pageIndex > 0,
    canGoNext: page ? !page.isDone : false,
    goToPreviousPage,
    goToNextPage,
    resetPagination,
    createLead: async (values: Record<string, string>) => {
      const result = await createLead({
        ...leadPayload(values),
        ownerUserId: values.ownerUserId?.trim() ? (values.ownerUserId as never) : undefined,
      });
      // The New Lead dialog's note becomes the lead's first Lead note (Description is source details).
      const note = values.note?.trim();
      if (note) await addLeadNote({ leadId: result.id as never, note });
      resetPagination();
      return result;
    },
    updateLead: (leadId: string, values: Record<string, string>) => {
      const ownerUserId = values.ownerUserId?.trim();
      return updateLeadMutation({
        leadId: leadId as never,
        ownerUserId: ownerUserId ? (ownerUserId as never) : undefined,
        ...leadPayload(values),
      });
    },
    importLeads: async (rows: Record<string, unknown>[]) => {
      let created = 0;
      let updated = 0;
      let duplicates = 0;
      const duplicateReasons = {
        email: 0,
        phone: 0,
        name: 0,
        organization: 0,
        website: 0,
      };
      for (let index = 0; index < rows.length; index += 100) {
        const result = await importLeadsMutation({
          leads: rows.slice(index, index + 100).map(mapLeadImportRow),
          mergeMode: "fill_missing",
        });
        created += result.created;
        updated += result.updated;
        duplicates += result.duplicates;
        for (const reason of Object.keys(duplicateReasons) as Array<
          keyof typeof duplicateReasons
        >) {
          duplicateReasons[reason] += result.duplicateReasons[reason];
        }
      }
      resetPagination();
      return {
        created,
        updated,
        duplicates,
        total: created + updated + duplicates,
        duplicateReasons,
      };
    },
    deleteLeads: async (leadIds: string[]) => {
      let deleted = 0;
      for (let index = 0; index < leadIds.length; index += 100) {
        const result = await deleteLeadsMutation({
          leadIds: leadIds.slice(index, index + 100) as never,
        });
        deleted += result.deleted;
      }
      resetPagination();
      return { deleted };
    },
    archiveLeadAsLost: async (leadId: string, lossReason: string) => {
      // The list drops the archived lead live; the user stays on the page they were working through.
      await archiveLeadAsLostMutation({ leadId: leadId as never, lossReason });
    },
    setLeadsArchived: async (leadIds: string[], archived: boolean) => {
      const totals = { affected: 0, unchanged: 0, forbidden: 0 };
      const uniqueLeadIds = Array.from(new Set(leadIds));
      for (let index = 0; index < uniqueLeadIds.length; index += 100) {
        const result = await setLeadsArchivedMutation({
          leadIds: uniqueLeadIds.slice(index, index + 100) as never,
          archived,
        });
        totals.affected += result.affected;
        totals.unchanged += result.unchanged;
        totals.forbidden += result.forbidden;
      }
      resetPagination();
      return totals;
    },
    bulkLogLeadActivity: async (
      leadIds: string[],
      input: {
        activityDate: string;
        callMade: boolean;
        demoCompleted?: { type: string; productLabel: string; outcome: string };
      },
    ) => {
      const unique = Array.from(new Set(leadIds));
      const totals = { calls: 0, demos: 0, skipped: 0, skippedArchived: 0, skippedDisqualified: 0 };
      for (let index = 0; index < unique.length; index += 100) {
        const result = await bulkLogLeadActivityMutation({
          leadIds: unique.slice(index, index + 100) as never,
          ...input,
        });
        totals.calls += result.calls;
        totals.demos += result.demos;
        totals.skipped += result.skipped;
        totals.skippedArchived += result.skippedArchived;
        totals.skippedDisqualified += result.skippedDisqualified;
      }
      resetPagination();
      return totals;
    },
    /** One Follow-up task per lead, in batches of 100; skipped counts are added up. */
    createLeadFollowUpTasks: async (
      leadIds: string[],
      input: { title: string; dueDate: string; priority: string; tag: string },
    ) => {
      const unique = Array.from(new Set(leadIds));
      const totals = { created: 0, skippedOpenFollowUp: 0, skippedArchived: 0, skippedMissing: 0 };
      for (let index = 0; index < unique.length; index += 100) {
        const result = await createLeadFollowUpTasksMutation({
          leadIds: unique.slice(index, index + 100) as never,
          dueDate: input.dueDate,
          priority: input.priority,
          ...(input.title ? { title: input.title } : {}),
          ...(input.tag ? { tag: input.tag } : {}),
        });
        totals.created += result.created;
        totals.skippedOpenFollowUp += result.skippedOpenFollowUp;
        totals.skippedArchived += result.skippedArchived;
        totals.skippedMissing += result.skippedMissing;
      }
      resetPagination();
      return totals;
    },
    bulkUpdateLeadFields: async (leadIds: string[], updates: BulkFieldUpdate[]) => {
      const result = await runBulkUpdateInBatches(leadIds, (batch) =>
        bulkUpdateLeadFieldsMutation({ leadIds: batch as never, updates }),
      );
      resetPagination();
      return result;
    },
    reassignLeads: async (leadIds: string[], ownerUserId: string) => {
      let reassigned = 0;
      let unchanged = 0;
      for (let index = 0; index < leadIds.length; index += 100) {
        const result = await reassignLeadsMutation({
          leadIds: leadIds.slice(index, index + 100) as never,
          ownerUserId: ownerUserId as never,
        });
        reassigned += result.reassigned;
        unchanged += result.unchanged;
      }
      resetPagination();
      return { reassigned, unchanged };
    },
    classifyLeadOpportunities: async (leadIds: string[], probability: OpportunityProbability) => {
      const result = await classifyLeadOpportunitiesInBatches(
        leadIds,
        probability,
        (batchLeadIds, batchProbability) =>
          classifyLeadOpportunitiesMutation({
            leadIds: batchLeadIds as never,
            probability: batchProbability,
          }),
      );
      resetPagination();
      return result;
    },
    recordLeadWhatsAppContact: (leadId: string) =>
      recordLeadWhatsAppContactMutation({ leadId: leadId as never }),
    updateLeadStatus: (leadId: string, status: string) =>
      updateLeadStatus({
        leadId: leadId as never,
        status,
      }),
    addLeadNote: (leadId: string, note: string) =>
      addLeadNote({
        leadId: leadId as never,
        note,
      }),
    logLeadActivity: (
      leadId: string,
      values: {
        callsMade: number;
        demosGiven: number;
        note: string;
        demoBooking?: {
          scheduledDate: string;
          scheduledTime: string;
          type: string;
          productLabel: string;
        };
      },
    ) =>
      logLeadActivityMutation({
        leadId: leadId as never,
        ...values,
      }),
    convertLeadToDeal: (leadId: string) =>
      convertLeadToDeal({
        leadId: leadId as never,
      }),
  };
}

export function useAssignableLeadOwners(enabled: boolean) {
  const owners = useQuery(api.leads.listAssignableLeadOwners, enabled ? {} : "skip");
  return {
    owners: owners ?? [],
    isLoading: enabled && owners === undefined,
  };
}

export function useLeadFilterOptions(column: LeadFilterColumn, enabled: boolean) {
  return useQuery(api.leads.listLeadFilterOptions, enabled ? { column } : "skip");
}

export function useSelectableLeadIds(
  enabled: boolean,
  filters: readonly LeadFilter[] = [],
  search = "",
  archiveScope: ArchiveScope = "active",
  sort: ListSort = DEFAULT_LEAD_SORT,
  addedPeriod: AddedPeriod = "any",
) {
  const result = useQuery(
    api.leads.listLeadIds,
    enabled
      ? {
          filters: filters.map((filter) => ({ ...filter })),
          search: search.trim(),
          archiveScope,
          sort: { key: sort.key, dir: sort.dir },
          addedPeriod,
        }
      : "skip",
  );

  return {
    leadIds: result?.leadIds.map(String) ?? [],
    total: result?.total ?? 0,
    isLoading: enabled && result === undefined,
  };
}

export function useLeadActivityHistory(leadId: string, enabled: boolean) {
  return useQuery(api.leads.getLeadActivityHistory, enabled ? { leadId: leadId as never } : "skip");
}

export function useLeadOpportunity(leadId: string, enabled: boolean) {
  return useQuery(api.leads.getLeadOpportunity, enabled ? { leadId: leadId as never } : "skip");
}

export function useLeadMerge(recordIds: string[], enabled: boolean) {
  const preview = useQuery(
    api.leads.getMergePreview,
    enabled ? { recordIds: recordIds as never } : "skip",
  );
  const mergeMutation = useMutation(api.leads.mergeLeads);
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

export function useReplaceLeadContact() {
  return useMutation(api.leads.replaceLeadContact);
}

export function useLeadOrganizationOptions(enabled: boolean) {
  return (useQuery(api.organizations.listOrganizationOptions, enabled ? {} : "skip") ?? []) as Array<{
    id: string;
    name: string;
  }>;
}
