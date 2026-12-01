export type BulkTaskStateChange = { status?: string; priority?: string; dueDate?: string };

export async function updateTaskStatesInBatches(
  taskIds: readonly string[],
  change: BulkTaskStateChange,
  updateBatch: (
    batchTaskIds: string[],
    change: BulkTaskStateChange,
  ) => Promise<{ changed: number; unchanged: number; completedTaskIds: string[] }>,
) {
  const uniqueTaskIds = Array.from(new Set(taskIds));
  let changed = 0;
  let unchanged = 0;
  const completedTaskIds: string[] = [];

  for (let index = 0; index < uniqueTaskIds.length; index += 100) {
    const result = await updateBatch(uniqueTaskIds.slice(index, index + 100), change);
    changed += result.changed;
    unchanged += result.unchanged;
    completedTaskIds.push(...result.completedTaskIds);
  }

  return { changed, unchanged, completedTaskIds };
}
