import { useCallback, useEffect, useState } from "react";
import { useAction, useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { MapsSearchInput } from "../../../../convex/leadHunterMaps.lib";
import { useSession } from "@/lib/use-session";
import { leadHunterErrorMessage } from "./use-b2b-lead-finder";

export function useGoogleMapsScraper() {
  const { can, isLoading: sessionLoading } = useSession();
  const canView = can("lead-hunter", "view");
  const canSearch = can("lead-hunter", "create");

  const searches = useQuery(api.leadHunterMaps.listPlaceSearches, canView ? {} : "skip");
  const startAction = useAction(api.leadHunterMapsActions.startMapsSearch);
  const abortAction = useAction(api.leadHunterMapsActions.abortMapsSearch);
  const importMutation = useMutation(api.leadHunterMaps.importPlacesAsLeads);

  const [selectedSearchId, setSelectedSearchId] = useState<Id<"lead_hunter_place_searches"> | null>(null);
  const [starting, setStarting] = useState(false);
  const [importing, setImporting] = useState(false);

  // Show the newest search by default.
  useEffect(() => {
    if (!selectedSearchId && searches && searches.length > 0) setSelectedSearchId(searches[0]._id);
  }, [searches, selectedSearchId]);

  const places = usePaginatedQuery(
    api.leadHunterMaps.listPlaces,
    canView && selectedSearchId ? { searchId: selectedSearchId } : "skip",
    { initialNumItems: 100 },
  );

  const start = useCallback(
    async (input: MapsSearchInput) => {
      setStarting(true);
      try {
        const { searchId } = await startAction({ input });
        setSelectedSearchId(searchId);
        toast.success("Search started. Businesses appear here when Apify finishes.");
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
    async (searchId: Id<"lead_hunter_place_searches">) => {
      try {
        await abortAction({ searchId });
        toast.success("Cancelling… businesses found so far will be kept.");
      } catch (error) {
        toast.error(leadHunterErrorMessage(error, "Could not cancel the search."));
      }
    },
    [abortAction],
  );

  const importAsLeads = useCallback(
    async (placeIds: Id<"lead_hunter_places">[]) => {
      setImporting(true);
      try {
        let imported = 0;
        let skipped = 0;
        for (let i = 0; i < placeIds.length; i += 100) {
          const result = await importMutation({ placeIds: placeIds.slice(i, i + 100) });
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
    places,
    start,
    starting,
    abort,
    importAsLeads,
    importing,
  };
}
