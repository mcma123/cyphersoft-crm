import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import {
  DEFAULT_FORECAST_WIDGETS,
  FORECAST_DASHBOARD_VERSION,
  FORECAST_WIDGET_CATALOG,
  type ForecastVisualization,
  type ForecastWidgetKey,
  type ForecastWidgetPreference,
  type ForecastWidgetSize,
} from "../domain/forecast-dashboard";

export function useForecastDashboard(enabled: boolean) {
  // Admins and Sales Managers: one salesperson's work (null = everyone).
  const [salespersonUserId, setSalespersonUserId] = useState<string | null>(null);
  const liveOverview = useQuery(
    api.forecastDashboard.getDashboardOverview,
    enabled ? (salespersonUserId ? { salespersonUserId: salespersonUserId as never } : {}) : "skip",
  );
  // Keep showing the previous figures while another salesperson's load (no full-page skeleton).
  const lastOverview = useRef(liveOverview);
  if (liveOverview) lastOverview.current = liveOverview;
  const overview = liveOverview ?? lastOverview.current;
  const isRefreshing = enabled && liveOverview === undefined && overview !== undefined;
  // Kept while a new salesperson's figures load, so the picker doesn't disappear.
  const [salespeople, setSalespeople] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (overview) setSalespeople(overview.salespeople.map((person) => ({ id: String(person.id), name: person.name })));
  }, [overview]);
  const preferences = useQuery(
    api.forecastDashboard.getDashboardPreferences,
    enabled ? {} : "skip",
  );
  const savePreferences = useMutation(api.forecastDashboard.saveDashboardPreferences);
  const [widgets, setWidgets] = useState<ForecastWidgetPreference[]>(DEFAULT_FORECAST_WIDGETS);
  const hydratedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!overview || !preferences || hydratedUserId.current === overview.viewer.id) return;
    const valid = preferences.widgets.flatMap((widget) => {
      const catalog = FORECAST_WIDGET_CATALOG[widget.key as ForecastWidgetKey];
      if (
        !catalog ||
        !catalog.visualizations.includes(widget.visualization as ForecastVisualization)
      ) {
        return [];
      }
      return [widget as ForecastWidgetPreference];
    });
    setWidgets(valid);
    hydratedUserId.current = overview.viewer.id;
  }, [overview, preferences]);

  async function persist(next: ForecastWidgetPreference[], previous: ForecastWidgetPreference[]) {
    setWidgets(next);
    try {
      await savePreferences({ version: FORECAST_DASHBOARD_VERSION, widgets: next });
    } catch (error) {
      setWidgets(previous);
      toast.error("Dashboard layout was not saved", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    }
  }

  function addWidget(key: ForecastWidgetKey) {
    if (widgets.some((widget) => widget.key === key)) return;
    const item = FORECAST_WIDGET_CATALOG[key];
    void persist(
      [...widgets, { key, visualization: item.defaultVisualization, size: item.defaultSize }],
      widgets,
    );
  }

  function removeWidget(key: ForecastWidgetKey) {
    void persist(
      widgets.filter((widget) => widget.key !== key),
      widgets,
    );
  }

  function updateWidget(
    key: ForecastWidgetKey,
    patch: Partial<Pick<ForecastWidgetPreference, "visualization" | "size">>,
  ) {
    const next = widgets.map((widget) => (widget.key === key ? { ...widget, ...patch } : widget));
    void persist(next, widgets);
  }

  function moveWidget(key: ForecastWidgetKey, direction: -1 | 1) {
    const index = widgets.findIndex((widget) => widget.key === key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= widgets.length) return;
    const next = [...widgets];
    [next[index], next[target]] = [next[target], next[index]];
    void persist(next, widgets);
  }

  function reorderWidget(sourceKey: ForecastWidgetKey, targetKey: ForecastWidgetKey) {
    if (sourceKey === targetKey) return;
    const sourceIndex = widgets.findIndex((widget) => widget.key === sourceKey);
    const targetIndex = widgets.findIndex((widget) => widget.key === targetKey);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const next = [...widgets];
    const [source] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, source);
    void persist(next, widgets);
  }

  function resetWidgets() {
    void persist(
      DEFAULT_FORECAST_WIDGETS.map((widget) => ({ ...widget })),
      widgets,
    );
  }

  return {
    overview,
    isRefreshing,
    salespeople,
    salespersonUserId,
    setSalespersonUserId,
    widgets,
    isLoading: enabled && (overview === undefined || preferences === undefined),
    addWidget,
    removeWidget,
    updateWidget,
    moveWidget,
    reorderWidget,
    resetWidgets,
  };
}

export type ForecastDashboardController = ReturnType<typeof useForecastDashboard>;
export type { ForecastVisualization, ForecastWidgetKey, ForecastWidgetSize };
