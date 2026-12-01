export const FOLLOW_UP_DEFAULT_DAYS = 3;
const FOLLOW_UP_PREFIX = "Follow up: ";

// Mirrors convex/taskFollowUp.lib.ts so a single follow-up previews the title the backend creates.
export function buildFollowUpTaskTitle(sourceTitle: string) {
  const title = sourceTitle.trim();
  const base = title.toLowerCase().startsWith(FOLLOW_UP_PREFIX.toLowerCase())
    ? title.slice(FOLLOW_UP_PREFIX.length).trim()
    : title;
  return `${FOLLOW_UP_PREFIX}${base || "task"}`;
}

export function defaultFollowUpDueDate(today: Date = new Date(), days = FOLLOW_UP_DEFAULT_DAYS) {
  const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
  const month = String(due.getMonth() + 1).padStart(2, "0");
  const day = String(due.getDate()).padStart(2, "0");
  return `${due.getFullYear()}-${month}-${day}`;
}
