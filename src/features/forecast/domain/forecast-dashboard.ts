export const FORECAST_DASHBOARD_VERSION = 1;

export const FORECAST_WIDGET_KEYS = [
  "lifecycle_funnel",
  "lead_buckets",
  "completed_demos",
  "email_health",
  "invoices_by_account",
  "leads_by_source",
  "pipeline_probability",
  "deals_stage_status",
  "quote_status",
  "invoice_status",
  "invoice_revenue_trend",
  "demo_performance",
  "owner_performance",
  "lead_creation_trend",
] as const;

export const FORECAST_VISUALIZATIONS = [
  "kpi",
  "funnel",
  "bar",
  "horizontal_bar",
  "stacked_bar",
  "line",
  "area",
  "pie",
  "donut",
  "table",
] as const;

export type ForecastWidgetKey = (typeof FORECAST_WIDGET_KEYS)[number];
export type ForecastVisualization = (typeof FORECAST_VISUALIZATIONS)[number];
export type ForecastWidgetSize = "small" | "medium" | "full";

export type ForecastWidgetPreference = {
  key: ForecastWidgetKey;
  visualization: ForecastVisualization;
  size: ForecastWidgetSize;
};

export const FORECAST_WIDGET_CATALOG: Record<
  ForecastWidgetKey,
  {
    title: string;
    description: string;
    visualizations: readonly ForecastVisualization[];
    defaultVisualization: ForecastVisualization;
    defaultSize: ForecastWidgetSize;
    drilldown?: "leads_by_source" | "email_health" | "invoices_by_account";
  }
> = {
  lifecycle_funnel: {
    title: "Sales lifecycle funnel",
    description: "Current records from Leads through closed outcomes.",
    visualizations: ["funnel", "bar", "table"],
    defaultVisualization: "funnel",
    defaultSize: "full",
  },
  lead_buckets: {
    title: "Lead buckets",
    description: "Uncontacted (0%), today's, and seven-day lead counts.",
    visualizations: ["kpi", "bar", "table"],
    defaultVisualization: "kpi",
    defaultSize: "medium",
  },
  completed_demos: {
    title: "Completed demos",
    description: "All demos marked as completed.",
    visualizations: ["kpi", "bar", "table"],
    defaultVisualization: "kpi",
    defaultSize: "small",
  },
  email_health: {
    title: "Lead email health",
    description: "Delivery, bounce, complaint, and campaign activity health.",
    visualizations: ["donut", "pie", "bar", "table"],
    defaultVisualization: "donut",
    defaultSize: "medium",
    drilldown: "email_health",
  },
  invoices_by_account: {
    title: "Invoices per account",
    description: "Invoice volume, paid value, and outstanding value by account.",
    visualizations: ["horizontal_bar", "stacked_bar", "table"],
    defaultVisualization: "horizontal_bar",
    defaultSize: "medium",
    drilldown: "invoices_by_account",
  },
  leads_by_source: {
    title: "Leads by source",
    description: "Lead acquisition sources with grouped record details.",
    visualizations: ["pie", "donut", "bar", "table"],
    defaultVisualization: "pie",
    defaultSize: "medium",
    drilldown: "leads_by_source",
  },
  pipeline_probability: {
    title: "Pipeline by probability",
    description: "Current deals grouped by forecast probability.",
    visualizations: ["bar", "horizontal_bar", "table"],
    defaultVisualization: "bar",
    defaultSize: "medium",
  },
  deals_stage_status: {
    title: "Deals by stage",
    description: "Deal stage and status distribution.",
    visualizations: ["bar", "pie", "table"],
    defaultVisualization: "bar",
    defaultSize: "medium",
  },
  quote_status: {
    title: "Quote status",
    description: "Draft, sent, accepted, and declined quotes.",
    visualizations: ["donut", "pie", "bar", "table"],
    defaultVisualization: "donut",
    defaultSize: "medium",
  },
  invoice_status: {
    title: "Invoice status",
    description: "Draft, sent, paid, and cancelled invoices.",
    visualizations: ["pie", "bar", "table"],
    defaultVisualization: "pie",
    defaultSize: "medium",
  },
  invoice_revenue_trend: {
    title: "Invoice revenue trend",
    description: "Non-cancelled invoice value over the last twelve months.",
    visualizations: ["line", "area", "bar", "table"],
    defaultVisualization: "area",
    defaultSize: "medium",
  },
  demo_performance: {
    title: "Demo performance",
    description: "Demos grouped by type and recorded outcome.",
    visualizations: ["bar", "pie", "table"],
    defaultVisualization: "bar",
    defaultSize: "medium",
  },
  owner_performance: {
    title: "Sales-owner performance",
    description: "Leads, demos, open deals, and wins by owner.",
    visualizations: ["stacked_bar", "bar", "table"],
    defaultVisualization: "stacked_bar",
    defaultSize: "full",
  },
  lead_creation_trend: {
    title: "Lead creation trend",
    description: "New lead volume over the last twelve months.",
    visualizations: ["line", "area", "bar", "table"],
    defaultVisualization: "line",
    defaultSize: "medium",
  },
};

export const DEFAULT_FORECAST_WIDGETS: ForecastWidgetPreference[] = [
  { key: "lifecycle_funnel", visualization: "funnel", size: "full" },
  { key: "lead_buckets", visualization: "kpi", size: "medium" },
  { key: "completed_demos", visualization: "kpi", size: "small" },
  { key: "email_health", visualization: "donut", size: "medium" },
  { key: "invoices_by_account", visualization: "horizontal_bar", size: "medium" },
  { key: "leads_by_source", visualization: "pie", size: "medium" },
];

export const VISUALIZATION_LABELS: Record<ForecastVisualization, string> = {
  kpi: "KPI cards",
  funnel: "Funnel",
  bar: "Bar chart",
  horizontal_bar: "Horizontal bars",
  stacked_bar: "Stacked bars",
  line: "Line chart",
  area: "Area chart",
  pie: "Pie chart",
  donut: "Donut chart",
  table: "Table",
};
