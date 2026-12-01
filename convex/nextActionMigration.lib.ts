// Pure rules for retiring Lead/Deal "Next action" fields into Tasks (nextActionMigration.ts).
// Import-free so node tests can load it directly.

export const MAX_NEXT_ACTION_TITLE_LENGTH = 200;

export type NextActionSource = {
  text?: string;
  date?: string;
  // Lead/Deal name used when there is a date but no text.
  label: string;
};

export type NextActionTask = {
  title: string;
  description: string;
  status: "To Do" | "Done";
  dueDate: string;
  reminderAt: string;
  completedAt: string;
  bucket: "open" | "done" | "undated";
};

/** A real YYYY-MM-DD day (an ISO date-time keeps its date part), otherwise null. */
export function parseNextActionDate(value: string | undefined) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value?.trim() ?? "");
  if (!match) return null;
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

export function hasNextAction(source: { text?: string; date?: string }) {
  return Boolean(source.text?.trim() || source.date?.trim());
}

/**
 * Today or later → open To Do due that day; earlier → Done on that day; no usable date → open, undated.
 * `todayKey` is today's YYYY-MM-DD in the workspace time zone.
 */
export function buildNextActionTask(source: NextActionSource, todayKey: string): NextActionTask | null {
  if (!hasNextAction(source)) return null;
  const text = (source.text ?? "").replace(/\s+/g, " ").trim();
  const rawDate = source.date?.trim() ?? "";
  const day = parseNextActionDate(rawDate);

  const notes: string[] = [];
  let title = text || `Follow up with ${source.label.trim() || "this record"}`;
  if (title.length > MAX_NEXT_ACTION_TITLE_LENGTH) {
    notes.push(text);
    title = `${title.slice(0, MAX_NEXT_ACTION_TITLE_LENGTH - 1).trimEnd()}…`;
  }
  if (rawDate && !day) notes.push(`Original next action date: ${rawDate}`);
  const description = notes.join("\n\n");

  if (!day) {
    return { title, description, status: "To Do", dueDate: "", reminderAt: "", completedAt: "", bucket: "undated" };
  }
  if (day < todayKey) {
    return { title, description, status: "Done", dueDate: day, reminderAt: "", completedAt: `${day}T12:00:00.000Z`, bucket: "done" };
  }
  return { title, description, status: "To Do", dueDate: day, reminderAt: `${day}T09:00:00.000Z`, completedAt: "", bucket: "open" };
}

/**
 * A Lead-linked Deal showed its Lead's next action whenever the Lead had one, so the Lead's task
 * covers it. Only a Deal whose Lead never had next-action fields contributes its own task.
 */
export function dealUsesLeadNextAction(lead: { nextAction?: string; nextActionDate?: string } | null) {
  return Boolean(lead) && (lead!.nextAction !== undefined || lead!.nextActionDate !== undefined);
}

export const RETIRED_LEAD_VIEW_COLUMNS = ["nextAction", "nextActionDate"] as const;
export const RETIRED_DEAL_VIEW_COLUMNS = ["nextAction", "followUpDate"] as const;

/** Drops retired columns from a saved view; returns null when nothing changes. */
export function stripRetiredViewColumns<
  T extends { filters: { column: string; value: string }[]; visibleColumns: string[]; sort?: { key: string; dir: "asc" | "desc" } },
>(view: T, retired: readonly string[]) {
  const filters = view.filters.filter((filter) => !retired.includes(filter.column));
  const visibleColumns = view.visibleColumns.filter((column) => !retired.includes(column));
  const sortRetired = Boolean(view.sort && retired.includes(view.sort.key));
  if (filters.length === view.filters.length && visibleColumns.length === view.visibleColumns.length && !sortRetired) {
    return null;
  }
  return { filters, visibleColumns, ...(sortRetired ? { sort: undefined } : {}) };
}
