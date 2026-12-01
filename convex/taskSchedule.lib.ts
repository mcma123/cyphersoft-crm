// Task due time and reminder rules shared by Convex, the browser and node tests. Import-free.
// `dueDate` stays a YYYY-MM-DD day; `dueTime` is an optional HH:mm in the workspace time zone;
// `reminderAt` is the UTC instant the reminder fires, computed from the two and a preset.

export const TASK_REMINDER_PRESETS = [
  { minutes: 0, label: "At due time" },
  { minutes: 5, label: "5 min before" },
  { minutes: 15, label: "15 min before" },
  { minutes: 30, label: "30 min before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
] as const;

export const DEFAULT_TASK_REMINDER_MINUTES = 5;

// A reminder stays "due" (pop-up shown, email sendable) for this long after it fires.
export const TASK_REMINDER_WINDOW_MS = 2 * 60 * 60 * 1000;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDueTime(value: string) {
  return TIME_PATTERN.test(value);
}

export function isTaskReminderPreset(minutes: number) {
  return TASK_REMINDER_PRESETS.some((preset) => preset.minutes === minutes);
}

export function taskReminderPresetLabel(minutes: number | null | undefined) {
  return TASK_REMINDER_PRESETS.find((preset) => preset.minutes === minutes)?.label ?? null;
}

/** The instant a preset reminder fires for a due instant. */
export function reminderInstant(dueAtMs: number, minutesBefore: number) {
  return new Date(dueAtMs - minutesBefore * 60_000).toISOString();
}

export type TaskReminderCandidate = {
  reminderAt: string;
  status: string;
  archivedAt?: string | null;
};

/** True while the reminder has fired and is still within its window on an open task. */
export function taskReminderDue(task: TaskReminderCandidate, now: number) {
  if (!task.reminderAt || task.status === "Done" || task.archivedAt) return false;
  const at = Date.parse(task.reminderAt);
  return Number.isFinite(at) && at <= now && now < at + TASK_REMINDER_WINDOW_MS;
}

function formatParts(timestamp: number, timeZone: string, withTime: boolean) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" as const } : {}),
  }).format(new Date(timestamp));
}

/** "02 Nov 2026" or "02 Nov 2026, 14:30" for a due day and optional time. */
export function formatTaskDue(dueDate: string, dueTime?: string | null) {
  if (!dueDate) return "";
  const [year, month, day] = dueDate.split("-").map(Number);
  if (!year || !month || !day) return dueDate;
  const label = formatParts(Date.UTC(year, month - 1, day, 12), "UTC", false);
  return dueTime ? `${label}, ${dueTime}` : label;
}

/** "14:25" (same day as due) or "1 Nov 2026, 14:30" for a reminder instant in the workspace zone. */
export function formatReminderTime(reminderAt: string, timeZone: string, dueDate?: string) {
  const at = Date.parse(reminderAt);
  if (!Number.isFinite(at)) return reminderAt;
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(at),
  );
  if (dueDate && dayKey === dueDate) {
    return new Intl.DateTimeFormat("en-ZA", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
      new Date(at),
    );
  }
  return formatParts(at, timeZone, true);
}

/** "5 min before · 14:25", or just the formatted time for a legacy reminder without a preset. */
export function formatTaskReminder(
  task: { reminderAt: string; reminderMinutesBefore?: number | null; dueDate?: string },
  timeZone: string,
) {
  if (!task.reminderAt) return "";
  const time = formatReminderTime(task.reminderAt, timeZone, task.dueDate);
  const preset = taskReminderPresetLabel(task.reminderMinutesBefore);
  return preset ? `${preset} · ${time}` : time;
}

/** Log sourceRef and Resend idempotency key: one email per task and reminder instant. */
export function taskReminderSourceRef(taskId: string, reminderAt: string) {
  return `task_reminder:${taskId}:${Date.parse(reminderAt)}`;
}

/** Which tasks still need their reminder email at `now`: fired, in the window, not yet emailed for this instant. */
export function taskReminderEmailDue(
  task: TaskReminderCandidate & { reminderEmailSentFor?: string | null },
  now: number,
) {
  return taskReminderDue(task, now) && task.reminderEmailSentFor !== task.reminderAt;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "Call · Mizo Melezwa Ntamnani" style headline for a task reminder. */
export function taskReminderHeadline(task: { type: string; title: string; contactName?: string | null }) {
  const who = (task.contactName ?? "").trim();
  const title = task.title.trim() || task.type;
  return who && !title.toLowerCase().includes(who.toLowerCase()) ? `${title} · ${who}` : title;
}

/** Subject and body of the owner's task reminder email. `due` is the formatted due date and time. */
export function taskReminderEmail(input: {
  recipientName: string;
  type: string;
  title: string;
  contactName?: string | null;
  relatedLabel?: string | null;
  due: string;
  taskUrl?: string | null;
}) {
  const firstName = input.recipientName.trim().split(/\s+/)[0] ?? "";
  const headline = taskReminderHeadline(input);
  const subject = `Reminder: ${headline}${input.due ? ` at ${input.due}` : ""}`.replace(/[\r\n]+/g, " ");
  const lines = [
    `${firstName ? `Hi ${firstName},` : "Hi,"}`,
    "",
    `This is your reminder for the ${input.type.toLowerCase()} task "${input.title.trim() || input.type}".`,
    "",
    ...(input.due ? [`Due: ${input.due}`] : []),
    ...(input.contactName ? [`Contact: ${input.contactName}`] : []),
    ...(input.relatedLabel ? [`Related record: ${input.relatedLabel}`] : []),
  ];
  const text = [...lines, ...(input.taskUrl ? ["", `Open the task: ${input.taskUrl}`] : [])].join("\n");
  const html = [
    ...lines.map((line) => (line ? `<p style="margin:0 0 8px">${escapeHtml(line)}</p>` : "")),
    ...(input.taskUrl
      ? [
          `<p style="margin:16px 0 0"><a href="${escapeHtml(input.taskUrl)}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Open the task</a></p>`,
        ]
      : []),
  ].join("\n");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">${html}</div>` };
}
