export const TASK_TYPES = [
  "Call",
  "Email",
  "WhatsApp",
  "Meeting",
  "Admin",
  "Proposal",
  "Follow-up",
] as const;

export const TASK_STATUSES = ["To Do", "In Progress", "Waiting", "Done", "Overdue"] as const;

// Overdue is derived from the due date, so it is never offered as a bulk target status.
export const BULK_TASK_STATUSES = TASK_STATUSES.filter((status) => status !== "Overdue");

// Kanban column for a task: Overdue is derived from the due date, not stored.
export function taskBoardColumn(task: { status: string; isOverdue: boolean }) {
  return task.isOverdue ? "Overdue" : task.status;
}

// Dragging on the Tasks board: Overdue is never a drop target, and a task that is past
// its due date would land back in Overdue for any status except Done, so only Done
// accepts it. `today` is a YYYY-MM-DD date.
export function canDropTaskOnColumn(
  task: { status: string; isOverdue: boolean; dueDate: string | null },
  column: string,
  today: string,
) {
  if (!(BULK_TASK_STATUSES as readonly string[]).includes(column)) return false;
  if (column === taskBoardColumn(task)) return false;
  const pastDue = Boolean(task.dueDate) && (task.dueDate as string) < today;
  return column === "Done" || !pastDue;
}

export const TASK_PRIORITIES = ["Low", "Medium", "High", "Urgent"] as const;

export const TASK_LINKED_ENTITY_TYPES = [
  "organization",
  "account",
  "contact",
  "lead",
  "deal",
  "demo",
  "calendar_event",
  "internal",
] as const;

export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskLinkedEntityType = (typeof TASK_LINKED_ENTITY_TYPES)[number];

export type Task = {
  id: string;
  title: string;
  description: string | null;
  type: TaskType;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  reminderAt: string | null;
  ownerUserId: string | null;
  ownerName: string;
  contactName: string | null;
  linkedEntityType: TaskLinkedEntityType;
  linkedEntityId: string | null;
  linkedEntityLabel: string;
  isRecurring: boolean;
  recurrenceRule: string | null;
  completedAt: string | null;
};

export type UpsertTaskCommand = {
  title: string;
  description?: string;
  type?: string;
  status?: string;
  priority?: string;
  dueDate?: string;
  reminderAt?: string;
  ownerName?: string;
  contactName?: string;
  linkedEntityType?: string;
  linkedEntityId?: string;
  linkedEntityLabel?: string;
  isRecurring?: boolean;
  recurrenceRule?: string;
};

export function isTaskStatus(value: string): value is TaskStatus {
  return TASK_STATUSES.includes(value as TaskStatus);
}

export function isTaskPriority(value: string): value is TaskPriority {
  return TASK_PRIORITIES.includes(value as TaskPriority);
}
