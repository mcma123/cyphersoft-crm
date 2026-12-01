// Allowlist for the Tasks multi-field "Bulk update" action (dependency-free; also used by tests/browser).

export const TASK_BULK_UPDATE_FIELDS = ["owner", "type", "dueDate", "status", "priority"] as const;
export type TaskBulkUpdateField = (typeof TASK_BULK_UPDATE_FIELDS)[number];

export const CANONICAL_TASK_TYPES = [
  "Call",
  "Email",
  "WhatsApp",
  "Meeting",
  "Admin",
  "Proposal",
  "Follow-up",
] as const;

// Overdue is derived from the due date, so it is never a bulk target status.
export const TASK_BULK_STATUSES = ["To Do", "In Progress", "Waiting", "Done"] as const;
export const TASK_BULK_PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;

export const TASK_BULK_UPDATE_LABELS: Record<TaskBulkUpdateField, string> = {
  owner: "Owner",
  type: "Type",
  dueDate: "Due date",
  status: "Status",
  priority: "Priority",
};

export type NormalizedTaskBulkUpdate = {
  field: TaskBulkUpdateField;
  value: string;
};

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateTaskBulkUpdate(field: string, rawValue: string) {
  const value = rawValue.trim();
  if (!(TASK_BULK_UPDATE_FIELDS as readonly string[]).includes(field)) {
    return { ok: false as const, error: "This task field cannot be bulk updated." };
  }
  if (field === "owner") {
    return value
      ? { ok: true as const, field: "owner" as const, value }
      : { ok: false as const, error: "Choose an owner from the list of CRM users." };
  }
  if (field === "type") {
    return (CANONICAL_TASK_TYPES as readonly string[]).includes(value)
      ? { ok: true as const, field: "type" as const, value }
      : { ok: false as const, error: "Choose a valid task type." };
  }
  if (field === "status") {
    return (TASK_BULK_STATUSES as readonly string[]).includes(value)
      ? { ok: true as const, field: "status" as const, value }
      : { ok: false as const, error: "Choose a valid task status." };
  }
  if (field === "priority") {
    return (TASK_BULK_PRIORITIES as readonly string[]).includes(value)
      ? { ok: true as const, field: "priority" as const, value }
      : { ok: false as const, error: "Choose a valid task priority." };
  }
  return isCalendarDate(value)
    ? { ok: true as const, field: "dueDate" as const, value }
    : { ok: false as const, error: "Choose a valid due date." };
}
