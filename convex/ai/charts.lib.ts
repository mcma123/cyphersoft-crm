// Chart specs for the AI assistant's show_chart tool. Import-free so Node tests can load it.

export const CHART_KINDS = [
  "pipeline_by_stage",
  "leads_by_source",
  "leads_by_status",
  "tasks_by_status",
  "tasks_due_next_7_days",
] as const;

export type ChartKind = (typeof CHART_KINDS)[number];

export type ChartPoint = { label: string; value: number; secondary?: number };

/** What the chat draws. `secondary` is an optional second number shown in the tooltip (e.g. Rand value). */
export type ChartSpec = {
  chart: ChartKind;
  /** Every assistant chart is one measure across categories, so a single-colour bar chart. */
  type: "bar";
  title: string;
  valueLabel: string;
  secondaryLabel?: string;
  data: ChartPoint[];
  total: number;
  scopeNote: string;
  link: string;
};

/** Count (and optionally sum) records per label, largest first, folding the tail into "Other". */
export function groupForChart<T>(
  records: readonly T[],
  labelOf: (record: T) => string,
  options: { limit?: number; secondaryOf?: (record: T) => number } = {},
): ChartPoint[] {
  const groups = new Map<string, ChartPoint>();
  for (const record of records) {
    const label = labelOf(record).trim() || "Unknown";
    const point = groups.get(label) ?? { label, value: 0, ...(options.secondaryOf ? { secondary: 0 } : {}) };
    point.value += 1;
    if (options.secondaryOf) point.secondary = (point.secondary ?? 0) + (options.secondaryOf(record) || 0);
    groups.set(label, point);
  }
  const sorted = [...groups.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const limit = options.limit ?? 8;
  if (sorted.length <= limit) return sorted;
  const head = sorted.slice(0, limit - 1);
  const tail = sorted.slice(limit - 1);
  const other: ChartPoint = {
    label: "Other",
    value: tail.reduce((sum, point) => sum + point.value, 0),
    ...(options.secondaryOf ? { secondary: tail.reduce((sum, point) => sum + (point.secondary ?? 0), 0) } : {}),
  };
  return [...head, other];
}

/** One bar per day for the next `days` days (YYYY-MM-DD → "Thu 3"), counting due dates. */
export function dueDateBuckets(dueDates: readonly string[], today: string, days = 7): ChartPoint[] {
  const start = new Date(`${today}T00:00:00Z`);
  const buckets: ChartPoint[] = [];
  const index = new Map<string, ChartPoint>();
  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(start.getTime() + offset * 86_400_000);
    const key = day.toISOString().slice(0, 10);
    const label = `${day.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${day.getUTCDate()}`;
    const point = { label, value: 0 };
    buckets.push(point);
    index.set(key, point);
  }
  for (const due of dueDates) {
    const point = index.get(due.slice(0, 10));
    if (point) point.value += 1;
  }
  return buckets;
}
