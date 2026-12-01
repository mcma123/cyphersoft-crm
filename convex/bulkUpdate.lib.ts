// Shared rules for bulk "Update field" actions (dependency-free; also used by the browser and tests).

export const MAX_BULK_UPDATE_BATCH = 100;

export function uniqueBulkUpdateBatch<T extends string>(ids: readonly T[]) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) return { ids: unique, error: "Select at least one record to update." } as const;
  if (unique.length > MAX_BULK_UPDATE_BATCH) {
    return { ids: unique, error: `Bulk updates are limited to ${MAX_BULK_UPDATE_BATCH} records per batch.` } as const;
  }
  return { ids: unique, error: null } as const;
}

export type BulkUpdateResult = { changed: number; unchanged: number; skipped: number };

export function addBulkUpdateResults(total: BulkUpdateResult, next: BulkUpdateResult): BulkUpdateResult {
  return {
    changed: total.changed + next.changed,
    unchanged: total.unchanged + next.unchanged,
    skipped: total.skipped + next.skipped,
  };
}

export function bulkUpdateSummary(result: BulkUpdateResult) {
  const parts = [`${result.changed} updated`];
  if (result.unchanged) parts.push(`${result.unchanged} already had those values`);
  if (result.skipped) parts.push(`${result.skipped} skipped (archived or not found)`);
  return `${parts.join(", ")}.`;
}

// Client helper: run a bulk update in batches of 100 and add up the results.
export async function runBulkUpdateInBatches(
  ids: readonly string[],
  apply: (batch: string[]) => Promise<BulkUpdateResult>,
) {
  const unique = Array.from(new Set(ids));
  let total: BulkUpdateResult = { changed: 0, unchanged: 0, skipped: 0 };
  for (let index = 0; index < unique.length; index += MAX_BULK_UPDATE_BATCH) {
    total = addBulkUpdateResults(total, await apply(unique.slice(index, index + MAX_BULK_UPDATE_BATCH)));
  }
  return total;
}

// Multi-field bulk update: several column/value pairs applied together to the same records
// (like row filters). Each mutation applies them in one transaction, so any invalid value
// rolls the whole batch back.
export type BulkFieldUpdate = { field: string; value: string };
export const MAX_BULK_FIELD_UPDATES = 10;

export function uniqueBulkFieldUpdates(updates: readonly BulkFieldUpdate[]) {
  if (!updates.length) return { updates: [], error: "Add at least one field to update." } as const;
  if (updates.length > MAX_BULK_FIELD_UPDATES) {
    return { updates: [], error: `Update at most ${MAX_BULK_FIELD_UPDATES} fields at once.` } as const;
  }
  const fields = new Set(updates.map((update) => update.field));
  if (fields.size !== updates.length) {
    return { updates: [], error: "Each field can only be updated once per bulk update." } as const;
  }
  return { updates: [...updates], error: null } as const;
}

export type BulkRecordOutcome = "changed" | "unchanged" | "skipped";

/** Per-record outcomes of one field update, keyed by record id. */
export class BulkOutcomes {
  readonly byId = new Map<string, BulkRecordOutcome>();
  mark(id: string, outcome: BulkRecordOutcome) {
    this.byId.set(String(id), outcome);
  }
}

/** A record counts once: changed if any field changed, else skipped if skipped, else unchanged. */
export function combineBulkOutcomes(ids: readonly string[], outcomes: readonly BulkOutcomes[]): BulkUpdateResult {
  const result: BulkUpdateResult = { changed: 0, unchanged: 0, skipped: 0 };
  for (const id of ids) {
    const values = outcomes.map((outcome) => outcome.byId.get(String(id)));
    if (values.includes("changed")) result.changed += 1;
    else if (values.includes("skipped")) result.skipped += 1;
    else result.unchanged += 1;
  }
  return result;
}
