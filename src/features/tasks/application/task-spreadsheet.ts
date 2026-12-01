export const taskImportColumns = [
  "Subject",
  "Due Date",
  "Contact Name",
  "Related To",
  "Status",
  "Priority",
  "Reminder",
  "Repeat",
  "Closed Time",
  "Created Time",
  "Modified Time",
] as const;

export type TaskImportPayload = {
  title: string;
  description?: string;
  type?: string;
  status?: string;
  priority?: string;
  dueDate?: string;
  reminderAt?: string;
  contactName?: string;
  linkedEntityLabel?: string;
  isRecurring: boolean;
  recurrenceRule?: string;
  completedAt?: string;
  sourceCreatedAt?: string;
  sourceUpdatedAt?: string;
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function rowValue(row: Record<string, unknown>, ...headings: string[]) {
  const targets = new Set(headings.map(normalizeHeader));
  return Object.entries(row).find(([key]) => targets.has(normalizeHeader(key)))?.[1];
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function dateValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString().slice(0, 10);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return stringValue(value).slice(0, 10);
}

function dateTimeValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString();
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  const text = stringValue(value);
  if (!text) return "";
  const zohoDateTime = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  return zohoDateTime ? `${zohoDateTime[1]}T${zohoDateTime[2]}+02:00` : text;
}

export function normalizeImportedTaskStatus(value: unknown) {
  switch (stringValue(value).toLowerCase()) {
    case "completed":
    case "done":
      return "Done";
    case "waiting on someone else":
    case "waiting":
      return "Waiting";
    case "in progress":
      return "In Progress";
    case "overdue":
      return "Overdue";
    default:
      return "To Do";
  }
}

export function normalizeImportedTaskPriority(value: unknown) {
  switch (stringValue(value).toLowerCase()) {
    case "highest":
    case "urgent":
      return "Urgent";
    case "high":
      return "High";
    case "low":
      return "Low";
    default:
      return "Medium";
  }
}

export function inferImportedTaskType(subject: unknown) {
  const value = stringValue(subject).toLowerCase();
  if (/\b(whatsapp|wa)\b/.test(value)) return "WhatsApp";
  if (/\b(email|mail)\b/.test(value)) return "Email";
  if (/\b(call|phone)\b/.test(value)) return "Call";
  if (/\b(meeting|demo)\b/.test(value)) return "Meeting";
  if (/\b(proposal|quote)\b/.test(value)) return "Proposal";
  if (/\badmin\b/.test(value)) return "Admin";
  return "Follow-up";
}

export function mapTaskImportRow(row: Record<string, unknown>): TaskImportPayload {
  const title = stringValue(rowValue(row, "Subject", "Title", "Task"));
  const recurrenceRule = stringValue(rowValue(row, "Repeat", "Recurrence Rule"));

  return {
    title,
    description: stringValue(rowValue(row, "Description", "Notes")) || undefined,
    type: inferImportedTaskType(title),
    status: normalizeImportedTaskStatus(rowValue(row, "Status")),
    priority: normalizeImportedTaskPriority(rowValue(row, "Priority")),
    dueDate: dateValue(rowValue(row, "Due Date", "Due")) || undefined,
    reminderAt: dateTimeValue(rowValue(row, "Reminder", "Reminder At")) || undefined,
    contactName: stringValue(rowValue(row, "Contact Name", "Contact")) || undefined,
    linkedEntityLabel:
      stringValue(rowValue(row, "Related To", "Linked Record", "Linked Entity")) || undefined,
    isRecurring: Boolean(recurrenceRule),
    recurrenceRule: recurrenceRule || undefined,
    completedAt: dateTimeValue(rowValue(row, "Closed Time", "Completed At")) || undefined,
    sourceCreatedAt: dateTimeValue(rowValue(row, "Created Time", "Created At")) || undefined,
    sourceUpdatedAt: dateTimeValue(rowValue(row, "Modified Time", "Updated At")) || undefined,
  };
}
