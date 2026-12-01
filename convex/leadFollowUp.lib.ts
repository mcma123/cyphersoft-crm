// A Lead's "Next follow-up" is the earliest due date among its open Follow-up tasks (crm_tasks
// linked to the lead). Shared by the Leads list/filters, saved-view counts, Emails > Send, the
// browser, and tests, so it stays import-free (Node's test runner loads it directly).

/** Filter value for leads without an open follow-up. */
export const NO_FOLLOW_UP = "none";

type FollowUpTask = {
  type: string;
  status: string;
  dueDate: string;
  linkedEntityType: string;
  linkedEntityId: string;
  archivedAt?: string | null;
};

// Same rule as isOpenFollowUpTask (taskFollowUp.lib.ts); tests keep them in step.
function isOpenLeadFollowUp(task: FollowUpTask) {
  return (
    task.linkedEntityType === "lead" &&
    task.type === "Follow-up" &&
    task.status !== "Done" &&
    !task.archivedAt
  );
}

/** Lead id -> earliest due date (YYYY-MM-DD) of its open follow-ups; undated ones are ignored. */
export function leadNextFollowUpMap(tasks: readonly FollowUpTask[]) {
  const result = new Map<string, string>();
  for (const task of tasks) {
    if (!isOpenLeadFollowUp(task) || !task.dueDate) continue;
    const current = result.get(task.linkedEntityId);
    if (!current || task.dueDate < current) result.set(task.linkedEntityId, task.dueDate);
  }
  return result;
}

/** Filter options: "No follow-up" first, then each due date in use, earliest first. */
export function nextFollowUpOptions(dates: Iterable<string>) {
  return [NO_FOLLOW_UP, ...Array.from(new Set(dates)).sort()];
}

/** Whether a lead's next follow-up (undefined = none) matches a filter value. */
export function matchesNextFollowUp(nextFollowUp: string | null | undefined, value: string) {
  return value === NO_FOLLOW_UP ? !nextFollowUp : nextFollowUp === value;
}

/** "No follow-up", or a date like "Thu 23 Oct 2026". */
export function formatFollowUpOption(value: string | null | undefined) {
  if (!value || value === NO_FOLLOW_UP) return "No follow-up";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function hasNextFollowUpFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "nextFollowUp");
}

type TaggedTask = {
  linkedEntityType: string;
  linkedEntityId: string;
  tag?: string | null;
  archivedAt?: string | null;
};

/**
 * Lead id -> tags on its tasks (e.g. a follow-up batch "Week 43"). Done tasks keep counting so the
 * tag sticks like a normal tag; archived tasks do not. The Leads Tag filter matches a lead's own
 * Tag or any of these, so leads' own tags are never overwritten.
 */
export function leadTaskTagsMap(tasks: readonly TaggedTask[]) {
  const result = new Map<string, string[]>();
  for (const task of tasks) {
    if (task.linkedEntityType !== "lead" || !task.tag || task.archivedAt) continue;
    const tags = result.get(task.linkedEntityId) ?? [];
    if (!tags.includes(task.tag)) tags.push(task.tag);
    result.set(task.linkedEntityId, tags);
  }
  return result;
}

/** Whether a lead matches a Tag filter value: its own tag or a tag on one of its tasks. */
export function matchesLeadTag(
  ownTag: string | null | undefined,
  taskTags: readonly string[] | null | undefined,
  value: string,
) {
  return ownTag === value || Boolean(taskTags?.includes(value));
}

export function hasTagFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "tag");
}
