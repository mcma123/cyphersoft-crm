import { useEffect, useMemo } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import {
  DEAL_LOST_COLUMN,
  DEAL_PIPELINE_STAGES,
  DEAL_STAGES,
  DEAL_STATUSES,
  type DealStage,
  type DealStatus,
  type UpsertDealCommand,
} from "@/features/deals/domain/deal";
import { mapDealImportRow } from "@/features/deals/application/deal-spreadsheet";
import type { DealFilter, DealFilterColumn } from "@/features/deals/application/filter-deals";
import {
  updateDealClassificationsInBatches,
  type BulkDealProbability,
} from "@/features/deals/application/bulk-update-deals";
import { DEFAULT_DEAL_SORT, sortDeals } from "@/features/deals/application/deal-sort";
import type { ListSort } from "../../../../convex/listSort.lib";
import type { ArchiveScope } from "../../../../convex/recordArchive.lib";
import type { AddedPeriod } from "../../../../convex/addedPeriod.lib";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";

type ArchiveCounts = { affected: number; unchanged: number; forbidden: number };

function parseNumber(value: string | undefined) {
  if (!value?.trim()) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function buildDealPayload(values: UpsertDealCommand) {
  return {
    name: values.name.trim(),
    leadDetails: values.leadDetails,
    ownerUserId: values.ownerUserId ? (values.ownerUserId as never) : undefined,
    account: values.account.trim(),
    contactName: values.contactName?.trim() ?? "",
    contactEmail: values.contactEmail?.trim() ?? "",
    stage: values.stage?.trim(),
    status: values.status?.trim(),
    value: parseNumber(values.value),
    closeDate: values.closeDate?.trim() ?? "",
    ownerName: values.owner?.trim() ?? "",
    description: values.description?.trim() ?? "",
    leadSource: values.leadSource?.trim() ?? "",
    lossReason: values.lossReason?.trim() ?? "",
    // Omitted (e.g. from the detail sheet) keeps the stored tag.
    tag: values.tag?.trim(),
    productId: values.productId?.trim() ?? "",
    quantity: parseNumber(values.quantity),
  };
}

export function useDealsPage(
  canView: boolean,
  filters: readonly DealFilter[] = [],
  search = "",
  archiveScope: ArchiveScope = "active",
  sort: ListSort = DEFAULT_DEAL_SORT,
  addedPeriod: AddedPeriod = "any",
) {
  const rawOverview = useQuery(
    api.deals.getOverview,
    canView
      ? { filters: filters.map((filter) => ({ ...filter })), search: search.trim(), archiveScope, addedPeriod }
      : "skip",
  );
  // The overview holds the complete filtered pipeline, so the user-selected sort is applied
  // client-side to table rows and to the cards inside each Kanban stage.
  const overview = useMemo(
    () =>
      rawOverview
        ? {
            ...rawOverview,
            deals: sortDeals(rawOverview.deals, sort),
            stages: rawOverview.stages.map((stage) => ({
              ...stage,
              deals: sortDeals(stage.deals, sort),
            })),
          }
        : undefined,
    [rawOverview, sort],
  );
  const setDealsArchivedMutation = useMutation(api.deals.setDealsArchived);
  const bulkUpdateDealFieldsMutation = useMutation(api.deals.bulkUpdateDealFields);
  const archiveLinkedLeadsMutation = useMutation(api.recordArchives.archiveLinkedLeads);
  const ensureSeedData = useMutation(api.deals.ensureSeedData);
  const createDealMutation = useMutation(api.deals.createDeal);
  const updateDealMutation = useMutation(api.deals.updateDeal);
  const updateStageMutation = useMutation(api.deals.updateDealStage);
  const updateStatusMutation = useMutation(api.deals.updateDealStatus);
  const bulkUpdateClassificationMutation = useMutation(api.deals.bulkUpdateDealClassification);
  const deleteDealMutation = useMutation(api.deals.deleteDeal);
  const deleteDealsMutation = useMutation(api.deals.deleteDeals);
  const importDealsMutation = useMutation(api.deals.importDeals);
  const logDealActivityMutation = useMutation(api.deals.logDealActivity);
  const recordDealWhatsAppContactMutation = useMutation(api.deals.recordDealWhatsAppContact);
  const bulkLogDealActivityMutation = useMutation(api.deals.bulkLogDealActivity);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData().catch(() => {});
  }, [canView, ensureSeedData]);

  return {
    overview: overview ?? {
      deals: [],
      stages: [...DEAL_PIPELINE_STAGES, DEAL_LOST_COLUMN].map((stage) => ({
        id: stage,
        name: stage,
        deals: [],
        totalValue: 0,
      })),
      summary: { totalDeals: 0, openDeals: 0, totalPipelineValue: 0 },
    },
    dealStages: DEAL_PIPELINE_STAGES,
    dealStatuses: DEAL_STATUSES,
    createDeal: (values: UpsertDealCommand) => createDealMutation(buildDealPayload(values)),
    updateDeal: (id: string, values: UpsertDealCommand) =>
      updateDealMutation({
        dealId: id as never,
        ...buildDealPayload(values),
      }),
    updateStage: (id: string, stage: DealStage) =>
      updateStageMutation({ dealId: id as never, stage }),
    updateStatus: (id: string, status: DealStatus) =>
      updateStatusMutation({ dealId: id as never, status }),
    bulkUpdateClassification: (
      dealIds: string[],
      probability: BulkDealProbability,
      onlyFromProbability?: BulkDealProbability,
    ) =>
      updateDealClassificationsInBatches(dealIds, probability, (batchDealIds, batchProbability) =>
        bulkUpdateClassificationMutation({
          dealIds: batchDealIds as never,
          probability: batchProbability,
          onlyFromProbability,
        }),
      ),
    deleteDeal: (id: string) => deleteDealMutation({ dealId: id as never }),
    deleteDeals: async (dealIds: string[]) => {
      let deleted = 0;

      for (let index = 0; index < dealIds.length; index += 100) {
        const result = await deleteDealsMutation({
          dealIds: dealIds.slice(index, index + 100) as never,
        });
        deleted += result.deleted;
      }

      return { deleted };
    },
    setDealsArchived: async (dealIds: string[], archived: boolean) => {
      const totals: ArchiveCounts = { affected: 0, unchanged: 0, forbidden: 0 };
      for (let index = 0; index < dealIds.length; index += 100) {
        const result = await setDealsArchivedMutation({
          dealIds: dealIds.slice(index, index + 100) as never,
          archived,
        });
        totals.affected += result.affected;
        totals.unchanged += result.unchanged;
        totals.forbidden += result.forbidden;
      }
      return totals;
    },
    bulkUpdateFields: (dealIds: string[], updates: BulkFieldUpdate[]) =>
      runBulkUpdateInBatches(dealIds, (batch) =>
        bulkUpdateDealFieldsMutation({ dealIds: batch as never, updates }),
      ),
    archiveLinkedLeads: async (dealIds: string[]) => {
      const totals = { linked: 0, affected: 0, unchanged: 0, forbidden: 0 };
      for (let index = 0; index < dealIds.length; index += 100) {
        const result = await archiveLinkedLeadsMutation({
          source: "deal",
          ids: dealIds.slice(index, index + 100),
        });
        totals.linked += result.linked;
        totals.affected += result.affected;
        totals.unchanged += result.unchanged;
        totals.forbidden += result.forbidden;
      }
      return totals;
    },
    importDeals: async (rows: Record<string, unknown>[]) => {
      let created = 0;
      let updated = 0;

      for (let index = 0; index < rows.length; index += 200) {
        const result = await importDealsMutation({
          deals: rows.slice(index, index + 200).map(mapDealImportRow),
          rowOffset: index,
        });
        created += result.created;
        updated += result.updated;
      }

      return { created, updated, total: created + updated };
    },
    logDealActivity: (
      dealId: string,
      values: {
        submissionKey?: string;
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
    ) => logDealActivityMutation({ dealId: dealId as never, ...values }),
    recordDealWhatsAppContact: (dealId: string) =>
      recordDealWhatsAppContactMutation({ dealId: dealId as never }),
    bulkLogDealActivity: async (
      dealIds: string[],
      input: {
        activityDate: string;
        callMade: boolean;
        demoCompleted?: { type: string; productLabel: string; outcome: string };
      },
    ) => {
      const unique = Array.from(new Set(dealIds));
      const totals = { calls: 0, demos: 0, skipped: 0 };
      for (let index = 0; index < unique.length; index += 100) {
        const result = await bulkLogDealActivityMutation({
          dealIds: unique.slice(index, index + 100) as never,
          ...input,
        });
        totals.calls += result.calls;
        totals.demos += result.demos;
        totals.skipped += result.skipped;
      }
      return totals;
    },
  };
}

export function useDealActivityHistory(dealId: string, enabled: boolean) {
  return useQuery(api.deals.getDealActivityHistory, enabled ? { dealId: dealId as never } : "skip");
}

export function useDealById(dealId: string | undefined, canView: boolean) {
  return useQuery(api.deals.getDealById, canView && dealId ? { dealId: dealId as never } : "skip");
}

export function useDealFilterOptions(column: DealFilterColumn, enabled: boolean) {
  return useQuery(api.deals.listDealFilterOptions, enabled ? { column } : "skip");
}

export function useSelectableDealIds(
  enabled: boolean,
  filters: readonly DealFilter[],
  search = "",
  archiveScope: ArchiveScope = "active",
  addedPeriod: AddedPeriod = "any",
) {
  const result = useQuery(
    api.deals.listDealIds,
    enabled
      ? { filters: filters.map((filter) => ({ ...filter })), search: search.trim(), archiveScope, addedPeriod }
      : "skip",
  );

  return {
    ids: (result?.dealIds ?? []) as string[],
    total: result?.total ?? 0,
    isLoading: enabled && result === undefined,
  };
}
