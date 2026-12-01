import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";
import { useStoredListSort } from "@/hooks/use-stored-list-sort";
import {
  DEFAULT_FORECAST_SORT,
  FORECAST_SORT_OPTIONS,
} from "../../../../convex/forecastSort.lib";
import type { ForecastProbability } from "../domain/forecast";
import { bulkUpdateSummary, runBulkUpdateInBatches } from "../../../../convex/bulkUpdate.lib";

export function useForecastPage(enabled = true) {
  const { can, isLoading: isSessionLoading } = useSession();
  const canView = can("forecast", "view");
  const canEdit = can("forecast", "edit");
  const [stage, setStage] = useState<ForecastProbability | "all" | "lost">("all");
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState("all");
  const [owner, setOwner] = useState("all");
  const [contactAge, setContactAge] = useState("all");
  const [emailFilter, setEmailFilter] = useState("all");
  const [sort, setSort] = useStoredListSort(
    "cyphersoft:forecast:sort:v1",
    FORECAST_SORT_OPTIONS,
    DEFAULT_FORECAST_SORT,
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectedDealId, setSelectedDealId] = useState<string | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<"lead" | "contact">("lead");
  const [bulkImportProgress, setBulkImportProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([null]);
  const [removalProgress, setRemovalProgress] = useState<{
    mode: "selected" | "allImported";
    deleted: number;
  } | null>(null);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [rawPipelineReportOpen, setRawPipelineReportOpenState] = useState(false);
  const [rawPipelinePageIndex, setRawPipelinePageIndex] = useState(0);
  const [rawPipelineCursorHistory, setRawPipelineCursorHistory] = useState<Array<string | null>>([
    null,
  ]);
  // "all" = Weighted Pipeline KPI; 50 / 80 = that stage's card.
  const [weightedPipelineReportStage, setWeightedPipelineReportStage] = useState<
    null | "all" | 50 | 80
  >(null);
  const [weightedPipelinePageIndex, setWeightedPipelinePageIndex] = useState(0);
  const [weightedPipelineCursorHistory, setWeightedPipelineCursorHistory] = useState<
    Array<string | null>
  >([null]);
  const [isSendingCampaign, setIsSendingCampaign] = useState(false);
  const [templateSelections, setTemplateSelections] = useState<
    Array<{ productId: string; templateId: string }>
  >([]);
  const cursor = cursorHistory[pageIndex] ?? null;
  const rawPipelineCursor = rawPipelineCursorHistory[rawPipelinePageIndex] ?? null;
  const workspace = useQuery(api.forecast.getWorkspace, canView && enabled ? {} : "skip");
  const opportunityPage = useQuery(
    api.forecast.listOpportunitiesPage,
    canView && enabled
      ? { cursor, stage, search, productId, owner, contactAge, emailFilter, sort }
      : "skip",
  );
  const candidates = useQuery(
    api.forecast.listImportCandidates,
    canView && enabled && isImportOpen ? {} : "skip",
  );
  const templates = useQuery(api.forecast.listEmailTemplates, canView && enabled ? {} : "skip");
  const rawPipelineReport = useQuery(
    api.forecast.listRawPipelineReportPage,
    canView && enabled && rawPipelineReportOpen ? { cursor: rawPipelineCursor, owner } : "skip",
  );
  const weightedPipelineCursor = weightedPipelineCursorHistory[weightedPipelinePageIndex] ?? null;
  const weightedPipelineReport = useQuery(
    api.forecast.listWeightedPipelineReportPage,
    canView && enabled && weightedPipelineReportStage !== null
      ? {
          cursor: weightedPipelineCursor,
          owner,
          ...(weightedPipelineReportStage === "all"
            ? {}
            : { probability: weightedPipelineReportStage }),
        }
      : "skip",
  );
  const loadedCampaignTotals = useQuery(
    api.forecast.getCampaignTotals,
    canView && enabled ? { owner } : "skip",
  );
  // Keep the previous owner's totals on screen while the newly filtered totals load.
  const lastCampaignTotals = useRef(loadedCampaignTotals);
  if (loadedCampaignTotals) lastCampaignTotals.current = loadedCampaignTotals;
  const campaignTotals = loadedCampaignTotals ?? lastCampaignTotals.current;

  useEffect(() => {
    setPageIndex(0);
    setCursorHistory([null]);
  }, [stage, search, productId, owner, contactAge, emailFilter, sort]);

  const details = useQuery(
    api.forecast.getOpportunityDetails,
    enabled && selectedDealId ? { dealId: selectedDealId as never } : "skip",
  );
  const preview = useQuery(
    api.forecast.previewCampaign,
    enabled && campaignOpen
      ? {
          dealIds: Array.from(selectedIds) as never,
          templateSelections: templateSelections as never,
        }
      : "skip",
  );
  const importOpportunity = useMutation(api.forecast.importOpportunity);
  const importLeadOpportunities = useMutation(api.forecast.importLeadOpportunities);
  const removeForecastOpportunities = useMutation(api.forecast.removeForecastOpportunities);
  const submitDealQuotesForReview = useMutation(api.quotes.submitDealQuotesForReview);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const updateLossReasonsMutation = useMutation(api.forecast.updateLossReasons);
  const [lossReasonBusy, setLossReasonBusy] = useState(false);
  const removeImportedLeadOpportunitiesBatch = useMutation(
    api.forecast.removeImportedLeadOpportunitiesBatch,
  );
  const updateOpportunity = useMutation(api.forecast.updateOpportunity);
  const addNote = useMutation(api.forecast.addNote);
  const saveTemplate = useMutation(api.forecast.saveEmailTemplate);
  const sendCampaign = useAction(api.forecastEmailActions.sendCampaign);

  const opportunities = opportunityPage?.opportunities ?? [];
  const owners = workspace?.owners ?? [];

  function resetPagination() {
    setPageIndex(0);
    setCursorHistory([null]);
  }

  function goToNextPage() {
    if (!opportunityPage?.continueCursor || opportunityPage.isDone) return;
    setCursorHistory((current) => {
      const next = current.slice(0, pageIndex + 1);
      next[pageIndex + 1] = opportunityPage.continueCursor;
      return next;
    });
    setPageIndex((current) => current + 1);
  }

  function goToPreviousPage() {
    setPageIndex((current) => Math.max(0, current - 1));
  }

  function setRawPipelineReportOpen(open: boolean) {
    setRawPipelineReportOpenState(open);
    if (!open) {
      setRawPipelinePageIndex(0);
      setRawPipelineCursorHistory([null]);
    }
  }

  function goToNextRawPipelinePage() {
    if (!rawPipelineReport?.continueCursor || rawPipelineReport.isDone) return;
    setRawPipelineCursorHistory((current) => {
      const next = current.slice(0, rawPipelinePageIndex + 1);
      next[rawPipelinePageIndex + 1] = rawPipelineReport.continueCursor;
      return next;
    });
    setRawPipelinePageIndex((current) => current + 1);
  }

  function goToPreviousRawPipelinePage() {
    setRawPipelinePageIndex((current) => Math.max(0, current - 1));
  }

  function openWeightedPipelineReport(stage: null | "all" | 50 | 80) {
    setWeightedPipelineReportStage(stage);
    setWeightedPipelinePageIndex(0);
    setWeightedPipelineCursorHistory([null]);
  }

  function goToNextWeightedPipelinePage() {
    if (!weightedPipelineReport?.continueCursor || weightedPipelineReport.isDone) return;
    setWeightedPipelineCursorHistory((current) => {
      const next = current.slice(0, weightedPipelinePageIndex + 1);
      next[weightedPipelinePageIndex + 1] = weightedPipelineReport.continueCursor;
      return next;
    });
    setWeightedPipelinePageIndex((current) => current + 1);
  }

  function goToPreviousWeightedPipelinePage() {
    setWeightedPipelinePageIndex((current) => Math.max(0, current - 1));
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function setPageSelected(ids: string[], selected: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function handleImport(
    sourceType: "lead" | "contact",
    sourceId: string,
    selectedProductId: string,
  ) {
    try {
      const result = await importOpportunity({
        sourceType,
        sourceId,
        productId: selectedProductId as never,
      });
      toast.success(result.alreadyImported ? "Already in Forecast" : "Added to Forecast");
      return true;
    } catch (error) {
      toast.error("Import failed", {
        description: error instanceof Error ? error.message : "Unable to import this record.",
      });
      return false;
    }
  }

  async function handleBulkImportLeads(selectedProductId: string, leadIds: string[]) {
    if (bulkImportProgress || !leadIds.length) return;
    const batchSize = 40;
    let addedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let processed = 0;
    setBulkImportProgress({ processed, total: leadIds.length });
    try {
      for (let offset = 0; offset < leadIds.length; offset += batchSize) {
        const batch = leadIds.slice(offset, offset + batchSize);
        try {
          const result = await importLeadOpportunities({
            leadIds: batch,
            productId: selectedProductId as never,
          });
          addedCount += result.addedCount;
          skippedCount += result.skippedCount;
          failedCount += result.failedCount;
          processed += result.requestedCount;
          setBulkImportProgress({ processed, total: leadIds.length });
        } catch {
          failedCount += leadIds.length - processed;
          break;
        }
      }

      const description = `${addedCount} added, ${skippedCount} skipped, ${failedCount} failed.`;
      if (failedCount === leadIds.length) {
        toast.error("Leads were not added", { description });
      } else if (failedCount > 0) {
        toast.warning("Lead import partially completed", { description });
      } else {
        toast.success("Lead import completed", { description });
      }
    } finally {
      setBulkImportProgress(null);
    }
  }

  async function handleRemoveSelected(dealIds: string[]) {
    if (removalProgress || !dealIds.length) return false;
    let deleted = 0;
    setRemovalProgress({ mode: "selected", deleted });
    try {
      for (let offset = 0; offset < dealIds.length; offset += 40) {
        const result = await removeForecastOpportunities({
          dealIds: dealIds.slice(offset, offset + 40) as never,
        });
        deleted += result.deletedCount;
        setRemovalProgress({ mode: "selected", deleted });
      }
      setSelectedIds(new Set());
      resetPagination();
      toast.success(`${deleted} opportunit${deleted === 1 ? "y" : "ies"} removed`);
      return true;
    } catch (error) {
      toast.error("Opportunities were not removed", {
        description: error instanceof Error ? error.message : "Bulk removal failed.",
      });
      return false;
    } finally {
      setRemovalProgress(null);
    }
  }

  async function handleSubmitForApproval(dealIds: string[]) {
    if (approvalBusy || !dealIds.length) return false;
    setApprovalBusy(true);
    let submittedQuotes = 0;
    let dealsWithSubmissions = 0;
    const skipped = { no_quote: 0, already_pending: 0, already_approved: 0, not_yours: 0, other: 0 };
    try {
      for (let offset = 0; offset < dealIds.length; offset += 100) {
        const result = await submitDealQuotesForReview({
          dealIds: dealIds.slice(offset, offset + 100) as never,
        });
        submittedQuotes += result.submittedQuotes;
        dealsWithSubmissions += result.dealsWithSubmissions;
        for (const key of Object.keys(skipped) as Array<keyof typeof skipped>) {
          skipped[key] += result.skippedDeals[key];
        }
      }
      const skippedText = [
        skipped.already_pending && `${skipped.already_pending} already awaiting approval`,
        skipped.already_approved && `${skipped.already_approved} already approved`,
        skipped.no_quote && `${skipped.no_quote} without a quote`,
        skipped.not_yours && `${skipped.not_yours} with quotes created by someone else`,
        skipped.other && `${skipped.other} not ready (archived, invoiced, or no line items)`,
      ]
        .filter(Boolean)
        .join(" · ");
      (submittedQuotes ? toast.success : toast.info)(
        submittedQuotes
          ? `${submittedQuotes} quote${submittedQuotes === 1 ? "" : "s"} on ${dealsWithSubmissions} opportunit${dealsWithSubmissions === 1 ? "y" : "ies"} sent to your sales manager for approval`
          : "No quotes were sent for approval",
        { description: skippedText ? `Skipped: ${skippedText}.` : undefined },
      );
      setSelectedIds(new Set());
      return true;
    } catch (error) {
      toast.error("Quotes were not sent for approval", {
        description: error instanceof Error ? error.message : "Sending for approval failed.",
      });
      return false;
    } finally {
      setApprovalBusy(false);
    }
  }

  // Sets the loss reason on Closed Lost deals; the server skips anything that is not lost.
  async function handleUpdateLossReasons(dealIds: string[], lossReason: string) {
    if (lossReasonBusy || !dealIds.length) return false;
    setLossReasonBusy(true);
    try {
      const result = await runBulkUpdateInBatches(dealIds, (batch) =>
        updateLossReasonsMutation({ dealIds: batch as never, lossReason }),
      );
      toast.success("Loss reason updated", {
        description: bulkUpdateSummary(result).replace(
          "(archived or not found)",
          "(not closed lost or archived)",
        ),
      });
      return true;
    } catch (error) {
      toast.error("Loss reason was not updated", {
        description: error instanceof Error ? error.message : "Updating the loss reason failed.",
      });
      return false;
    } finally {
      setLossReasonBusy(false);
    }
  }

  async function handleRemoveAllImportedLeads() {
    if (removalProgress) return false;
    let deleted = 0;
    setRemovalProgress({ mode: "allImported", deleted });
    try {
      let hasMore = true;
      while (hasMore) {
        const result = await removeImportedLeadOpportunitiesBatch({});
        deleted += result.deletedCount;
        hasMore = result.hasMore;
        setRemovalProgress({ mode: "allImported", deleted });
      }
      setSelectedIds(new Set());
      resetPagination();
      toast.success(`${deleted} imported Lead opportunit${deleted === 1 ? "y" : "ies"} removed`);
      return true;
    } catch (error) {
      toast.error("Imported Lead opportunities were not removed", {
        description: error instanceof Error ? error.message : "Bulk removal failed.",
      });
      return false;
    } finally {
      setRemovalProgress(null);
    }
  }

  async function handleQueueCampaign() {
    if (isSendingCampaign) return;
    setIsSendingCampaign(true);
    try {
      const result = await sendCampaign({
        requestKey: crypto.randomUUID(),
        dealIds: Array.from(selectedIds) as never,
        templateSelections: templateSelections as never,
      });
      toast.success(`${result.sentCount} email${result.sentCount === 1 ? "" : "s"} sent`, {
        description:
          [
            result.failedCount ? `${result.failedCount} failed.` : "",
            result.excludedCount ? `${result.excludedCount} recipient(s) were excluded.` : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      });
      setCampaignOpen(false);
      setSelectedIds(new Set());
    } catch (error) {
      toast.error("Campaign not sent", {
        description: error instanceof Error ? error.message : "Email sending failed.",
      });
    } finally {
      setIsSendingCampaign(false);
    }
  }

  return {
    canView,
    canEdit,
    isSessionLoading,
    workspace,
    campaignTotals,
    candidates,
    templates: templates ?? [],
    opportunities,
    opportunityTotalCount: opportunityPage?.totalCount ?? 0,
    isOpportunityPageLoading: opportunityPage === undefined,
    pageNumber: pageIndex + 1,
    canGoPrevious: pageIndex > 0,
    canGoNext: opportunityPage ? !opportunityPage.isDone : false,
    goToPreviousPage,
    goToNextPage,
    owners,
    filters: { stage, search, productId, owner, contactAge, emailFilter },
    setStage,
    setSearch,
    setProductId,
    setOwner,
    setContactAge,
    setEmailFilter,
    sort,
    setSort,
    sortOptions: FORECAST_SORT_OPTIONS,
    selectedIds,
    setSelectedIds,
    toggleSelected,
    setPageSelected,
    selectedDealId,
    setSelectedDealId,
    details,
    isImportOpen,
    setIsImportOpen,
    importTab,
    setImportTab,
    bulkImportProgress,
    removalProgress,
    campaignOpen,
    setCampaignOpen,
    rawPipelineReportOpen,
    setRawPipelineReportOpen,
    rawPipelineReport,
    rawPipelineReportPageNumber: rawPipelinePageIndex + 1,
    canGoToPreviousRawPipelinePage: rawPipelinePageIndex > 0,
    canGoToNextRawPipelinePage: rawPipelineReport ? !rawPipelineReport.isDone : false,
    goToPreviousRawPipelinePage,
    goToNextRawPipelinePage,
    weightedPipelineReportStage,
    openWeightedPipelineReport,
    weightedPipelineReport,
    weightedPipelineReportPageNumber: weightedPipelinePageIndex + 1,
    canGoToPreviousWeightedPipelinePage: weightedPipelinePageIndex > 0,
    canGoToNextWeightedPipelinePage: weightedPipelineReport ? !weightedPipelineReport.isDone : false,
    goToPreviousWeightedPipelinePage,
    goToNextWeightedPipelinePage,
    isSendingCampaign,
    preview,
    templateSelections,
    setTemplateSelections,
    handleImport,
    handleBulkImportLeads,
    handleRemoveSelected,
    handleSubmitForApproval,
    approvalBusy,
    handleUpdateLossReasons,
    lossReasonBusy,
    handleRemoveAllImportedLeads,
    updateOpportunity,
    addNote,
    saveTemplate,
    handleQueueCampaign,
  };
}
