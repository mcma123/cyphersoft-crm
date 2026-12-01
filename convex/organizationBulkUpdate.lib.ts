// Allowlisted fields for the Organizations multi-field "Bulk update" (dependency-free; also used by tests and the browser).

export const ORGANIZATION_BULK_UPDATE_FIELDS = ["owner", "status", "region", "type", "terms", "city", "nextFollowUpAt"] as const;
export type OrganizationBulkUpdateField = (typeof ORGANIZATION_BULK_UPDATE_FIELDS)[number];

export const ORGANIZATION_BULK_UPDATE_LABELS: Record<OrganizationBulkUpdateField, string> = {
  owner: "Owner",
  status: "Status",
  region: "Region",
  type: "Type",
  terms: "Terms",
  city: "City",
  nextFollowUpAt: "Next follow-up date",
};

export const MAX_ORGANIZATION_BULK_TEXT_LENGTH = 100;

export function isOrganizationBulkUpdateField(value: string): value is OrganizationBulkUpdateField {
  return (ORGANIZATION_BULK_UPDATE_FIELDS as readonly string[]).includes(value);
}

// Canonical option lists, passed in by the caller so this file stays import-free.
export type OrganizationBulkUpdateOptions = {
  statuses: readonly string[];
  types: readonly string[];
  terms: readonly string[];
};

export type NormalizedOrganizationBulkUpdate = { field: OrganizationBulkUpdateField; value: string };

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Validates and canonicalizes a bulk value. Owner values are user ids, validated against users by the caller.
// Terms, city, and next follow-up date accept "" to clear the value.
export function normalizeOrganizationBulkUpdate(
  field: string,
  value: string,
  options: OrganizationBulkUpdateOptions,
): ({ ok: true } & NormalizedOrganizationBulkUpdate) | { ok: false; error: string } {
  if (!isOrganizationBulkUpdateField(field)) return { ok: false, error: "This field cannot be bulk updated." };
  const trimmed = value.trim().replace(/\s+/g, " ");
  const pick = (list: readonly string[]) => list.find((item) => item.toLowerCase() === trimmed.toLowerCase());
  switch (field) {
    case "terms": {
      if (!trimmed) return { ok: true, field, value: "" };
      const term = pick(options.terms);
      return term ? { ok: true, field, value: term } : { ok: false, error: "Choose a valid organization term." };
    }
    case "city":
      return trimmed.length > MAX_ORGANIZATION_BULK_TEXT_LENGTH
        ? { ok: false, error: `City must be ${MAX_ORGANIZATION_BULK_TEXT_LENGTH} characters or fewer.` }
        : { ok: true, field, value: trimmed };
    case "nextFollowUpAt":
      return trimmed && !isIsoDate(trimmed)
        ? { ok: false, error: "Next follow-up date must be a valid date (YYYY-MM-DD)." }
        : { ok: true, field, value: trimmed };
    default:
      break;
  }
  if (!trimmed) return { ok: false, error: `Choose a ${ORGANIZATION_BULK_UPDATE_LABELS[field].toLowerCase()} to apply.` };
  if (field === "status") {
    const status = pick(options.statuses);
    return status ? { ok: true, field, value: status } : { ok: false, error: "Choose a valid organization status." };
  }
  if (field === "type") {
    const type = pick(options.types);
    return type ? { ok: true, field, value: type } : { ok: false, error: "Choose a valid organization type." };
  }
  if (field === "region") {
    return trimmed.length > MAX_ORGANIZATION_BULK_TEXT_LENGTH
      ? { ok: false, error: `Regions must be ${MAX_ORGANIZATION_BULK_TEXT_LENGTH} characters or fewer.` }
      : { ok: true, field, value: trimmed };
  }
  return { ok: true, field, value: trimmed };
}
