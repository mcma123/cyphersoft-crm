import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import {
  DEFAULT_REPORT_WIDGETS,
  REPORTS_DASHBOARD_VERSION,
  REPORT_WIDGET_CATALOG,
  type ReportDatePreset,
  type ReportVisualization,
  type ReportWidgetKey,
  type ReportWidgetPreference,
  type ReportWidgetSize,
} from "@/features/reports/domain/reports-dashboard";

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function yearStartKey() {
  return `${new Date().getFullYear()}-01-01`;
}

export function useReportsOverview(canView: boolean) {
  const preferences = useQuery(api.reports.getDashboardPreferences, canView ? {} : "skip");
  const savePreferences = useMutation(api.reports.saveDashboardPreferences);
  const [widgets, setWidgets] = useState<ReportWidgetPreference[]>(DEFAULT_REPORT_WIDGETS);
  const [datePreset, setDatePresetState] = useState<ReportDatePreset>("year_to_date");
  const [customStartDate, setCustomStartDate] = useState(yearStartKey);
  const [customEndDate, setCustomEndDate] = useState(todayKey);
  // Admins and Sales Managers: one salesperson's work (null = everyone).
  const [salespersonUserId, setSalespersonUserId] = useState<string | null>(null);
  const hydrated = useRef(false);

  useEffect(() => {
    if (!preferences || hydrated.current) return;
    const valid = preferences.widgets.flatMap((widget) => {
      const catalog = REPORT_WIDGET_CATALOG[widget.key as ReportWidgetKey];
      if (
        !catalog ||
        !catalog.visualizations.includes(widget.visualization as ReportVisualization)
      ) {
        return [];
      }
      return [widget as ReportWidgetPreference];
    });
    setWidgets(valid);
    setDatePresetState(preferences.datePreset as ReportDatePreset);
    hydrated.current = true;
  }, [preferences]);

  const customRangeValid =
    datePreset !== "custom" ||
    (Boolean(customStartDate) && Boolean(customEndDate) && customStartDate <= customEndDate);
  const liveOverview = useQuery(
    api.reports.getOverview,
    canView && preferences !== undefined && customRangeValid
      ? {
          dateRange: {
            preset: datePreset,
            startDate: datePreset === "custom" ? customStartDate : undefined,
            endDate: datePreset === "custom" ? customEndDate : undefined,
          },
          ...(salespersonUserId ? { salespersonUserId: salespersonUserId as never } : {}),
        }
      : "skip",
  );
  // Keep showing the previous figures while another salesperson's (or period's) load.
  const lastOverview = useRef(liveOverview);
  if (liveOverview) lastOverview.current = liveOverview;
  const overview = liveOverview ?? (customRangeValid ? lastOverview.current : undefined);
  // Kept while a new salesperson's figures load, so the picker doesn't disappear.
  const [salespeople, setSalespeople] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (overview) setSalespeople(overview.salespeople.map((person) => ({ id: String(person.id), name: person.name })));
  }, [overview]);

  async function persist(
    nextWidgets: ReportWidgetPreference[],
    nextPreset: Exclude<ReportDatePreset, "custom">,
    previousWidgets: ReportWidgetPreference[],
    previousPreset: ReportDatePreset,
  ) {
    setWidgets(nextWidgets);
    setDatePresetState(nextPreset);
    try {
      await savePreferences({
        version: REPORTS_DASHBOARD_VERSION,
        datePreset: nextPreset,
        widgets: nextWidgets,
      });
    } catch (error) {
      setWidgets(previousWidgets);
      setDatePresetState(previousPreset);
      toast.error("Reports preferences were not saved", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
  }

  function persistedPreset(): Exclude<ReportDatePreset, "custom"> {
    const saved = preferences?.datePreset as ReportDatePreset | undefined;
    return saved && saved !== "custom" ? saved : "year_to_date";
  }

  function setDatePreset(next: ReportDatePreset) {
    const previous = datePreset;
    setDatePresetState(next);
    if (next !== "custom") void persist(widgets, next, widgets, previous);
  }

  function updateCustomRange(startDate: string, endDate: string) {
    setCustomStartDate(startDate);
    setCustomEndDate(endDate);
  }

  function saveWidgets(next: ReportWidgetPreference[], previous: ReportWidgetPreference[]) {
    void persist(next, persistedPreset(), previous, datePreset);
    if (datePreset === "custom") setDatePresetState("custom");
  }

  function addWidget(key: ReportWidgetKey) {
    if (widgets.some((widget) => widget.key === key)) return;
    const item = REPORT_WIDGET_CATALOG[key];
    saveWidgets(
      [...widgets, { key, visualization: item.defaultVisualization, size: item.defaultSize }],
      widgets,
    );
  }

  function removeWidget(key: ReportWidgetKey) {
    saveWidgets(
      widgets.filter((widget) => widget.key !== key),
      widgets,
    );
  }

  function updateWidget(
    key: ReportWidgetKey,
    patch: Partial<Pick<ReportWidgetPreference, "visualization" | "size">>,
  ) {
    saveWidgets(
      widgets.map((widget) => (widget.key === key ? { ...widget, ...patch } : widget)),
      widgets,
    );
  }

  function moveWidget(key: ReportWidgetKey, direction: -1 | 1) {
    const index = widgets.findIndex((widget) => widget.key === key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    [next[index], next[target]] = [next[target], next[index]];
    saveWidgets(next, widgets);
  }

  function reorderWidget(sourceKey: ReportWidgetKey, targetKey: ReportWidgetKey) {
    if (sourceKey === targetKey) return;
    const sourceIndex = widgets.findIndex((widget) => widget.key === sourceKey);
    const targetIndex = widgets.findIndex((widget) => widget.key === targetKey);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const next = [...widgets];
    const [source] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, source);
    saveWidgets(next, widgets);
  }

  function resetWidgets() {
    saveWidgets(
      DEFAULT_REPORT_WIDGETS.map((widget) => ({ ...widget })),
      widgets,
    );
  }

  return {
    overview,
    widgets,
    datePreset,
    customStartDate,
    customEndDate,
    customRangeValid,
    salespeople,
    salespersonUserId,
    setSalespersonUserId,
    isLoading:
      canView && (preferences === undefined || (customRangeValid && overview === undefined)),
    setDatePreset,
    updateCustomRange,
    addWidget,
    removeWidget,
    updateWidget,
    moveWidget,
    reorderWidget,
    resetWidgets,
  };
}

export type ReportsDashboardController = ReturnType<typeof useReportsOverview>;
export type { ReportVisualization, ReportWidgetKey, ReportWidgetSize };
