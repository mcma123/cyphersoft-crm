import { formatCurrency } from "@/core/utils/money";

export const OWNER_PRESET_LABELS = {
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  year_to_date: "Year to date",
  last_12_months: "Last 12 months",
} as const;
export type OwnerPresetKey = keyof typeof OWNER_PRESET_LABELS;

/** Rand without cents (owners read totals, not cents). */
export function zar(value: number) {
  return formatCurrency(Math.round(value));
}

/** Short rand for chart axes and tight cards: R950, R12k, R1.4m. */
export function zarShort(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}R${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}m`;
  if (abs >= 1_000) return `${sign}R${Math.round(abs / 1_000)}k`;
  return `${sign}R${Math.round(abs)}`;
}

export function percent(value: number | null) {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

export function relativeChange(current: number | null, previous: number | null) {
  if (current === null || previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthName(monthKey: string) {
  return MONTHS[Number(monthKey.slice(5, 7)) - 1] ?? monthKey;
}

export function dayLabel(dayKey: string) {
  const [, month, day] = dayKey.split("-").map(Number);
  return `${day} ${MONTHS[month - 1] ?? ""}`;
}
