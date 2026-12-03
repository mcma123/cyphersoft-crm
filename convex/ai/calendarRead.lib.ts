// Date windows and agenda shaping for the AI assistant's get_calendar tool. Import-free.

export const MAX_CALENDAR_DAYS = 31;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** A valid from/to window in workspace dates (default: today only; at most 31 days; swapped if reversed). */
export function calendarWindow(from: string | undefined, to: string | undefined, today: string) {
  let start = from && DATE.test(from) ? from : today;
  let end = to && DATE.test(to) ? to : start;
  if (end < start) [start, end] = [end, start];
  const maxEnd = addDays(start, MAX_CALENDAR_DAYS - 1);
  const truncated = end > maxEnd;
  if (truncated) end = maxEnd;
  return { from: start, to: end, truncated };
}

/** Owner filter like the Calendar page: "me" (default), "all", or a person's full name. */
export function calendarOwnerName(owner: string | undefined, viewerFullName: string) {
  const value = owner?.trim();
  if (!value || value.toLowerCase() === "me") return viewerFullName;
  if (value.toLowerCase() === "all" || value.toLowerCase() === "everyone") return undefined;
  return value;
}

/** Is a workspace wall-time start (YYYY-MM-DDTHH:mm…) inside the window's dates? */
export function inWindow(startAt: string, window: { from: string; to: string }) {
  const day = startAt.slice(0, 10);
  return day >= window.from && day <= window.to;
}

const TYPE_LABELS: Record<string, string> = {
  meeting: "Meeting",
  demo: "Demo",
  blocked_time: "Blocked time",
  follow_up: "Follow-up",
  task_reminder: "Task",
};

export function calendarTypeLabel(sourceType: string) {
  return TYPE_LABELS[sourceType] ?? "Event";
}

export type AgendaItem = {
  date: string;
  time: string;
  endTime: string;
  title: string;
  type: string;
  owner: string;
  where: string;
  with: string;
  joinUrl: string | null;
  notes: string;
  link: string;
};

/** Link for an agenda item: the task or demo itself, otherwise the Calendar. */
export function agendaLink(sourceType: string, sourceId: string | null) {
  if ((sourceType === "follow_up" || sourceType === "task_reminder") && sourceId) return `/tasks?task=${sourceId}`;
  if (sourceType === "demo" && sourceId) return `/demos?demo=${sourceId}`;
  return "/calendar";
}

/** Wall-time "YYYY-MM-DDTHH:mm" or a "…T09:00:00.000Z"-style value → date and HH:mm parts. */
export function splitWallTime(value: string | null) {
  if (!value) return { date: "", time: "" };
  const [date, rest = ""] = value.split("T");
  return { date, time: rest.slice(0, 5) };
}
