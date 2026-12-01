// Allowlisted fields for the Schools multi-field "Bulk update" (dependency-free; also used by tests and the browser).

export const SCHOOL_BULK_UPDATE_FIELDS = ["owner", "status", "region", "type", "terms", "city", "nextFollowUpAt"] as const;
export type SchoolBulkUpdateField = (typeof SCHOOL_BULK_UPDATE_FIELDS)[number];

export const SCHOOL_BULK_UPDATE_LABELS: Record<SchoolBulkUpdateField, string> = {
  owner: "Owner",
  status: "Status",
  region: "Region",
  type: "Type",
  terms: "Terms",
  city: "City",
  nextFollowUpAt: "Next follow-up date",
};

export const MAX_SCHOOL_BULK_TEXT_LENGTH = 100;

export function isSchoolBulkUpdateField(value: string): value is SchoolBulkUpdateField {
  return (SCHOOL_BULK_UPDATE_FIELDS as readonly string[]).includes(value);
}

// Canonical option lists, passed in by the caller so this file stays import-free.
export type SchoolBulkUpdateOptions = {
  statuses: readonly string[];
  types: readonly string[];
  terms: readonly string[];
};

export type NormalizedSchoolBulkUpdate = { field: SchoolBulkUpdateField; value: string };

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Validates and canonicalizes a bulk value. Owner values are user ids, validated against users by the caller.
// Terms, city, and next follow-up date accept "" to clear the value.
export function normalizeSchoolBulkUpdate(
  field: string,
  value: string,
  options: SchoolBulkUpdateOptions,
): ({ ok: true } & NormalizedSchoolBulkUpdate) | { ok: false; error: string } {
  if (!isSchoolBulkUpdateField(field)) return { ok: false, error: "This field cannot be bulk updated." };
  const trimmed = value.trim().replace(/\s+/g, " ");
  const pick = (list: readonly string[]) => list.find((item) => item.toLowerCase() === trimmed.toLowerCase());
  switch (field) {
    case "terms": {
      if (!trimmed) return { ok: true, field, value: "" };
      const term = pick(options.terms);
      return term ? { ok: true, field, value: term } : { ok: false, error: "Choose a valid school term." };
    }
    case "city":
      return trimmed.length > MAX_SCHOOL_BULK_TEXT_LENGTH
        ? { ok: false, error: `City must be ${MAX_SCHOOL_BULK_TEXT_LENGTH} characters or fewer.` }
        : { ok: true, field, value: trimmed };
    case "nextFollowUpAt":
      return trimmed && !isIsoDate(trimmed)
        ? { ok: false, error: "Next follow-up date must be a valid date (YYYY-MM-DD)." }
        : { ok: true, field, value: trimmed };
    default:
      break;
  }
  if (!trimmed) return { ok: false, error: `Choose a ${SCHOOL_BULK_UPDATE_LABELS[field].toLowerCase()} to apply.` };
  if (field === "status") {
    const status = pick(options.statuses);
    return status ? { ok: true, field, value: status } : { ok: false, error: "Choose a valid school status." };
  }
  if (field === "type") {
    const type = pick(options.types);
    return type ? { ok: true, field, value: type } : { ok: false, error: "Choose a valid school type." };
  }
  if (field === "region") {
    return trimmed.length > MAX_SCHOOL_BULK_TEXT_LENGTH
      ? { ok: false, error: `Regions must be ${MAX_SCHOOL_BULK_TEXT_LENGTH} characters or fewer.` }
      : { ok: true, field, value: trimmed };
  }
  return { ok: true, field, value: trimmed };
}
