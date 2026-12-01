export type MergeRecord = { id: string; [key: string]: unknown };

export type MergeFieldChoice = { field: string; sourceId: string };

export function normalizeMergeIdentity(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function normalizeMergePhone(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

export function normalizeMergeWebsite(value: unknown) {
  const raw = normalizeMergeIdentity(value);
  if (!raw) return "";
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return raw
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
  }
}

export function sharedMergeSignals(
  records: MergeRecord[],
  candidates: Array<{ field: string; label: string; normalize?: (value: unknown) => string }>,
) {
  const signals: Array<{ field: string; label: string; value: string }> = [];
  for (const candidate of candidates) {
    const normalize = candidate.normalize ?? normalizeMergeIdentity;
    const values = records.map((record) => normalize(record[candidate.field])).filter(Boolean);
    if (values.length === records.length && new Set(values).size === 1) {
      signals.push({ field: candidate.field, label: candidate.label, value: values[0] });
    }
  }
  return signals;
}

export function buildMergePatch<T extends MergeRecord>(
  records: T[],
  masterId: string,
  choices: MergeFieldChoice[],
  allowedFields: readonly string[],
) {
  if (records.length < 2 || records.length > 3) {
    throw new Error("Select two or three records to merge.");
  }
  const recordById = new Map(records.map((record) => [record.id, record]));
  if (!recordById.has(masterId)) throw new Error("The master record must be selected.");
  const allowed = new Set(allowedFields);
  const patch: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const choice of choices) {
    if (!allowed.has(choice.field) || seen.has(choice.field)) {
      throw new Error("The merge contains an invalid field selection.");
    }
    const source = recordById.get(choice.sourceId);
    if (!source) throw new Error("Every selected value must come from a selected record.");
    patch[choice.field] = source[choice.field];
    seen.add(choice.field);
  }
  const master = recordById.get(masterId)!;
  for (const field of allowedFields) {
    if (!seen.has(field)) patch[field] = master[field];
  }
  return patch;
}

export function mergeUniqueNotes(notes: Array<readonly unknown[]>) {
  const seen = new Set<string>();
  return notes
    .flat()
    .filter((note) => {
      const key = JSON.stringify(note);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => noteTimestamp(left).localeCompare(noteTimestamp(right)));
}

function noteTimestamp(note: unknown) {
  if (!note || typeof note !== "object") return "";
  const value = note as Record<string, unknown>;
  return String(value.createdAt ?? value.date ?? "");
}
