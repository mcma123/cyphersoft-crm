export const FORECAST_PROBABILITIES = [0, 10, 20, 40, 50, 80, 100] as const;
export type ForecastProbability = (typeof FORECAST_PROBABILITIES)[number];

export const FORECAST_TEMPLATE_VARIABLES = [
  {
    name: "contact_first_name",
    label: "Contact first name",
    token: "{{contact_first_name}}",
  },
  {
    name: "contact_name",
    label: "Contact full name",
    token: "{{contact_name}}",
  },
  {
    name: "company_name",
    label: "Company name",
    token: "{{company_name}}",
  },
  {
    name: "salesperson_name",
    label: "Salesperson name",
    token: "{{salesperson_name}}",
  },
  {
    name: "product_name",
    label: "Product name",
    token: "{{product_name}}",
  },
] as const;

export const FORECAST_STAGE = {
  0: {
    label: "Uncontacted",
    description: "Lead not contacted",
    color: "bg-slate-500",
    soft: "bg-slate-50 text-slate-700 border-slate-200",
  },
  10: {
    label: "Contacted",
    description: "Emailed, called, or WhatsApp",
    color: "bg-sky-500",
    soft: "bg-sky-50 text-sky-700 border-sky-200",
  },
  20: {
    label: "Demo given",
    description: "Demo completed",
    color: "bg-cyan-500",
    soft: "bg-cyan-50 text-cyan-700 border-cyan-200",
  },
  40: {
    label: "Quote created",
    description: "Awaiting sales manager approval",
    color: "bg-indigo-500",
    soft: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  50: {
    label: "Quote approved",
    description: "Approved by sales manager, ready to send",
    color: "bg-violet-500",
    soft: "bg-violet-50 text-violet-700 border-violet-200",
  },
  80: {
    label: "Proforma invoice",
    description: "Quote approved as a proforma invoice, awaiting payment",
    color: "bg-amber-500",
    soft: "bg-amber-50 text-amber-800 border-amber-200",
  },
  100: {
    label: "Closed won",
    description: "Invoice paid",
    color: "bg-emerald-500",
    soft: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
} satisfies Record<
  ForecastProbability,
  { label: string; description: string; color: string; soft: string }
>;

/** Campaigns "Closed lost" card and filter (status, not a probability). */
export const FORECAST_LOST_STAGE = {
  label: "Closed lost",
  description: "Deal lost",
  color: "bg-rose-500",
  soft: "bg-rose-50 text-rose-700 border-rose-200",
};

export function isForecastProbability(value: number): value is ForecastProbability {
  return FORECAST_PROBABILITIES.includes(value as ForecastProbability);
}

const FORECAST_CHART_CATEGORY_LABELS: Record<string, string> = {
  lifecycle_funnel: "Lifecycle stage",
  lead_buckets: "Lead group",
  completed_demos: "Demo group",
  email_health: "Email status",
  invoices_by_account: "Account",
  leads_by_source: "Lead source",
  pipeline_probability: "Probability",
  deals_stage_status: "Stage",
  quote_status: "Quote status",
  invoice_status: "Invoice status",
  invoice_revenue_trend: "Month",
  demo_performance: "Demo outcome",
  owner_performance: "Owner",
  lead_creation_trend: "Month",
};

export function forecastChartCategoryLabel(widgetKey: string) {
  return FORECAST_CHART_CATEGORY_LABELS[widgetKey] ?? "Category";
}

export function formatForecastChartCategory(widgetKey: string, rawValue: string | number) {
  const value = String(rawValue).trim();
  if (!value) return "Unknown";

  if (widgetKey === "pipeline_probability" || widgetKey === "deals_stage_status") {
    const match = /^(0|10|20|40|50|80|100)%?$/.exec(value);
    if (match) {
      const probability = Number(match[1]);
      if (isForecastProbability(probability)) {
        return `${probability}% · ${FORECAST_STAGE[probability].label}`;
      }
    }
  }

  return value;
}

export function forecastChartTooltipLabel(
  widgetKey: string,
  fallbackValue: string | number,
  payloadValue?: string | number,
) {
  const category = formatForecastChartCategory(widgetKey, payloadValue ?? fallbackValue);
  return `${forecastChartCategoryLabel(widgetKey)}: ${category}`;
}

export function formatZar(value: number) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function daysSince(value: string | null) {
  if (!value) return Number.POSITIVE_INFINITY;
  return Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
}
