import { useEffect, useMemo, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import { mergeMetaAdSpend, type MetaAdSpendRow } from "../../../../convex/metaAdReport.lib";
import type { ReportsDashboardController } from "./use-reports-overview";

type SpendState =
  | { status: "loading" }
  | { status: "ready"; currency: string; rows: MetaAdSpendRow[]; warning?: string }
  | { status: "error"; message: string };

function errorMessage(error: unknown) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return error instanceof Error && error.message ? error.message : "Meta spend could not be loaded.";
}

/** Reports > Meta ads ROI (admins): CRM conversions per ad for the page period, joined with Meta spend. */
export function useMetaAdReport(dashboard: ReportsDashboardController, enabled: boolean) {
  const args =
    enabled && dashboard.customRangeValid
      ? {
          dateRange: {
            preset: dashboard.datePreset,
            startDate: dashboard.datePreset === "custom" ? dashboard.customStartDate : undefined,
            endDate: dashboard.datePreset === "custom" ? dashboard.customEndDate : undefined,
          },
        }
      : "skip";
  const conversions = useQuery(api.reports.getMetaAdConversions, args);
  const getAdSpend = useAction(api.metaIntelligenceActions.getAdSpend);
  const [spend, setSpend] = useState<SpendState>({ status: "loading" });
  const startDate = conversions?.spendRange.startDate;
  const endDate = conversions?.spendRange.endDate;

  useEffect(() => {
    if (!enabled || !startDate || !endDate) return;
    let cancelled = false;
    setSpend({ status: "loading" });
    getAdSpend({ startDate, endDate })
      .then((result) => {
        if (cancelled) return;
        const payload = result as { currency?: string; rows?: MetaAdSpendRow[]; warning?: string };
        setSpend({ status: "ready", currency: payload.currency || "ZAR", rows: payload.rows ?? [], warning: payload.warning });
      })
      .catch((error: unknown) => {
        if (!cancelled) setSpend({ status: "error", message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, endDate, getAdSpend, startDate]);

  const report = useMemo(
    () =>
      conversions
        ? mergeMetaAdSpend(conversions, spend.status === "ready" ? spend.rows : null)
        : undefined,
    [conversions, spend],
  );

  return {
    report,
    spend,
    currency: spend.status === "ready" ? spend.currency : "ZAR",
    trackingSince: conversions?.trackingSince ?? null,
    spendRange: conversions?.spendRange ?? null,
    isLoading: enabled && conversions === undefined,
  };
}
