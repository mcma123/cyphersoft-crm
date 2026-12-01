export const MAX_TASK_BULK_SIZE = 100;
const FOLLOW_UP_PREFIX = "Follow up: ";

type OverdueCandidate = {
  status: string;
  dueDate?: string | null;
};

// Overdue is derived from the due date; the stored "Overdue" status is legacy/import data.
export function isTaskOverdue(task: OverdueCandidate, today: string) {
  if (task.status === "Done") {
    return false;
  }
  if (task.status === "Overdue") {
    return true;
  }
  return Boolean(task.dueDate) && (task.dueDate as string) < today;
}

export function buildFollowUpTaskTitle(sourceTitle: string) {
  const title = sourceTitle.trim();
  const base = title.toLowerCase().startsWith(FOLLOW_UP_PREFIX.toLowerCase())
    ? title.slice(FOLLOW_UP_PREFIX.length).trim()
    : title;
  return `${FOLLOW_UP_PREFIX}${base || "task"}`;
}

export function validateFollowUpDueDate(value: string) {
  const dueDate = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(`${dueDate}T00:00:00Z`))) {
    return { dueDate, error: "Choose a valid follow-up due date." } as const;
  }
  return { dueDate, error: null } as const;
}

export function isValidTaskDueDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  // Round-trip rejects impossible calendar dates such as 2026-02-31.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function uniqueTaskBatch<T extends string>(ids: readonly T[], emptyMessage: string) {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) {
    return { ids: unique, error: emptyMessage } as const;
  }
  if (unique.length > MAX_TASK_BULK_SIZE) {
    return {
      ids: unique,
      error: `Task batches are limited to ${MAX_TASK_BULK_SIZE} records.`,
    } as const;
  }
  return { ids: unique, error: null } as const;
}

type FollowUpTaskCandidate = {
  type: string;
  status: string;
  archivedAt?: string | null;
};

/** An open follow-up: a Follow-up task that is not Done and not archived. */
export function isOpenFollowUpTask(task: FollowUpTaskCandidate) {
  return task.type === "Follow-up" && task.status !== "Done" && !task.archivedAt;
}

type LeadForTask = { name?: string | null; company?: string | null; contactName?: string | null };

/**
 * Title, label, and contact for a Lead's follow-up task; the same rules as the lead drawer's
 * "Create Task" (src/features/tasks/application/lead-task-defaults.ts).
 */
export function leadFollowUpTaskFields(lead: LeadForTask, customTitle?: string) {
  const name = (lead.name ?? "").trim();
  const company = (lead.company ?? "").trim();
  const personOrCompany = name || company || "lead";
  const label = [name, company].filter(Boolean).join(" - ");
  return {
    title: (customTitle?.trim() || `Follow up with ${personOrCompany}`).slice(0, 200),
    linkedEntityLabel: label || personOrCompany,
    contactName: (lead.contactName ?? "").trim() || name,
  };
}
