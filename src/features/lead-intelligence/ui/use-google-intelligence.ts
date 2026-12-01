import { useCallback, useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";
import type {
  IntelligenceConnection,
  IntelligenceReport,
  IntelligenceReportKey,
} from "../domain/google-intelligence";
import {
  normalizeGoogleIntelligenceError,
  type GoogleIntelligenceLoadError,
} from "../domain/google-intelligence-error";

export function useGoogleIntelligence(
  reportKey: IntelligenceReportKey,
  startDate: string,
  endDate: string,
) {
  const { can, isLoading: sessionLoading } = useSession();
  const canView = can("lead-intelligence", "view");
  const connection = useQuery(
    api.googleIntelligence.getConnectionSummary,
    canView ? {} : "skip",
  ) as IntelligenceConnection | undefined;
  const getReport = useAction(api.googleIntelligenceActions.getReport);
  const beginOAuth = useAction(api.googleIntelligenceActions.beginOAuth);
  const discoverSources = useAction(api.googleIntelligenceActions.discoverSources);
  const saveConfiguration = useMutation(api.googleIntelligence.saveConfiguration);
  const disconnect = useMutation(api.googleIntelligence.disconnect);
  const syncLeadFormsNow = useAction(api.googleIntelligenceActions.syncLeadFormsNow);
  const [report, setReport] = useState<IntelligenceReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<GoogleIntelligenceLoadError | null>(null);

  const load = useCallback(
    async (forceRefresh = false) => {
      if (!canView || !connection?.ready) return;
      setLoading(true);
      setError(null);
      try {
        const result = (await getReport({
          report: reportKey,
          startDate,
          endDate,
          forceRefresh,
        })) as IntelligenceReport;
        setReport(result);
      } catch (caught) {
        setError(normalizeGoogleIntelligenceError(caught));
      } finally {
        setLoading(false);
      }
    },
    [canView, connection?.ready, endDate, getReport, reportKey, startDate],
  );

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
    discoverSources,
    saveConfiguration,
    disconnect,
    syncLeadFormsNow,
  };
}
