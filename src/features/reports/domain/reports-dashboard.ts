export const REPORTS_DASHBOARD_VERSION = 1;

export const REPORT_WIDGET_KEYS = [
  "invoice_revenue",
  "lead_conversion",
  "lead_demo_conversion",
  "demo_win_conversion",
  "open_pipeline",
  "top_performer",
  "revenue_trend",
  "conversion_funnel",
  "rep_performance",
  "product_sales_breakdown",
] as const;

export const REPORT_VISUALIZATIONS = [
  "kpi",
  "bar",
  "horizontal_bar",
  "stacked_bar",
  "line",
  "area",
  "pie",
  "donut",
  "table",
] as const;

export const REPORT_DATE_PRESETS = [
  "year_to_date",
  "last_30_days",
  "last_90_days",
  "last_6_months",
  "last_12_months",
  "all_time",
  "custom",
] as const;

export type ReportWidgetKey = (typeof REPORT_WIDGET_KEYS)[number];
export type ReportVisualization = (typeof REPORT_VISUALIZATIONS)[number];
export type ReportWidgetSize = "small" | "medium" | "full";
export type ReportDatePreset = (typeof REPORT_DATE_PRESETS)[number];

export type ReportWidgetPreference = {
  key: ReportWidgetKey;
  visualization: ReportVisualization;
  size: ReportWidgetSize;
};

export type ReportDateRangeInput = {
  preset: ReportDatePreset;
  startDate?: string;
  endDate?: string;
};

export const REPORT_WIDGET_CATALOG: Record<
  ReportWidgetKey,
  {
    title: string;
    description: string;
    visualizations: readonly ReportVisualization[];
    defaultVisualization: ReportVisualization;
    defaultSize: ReportWidgetSize;
  }
> = {
  invoice_revenue: {
    title: "Invoice revenue",
    description: "Non-cancelled invoice value in the selected period.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  lead_conversion: {
    title: "Lead-to-win conversion",
    description: "Won deals compared with leads in the selected period.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  lead_demo_conversion: {
    title: "Lead-to-demo conversion",
    description: "Leads in the selected period that reached a completed demo.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  demo_win_conversion: {
    title: "Demo-to-win conversion",
    description: "Demos completed in the selected period whose deal was won.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  open_pipeline: {
    title: "Open pipeline",
    description: "Open deals with close dates in the selected period.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  top_performer: {
    title: "Top performer",
    description: "Salesperson with the most wins in the selected period.",
    visualizations: ["kpi"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  revenue_trend: {
    title: "Revenue by month",
    description: "Non-cancelled invoice revenue over the selected period.",
    visualizations: ["area", "line", "bar", "table"],
    defaultVisualization: "area",
    defaultSize: "medium",
  },
  conversion_funnel: {
    title: "Conversion funnel",
    description: "Lead and deal progression in the selected period.",
    visualizations: ["horizontal_bar", "bar", "table"],
    defaultVisualization: "horizontal_bar",
    defaultSize: "medium",
  },
  rep_performance: {
    title: "Rep performance",
    description: "Closed and open deals by salesperson.",
    visualizations: ["stacked_bar", "bar", "table"],
    defaultVisualization: "stacked_bar",
    defaultSize: "full",
  },
  product_sales_breakdown: {
    title: "Product sales breakdown",
    description: "Paid invoice line revenue, units, and invoice count by product.",
    visualizations: ["horizontal_bar", "bar", "pie", "donut", "table"],
    defaultVisualization: "horizontal_bar",
    defaultSize: "full",
  },
};

export const DEFAULT_REPORT_WIDGETS: ReportWidgetPreference[] = REPORT_WIDGET_KEYS.map((key) => ({
  key,
  visualization: REPORT_WIDGET_CATALOG[key].defaultVisualization,
  size: REPORT_WIDGET_CATALOG[key].defaultSize,
}));

export const REPORT_VISUALIZATION_LABELS: Record<ReportVisualization, string> = {
  kpi: "KPI card",
  bar: "Bar chart",
  horizontal_bar: "Horizontal bars",
  stacked_bar: "Stacked bars",
  line: "Line chart",
  area: "Area chart",
  pie: "Pie chart",
  donut: "Donut chart",
  table: "Table",
};

export const REPORT_DATE_PRESET_LABELS: Record<ReportDatePreset, string> = {
  year_to_date: "Year to date",
  last_30_days: "Last 30 days",
  last_90_days: "Last 90 days",
  last_6_months: "Last 6 months",
  last_12_months: "Last 12 months",
  all_time: "All time",
  custom: "Custom range",
};
