export type EmailHealthKey =
  | "missing_email"
  | "complained"
  | "bounced"
  | "suppressed"
  | "failed"
  | "delayed"
  | "queued"
  | "healthy"
  | "no_activity";

export const emailHealthLabels: Record<EmailHealthKey, string> = {
  missing_email: "Missing email",
  complained: "Complained",
  bounced: "Bounced",
  suppressed: "Suppressed",
  failed: "Failed",
  delayed: "Delivery delayed",
  queued: "Queued",
  healthy: "Healthy",
  no_activity: "No campaign activity",
};

export function localDateKey(value: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

export function dateKeyFromIso(value: string, timeZone: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : localDateKey(date, timeZone);
}

export function subtractDays(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
}

export function preferredLeadSource(lead: { leadSource?: string; source: string }) {
  return lead.leadSource?.trim() || lead.source?.trim() || "Unknown";
}

// Only real contact marks a Lead as touched; Last Contact Date is set only by real contact.
export function isUntouchedLead(lead: {
  numberOfTimesContacted?: number;
  firstContactDate?: string;
  lastContactDate?: string;
}) {
  return !(lead.numberOfTimesContacted ?? 0) && !lead.firstContactDate?.trim() && !lead.lastContactDate?.trim();
}

export function reconcileForecastDemoCount(persistedDemoCount: number, loggedDemosGiven: number) {
  const persisted =
    Number.isSafeInteger(persistedDemoCount) && persistedDemoCount > 0 ? persistedDemoCount : 0;
  const logged =
    Number.isSafeInteger(loggedDemosGiven) && loggedDemosGiven > 0 ? loggedDemosGiven : 0;
  return Math.max(persisted, logged);
}

export function resolveEmailHealth(
  email: string,
  activities: Array<{ status: string }>,
  suppression?: { reason: string },
) {
  if (!email) return { key: "missing_email" as const, label: emailHealthLabels.missing_email };
  if (suppression?.reason === "complained") {
    return { key: "complained" as const, label: emailHealthLabels.complained };
  }
  if (suppression?.reason === "bounced") {
    return { key: "bounced" as const, label: emailHealthLabels.bounced };
  }
  if (suppression) return { key: "suppressed" as const, label: emailHealthLabels.suppressed };
  const statuses = new Set(activities.map((activity) => activity.status));
  if (statuses.has("complained"))
    return { key: "complained" as const, label: emailHealthLabels.complained };
  if (statuses.has("bounced")) return { key: "bounced" as const, label: emailHealthLabels.bounced };
  if (statuses.has("failed")) return { key: "failed" as const, label: emailHealthLabels.failed };
  if (statuses.has("delivery_delayed"))
    return { key: "delayed" as const, label: emailHealthLabels.delayed };
  if (statuses.has("queued")) return { key: "queued" as const, label: emailHealthLabels.queued };
  if (activities.length) return { key: "healthy" as const, label: emailHealthLabels.healthy };
  return { key: "no_activity" as const, label: emailHealthLabels.no_activity };
}

export function paginateRecords<T>(records: T[], cursor: string | undefined, pageSize = 30) {
  const offset = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Dashboard cursor is invalid.");
  const page = records.slice(offset, offset + pageSize);
  const nextOffset = offset + page.length;
  return {
    records: page,
    continueCursor: nextOffset < records.length ? String(nextOffset) : null,
    isDone: nextOffset >= records.length,
  };
}
