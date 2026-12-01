export const MAX_TASK_NOTE_LENGTH = 10_000;

export function validateTaskNote(value: string) {
  const body = value.trim();
  if (!body) {
    return { body, error: "Note is required." } as const;
  }
  if (body.length > MAX_TASK_NOTE_LENGTH) {
    return {
      body,
      error: "Task notes cannot exceed 10,000 characters.",
    } as const;
  }
  return { body, error: null } as const;
}

export function completionTimestampForStatus(
  status: string,
  existingCompletedAt: string,
  updatedAt: string,
) {
  return status === "Done" ? existingCompletedAt || updatedAt : "";
}
