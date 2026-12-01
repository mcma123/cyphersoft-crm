import { useCallback, useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";
import type { MetaAdsReport, MetaIntelligenceConnection } from "../domain/meta-intelligence";

function metaErrorMessage(error: unknown) {
  if (error instanceof ConvexError) return String(error.data);
  return error instanceof Error ? error.message : "The Meta Ads report could not be loaded.";
}

export function useMetaIntelligence(startDate: string, endDate: string) {
  const { can, isLoading: sessionLoading } = useSession();
  const canView = can("lead-intelligence", "view");
  const connection = useQuery(api.metaIntelligence.getConnectionSummary, canView ? {} : "skip") as MetaIntelligenceConnection | undefined;
  const getDashboard = useAction(api.metaIntelligenceActions.getDashboard);
  const beginOAuth = useAction(api.metaIntelligenceActions.beginOAuth);
  const discoverAdAccounts = useAction(api.metaIntelligenceActions.discoverAdAccounts);
  const saveConfiguration = useMutation(api.metaIntelligence.saveConfiguration);
  const disconnect = useMutation(api.metaIntelligence.disconnect);
  const syncLeadFormsNow = useAction(api.metaIntelligenceActions.syncMetaLeadFormsNow);
  const [report, setReport] = useState<MetaAdsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh = false) => {
    if (!canView || !connection?.ready) return;
    setLoading(true);
    setError(null);
    try {
      setReport(await getDashboard({ startDate, endDate, forceRefresh }) as MetaAdsReport);
    } catch (caught) {
      setError(metaErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [canView, connection?.ready, endDate, getDashboard, startDate]);

  useEffect(() => {
    setReport(null);
    void load();
  }, [load]);

  return {
    canView,
    sessionLoading,
    connection,
    report,
    loading,
    error,
    refresh: () => load(true),
    connect: async () => {
      const result = await beginOAuth({});
      window.location.assign(result.authorizationUrl);
    },
    discoverAdAccounts,
    saveConfiguration,
    disconnect,
    syncLeadFormsNow,
  };
}
