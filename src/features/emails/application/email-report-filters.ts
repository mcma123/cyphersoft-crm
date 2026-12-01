// Emails > Reports filter state, persisted in the URL (`/emails?section=reports&preset=...`).
import {
  EMAIL_REPORT_PRESETS,
  normalizeEmailLogKinds,
  resolveEmailReportRange,
  type EmailLogKind,
  type EmailLogStatus,
  type EmailReportPeriod,
  type EmailReportPreset,
} from "../../../../convex/emailLog.lib";

export const emailReportPeriods = ["day", "week", "month"] as const satisfies readonly EmailReportPeriod[];
export const emailLogTabs = ["all", "sent", "failed"] as const;
export type EmailLogTab = (typeof emailLogTabs)[number];

/** Raw report search params as they appear in the URL (all optional, all strings). */
export type EmailReportSearch = {
  preset?: EmailReportPreset;
  start?: string;
  end?: string;
  period?: EmailReportPeriod;
  kind?: string;
  status?: EmailLogStatus;
  sender?: string;
  tab?: Exclude<EmailLogTab, "all">;
};

export type EmailReportFilters = {
  preset: EmailReportPreset;
  start: string;
  end: string;
  period: EmailReportPeriod;
  kinds: EmailLogKind[];
  status: EmailLogStatus | null;
  sender: string | null;
  tab: EmailLogTab;
};

export const DEFAULT_EMAIL_REPORT_PRESET: EmailReportPreset = "last_30_days";
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const SENDER_ID = /^[A-Za-z0-9_-]{1,64}$/;

function pick<T extends string>(values: readonly T[], value: unknown): T | undefined {
  return typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : undefined;
}

/** Defensive parser for the report params; unknown or malformed values are dropped. */
export function parseEmailReportSearch(search: Record<string, unknown>): EmailReportSearch {
  const preset = pick(EMAIL_REPORT_PRESETS, search.preset);
  const start = typeof search.start === "string" && DAY_KEY.test(search.start) ? search.start : undefined;
  const end = typeof search.end === "string" && DAY_KEY.test(search.end) ? search.end : undefined;
  const period = pick(emailReportPeriods, search.period);
  const kinds = normalizeEmailLogKinds(typeof search.kind === "string" ? search.kind.split(",") : []);
  const status = pick(["sent", "failed"] as const, search.status);
  const sender = typeof search.sender === "string" && SENDER_ID.test(search.sender) ? search.sender : undefined;
  const tab = pick(["sent", "failed"] as const, search.tab);
  return {
    ...(preset ? { preset } : {}),
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    ...(period ? { period } : {}),
    ...(kinds.length ? { kind: kinds.join(",") } : {}),
    ...(status ? { status } : {}),
    ...(sender ? { sender } : {}),
    ...(tab ? { tab } : {}),
  };
}

/** Grouping that keeps a chart readable for each preset when the user has not chosen one. */
export function defaultPeriodForPreset(preset: EmailReportPreset): EmailReportPeriod {
  if (preset === "this_year") return "month";
  if (preset === "last_3_months") return "week";
  return "day";
}

function localDayKey(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toEmailReportFilters(search: EmailReportSearch): EmailReportFilters {
  const preset = search.preset ?? DEFAULT_EMAIL_REPORT_PRESET;
  const today = localDayKey();
  return {
    preset,
    start: search.start ?? today,
    end: search.end ?? today,
    period: search.period ?? defaultPeriodForPreset(preset),
    kinds: normalizeEmailLogKinds(search.kind ? search.kind.split(",") : []),
    status: search.status ?? null,
    sender: search.sender ?? null,
    tab: search.tab ?? "all",
  };
}

/** Search params for the given filters; defaults are omitted to keep URLs short. */
export function toEmailReportSearch(filters: EmailReportFilters): EmailReportSearch {
  return {
    ...(filters.preset !== DEFAULT_EMAIL_REPORT_PRESET ? { preset: filters.preset } : {}),
    ...(filters.preset === "custom" ? { start: filters.start, end: filters.end } : {}),
    ...(filters.period !== defaultPeriodForPreset(filters.preset) ? { period: filters.period } : {}),
    ...(filters.kinds.length ? { kind: filters.kinds.join(",") } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.sender ? { sender: filters.sender } : {}),
    ...(filters.tab !== "all" ? { tab: filters.tab } : {}),
  };
}

/** Advisory client check for a custom range; the server re-validates. Returns an error message or null. */
export function customRangeError(filters: EmailReportFilters): string | null {
  if (filters.preset !== "custom") return null;
  try {
    resolveEmailReportRange("custom", filters.end || "2000-01-01", filters.start, filters.end);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Choose a valid date range.";
  }
}

/** Query arguments shared by the report, log, and export queries. */
export function emailReportQueryArgs(filters: EmailReportFilters) {
  return {
    preset: filters.preset,
    ...(filters.preset === "custom" ? { startDay: filters.start, endDay: filters.end } : {}),
    ...(filters.kinds.length ? { kinds: filters.kinds } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.sender ? { senderUserId: filters.sender } : {}),
  };
}

/** The table's status: the global status filter wins; otherwise the All / Sent / Failed tab. */
export function emailLogTableStatus(filters: EmailReportFilters): EmailLogStatus | null {
  return filters.status ?? (filters.tab === "all" ? null : filters.tab);
}

export type EmailLogRecordLink =
  | { to: "/leads"; search: { lead: string } }
  | { to: "/deals"; search: { deal: string } }
  | { to: "/contacts"; search: { contact: string } }
  | { to: "/quotes"; search: { quote: string } }
  | { to: "/organizations" };

/** Deep link for a logged email's linked record, when the record type has one. */
export function emailLogRecordLink(targetType: string | null, targetId: string | null): EmailLogRecordLink | null {
  if (!targetType || !targetId) return null;
  if (targetType === "lead") return { to: "/leads", search: { lead: targetId } };
  if (targetType === "deal") return { to: "/deals", search: { deal: targetId } };
  if (targetType === "contact") return { to: "/contacts", search: { contact: targetId } };
  if (targetType === "quote") return { to: "/quotes", search: { quote: targetId } };
  if (targetType === "organization") return { to: "/organizations" };
  return null;
}
