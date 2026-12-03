// Partial edits for AI assistant tools. Import-free so Node tests can load it.
//
// The CRM's edit mutations save a whole record (an omitted optional field is cleared), while the
// assistant changes only what the user asked for. These helpers rebuild the full input from the stored
// record and lay the requested changes on top.

/** Only the fields the user actually asked to change (undefined means "leave as is"). */
export function requestedChanges<T extends Record<string, unknown>>(changes: T): Partial<T> {
  return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** The stored values for `keys` (skipping missing ones), with the requested changes on top. */
export function mergeForEdit<K extends string>(
  stored: Partial<Record<K, unknown>>,
  keys: readonly K[],
  changes: Partial<Record<K, unknown>>,
): Partial<Record<K, unknown>> {
  const merged: Partial<Record<K, unknown>> = {};
  for (const key of keys) {
    if (stored[key] !== undefined && stored[key] !== null) merged[key] = stored[key];
  }
  for (const [key, value] of Object.entries(changes) as Array<[K, unknown]>) {
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

export const TASK_SCHEDULE_FIELDS = ["dueDate", "dueTime"] as const;
export const TASK_DETAIL_FIELDS = ["title", "description", "type", "priority", "status", "ownerName"] as const;

/** Which of the two task save paths an edit needs (details form and/or schedule). */
export function taskEditPlan(changes: Record<string, unknown>) {
  const has = (key: string) => changes[key] !== undefined;
  return {
    details: TASK_DETAIL_FIELDS.some(has),
    schedule: TASK_SCHEDULE_FIELDS.some(has),
  };
}
