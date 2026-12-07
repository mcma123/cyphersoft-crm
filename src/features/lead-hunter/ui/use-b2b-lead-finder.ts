import { useCallback, useEffect, useState } from "react";
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { B2bFilters } from "../../../../convex/leadHunter.lib";
import { useSession } from "@/lib/use-session";

export function leadHunterErrorMessage(error: unknown, fallback = "Something went wrong.") {
  if (error instanceof ConvexError) return String(error.data);
  return error instanceof Error ? error.message : fallback;
}

export function useB2bLeadFinder() {
  const { can, isLoading: sessionLoading } = useSession();
  const canView = can("lead-hunter", "view");
  const canSearch = can("lead-hunter", "create");

  const searches = useQuery(api.leadHunter.listSearches, canView ? {} : "skip");
  const countAction = useAction(api.leadHunterActions.countB2bLeads);
  const startAction = useAction(api.leadHunterActions.startB2bSearch);
  const abortAction = useAction(api.leadHunterActions.abortB2bSearch);
  const importMutation = useMutation(api.leadHunter.importProspectsAsLeads);

  const [selectedSearchId, setSelectedSearchId] = useState<Id<"lead_hunter_searches"> | null>(null);
  const [counting, setCounting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [countTotal, setCountTotal] = useState<number | null>(null);

  // Show the newest search by default.
  useEffect(() => {
    if (!selectedSearchId && searches && searches.length > 0) setSelectedSearchId(searches[0]._id);
  }, [searches, selectedSearchId]);

  const prospects = usePaginatedQuery(
    api.leadHunter.listProspects,
    canView && selectedSearchId ? { searchId: selectedSearchId } : "skip",
    { initialNumItems: 100 },
  );

  const count = useCallback(
    async (filters: B2bFilters) => {
      setCounting(true);
      setCountTotal(null);
      try {
        const { total } = await countAction({ filters });
        setCountTotal(total);
        return total;
      } catch (error) {
        toast.error(leadHunterErrorMessage(error, "Could not count matches."));
        return null;
      } finally {
        setCounting(false);
      }
    },
    [countAction],
  );

  const start = useCallback(
    async (filters: B2bFilters) => {
      setStarting(true);
      try {
        const { searchId } = await startAction({ filters });
        setSelectedSearchId(searchId);
        toast.success("Search started. Results appear here when Apify finishes.");
        return true;
      } catch (error) {
        toast.error(leadHunterErrorMessage(error, "Could not start the search."));
        return false;
      } finally {
        setStarting(false);
      }
    },
    [startAction],
  );

  const abort = useCallback(
    async (searchId: Id<"lead_hunter_searches">) => {
      try {
        await abortAction({ searchId });
        toast.success("Cancelling… results found so far will be kept.");
      } catch (error) {
        toast.error(leadHunterErrorMessage(error, "Could not cancel the search."));
      }
    },
    [abortAction],
  );

  const importAsLeads = useCallback(
    async (prospectIds: Id<"lead_hunter_prospects">[]) => {
      setImporting(true);
      try {
        let imported = 0;
        let skipped = 0;
        for (let i = 0; i < prospectIds.length; i += 100) {
          const result = await importMutation({ prospectIds: prospectIds.slice(i, i + 100) });
          imported += result.imported;
          skipped += result.skippedDuplicates + result.alreadyImported;
        }
        toast.success(
          `${imported} lead${imported === 1 ? "" : "s"} added${skipped ? ` · ${skipped} already in the CRM` : ""}.`,
        );
        return true;
      } catch (error) {
        toast.error(leadHunterErrorMessage(error, "Could not add the leads."));
        return false;
      } finally {
        setImporting(false);
      }
    },
    [importMutation],
  );

  return {
    canView,
    canSearch,
    sessionLoading,
    searches,
    selectedSearchId,
    setSelectedSearchId,
    selectedSearch: searches?.find((search) => search._id === selectedSearchId) ?? null,
    prospects,
    count,
    countTotal,
    setCountTotal,
    counting,
    start,
    starting,
    abort,
    importAsLeads,
    importing,
  };
}
