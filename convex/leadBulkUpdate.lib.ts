// Allowlisted bulk update rules for Leads (import-free so node tests can load it directly; shared with
// tests and the browser). Loss reasons are validated against LOSS_REASONS in convex/leads.ts.

export const LEAD_BULK_STATUSES = ["New", "Working", "Qualified", "Disqualified", "Converted"] as const;
export const LEAD_BULK_TERMS = ["Third term", "Fourth term"] as const;
// Mirrors `organizationTypes` in organizationManagementValidators.ts (kept import-free; a test asserts they match).
export const LEAD_BULK_ORGANIZATION_TYPES = [
  "Primary",
  "High Organization",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;
// Forecast ladder steps (forecastShared.ts forecastProbabilities); a test asserts they match.
// 80% (Proforma invoice) and 100% (Closed won) are never set by hand; they come from approving a
// quote as an invoice and from marking that invoice paid.
export const LEAD_BULK_PROBABILITIES = ["0", "10", "20", "40", "50"] as const;
export const MAX_LEAD_BULK_TEXT_LENGTH = 100;
export const MAX_LEAD_BULK_LOSS_REASON_LENGTH = 200;
// Same limit as MAX_DROPDOWN_OPTION_LENGTH in dropdownOptions.lib.ts.
export const MAX_LEAD_BULK_TAG_LENGTH = 80;
// Same limit as MAX_ACTIVITY_NOTE_LENGTH in convex/leads.ts (single "Add note").
export const MAX_LEAD_BULK_NOTE_LENGTH = 10_000;

export const LEAD_BULK_UPDATE_FIELDS = [
  "note",
  "status",
  "owner",
  "source",
  "organization",
  "terms",
  "lossReason",
  "rating",
  "industry",
  "organizationType",
  "state",
  "tag",
  "productInterested",
  "probability",
] as const;

export type LeadBulkUpdateField = (typeof LEAD_BULK_UPDATE_FIELDS)[number];

export const LEAD_BULK_UPDATE_LABELS: Record<LeadBulkUpdateField, string> = {
  note: "Note",
  status: "Lead status",
  owner: "Lead owner",
  source: "Lead source",
  organization: "Organization",
  terms: "Terms",
  lossReason: "Reason for loss",
  rating: "Rating",
  industry: "Industry",
  organizationType: "Organization type",
  state: "Region",
  tag: "Tag",
  productInterested: "Product Interested",
  probability: "Probability",
};

export type LeadBulkUpdate =
  | { ok: true; field: LeadBulkUpdateField; value: string | null }
  | { ok: false; error: string };

// Validates the field against the allowlist and normalizes the value; null means "clear the field".
export function normalizeLeadBulkUpdate(field: string, rawValue: string): LeadBulkUpdate {
  const value = rawValue.trim();
  switch (field) {
    case "note":
      // Appended to each lead's Lead notes (never overwrites); line breaks are kept.
      if (!value) return { ok: false, error: "Write a note to add." };
      return value.length > MAX_LEAD_BULK_NOTE_LENGTH
        ? {
            ok: false,
            error: `Notes must be ${MAX_LEAD_BULK_NOTE_LENGTH.toLocaleString("en-US")} characters or fewer.`,
          }
        : { ok: true, field, value };
    case "status":
      return (LEAD_BULK_STATUSES as readonly string[]).includes(value)
        ? { ok: true, field, value }
        : { ok: false, error: "Choose a valid lead status." };
    case "owner":
      return value ? { ok: true, field, value } : { ok: false, error: "Choose a lead owner." };
    case "source":
      if (!value) return { ok: false, error: "Choose a lead source." };
      return value.length > 100
        ? { ok: false, error: "Lead source must be 100 characters or fewer." }
        : { ok: true, field, value };
    case "organization":
      return { ok: true, field, value: value || null };
    case "terms":
      if (!value) return { ok: true, field, value: null };
      return (LEAD_BULK_TERMS as readonly string[]).includes(value)
        ? { ok: true, field, value }
        : { ok: false, error: "Choose Three Term or Four Term." };
    case "lossReason":
      // Membership in LOSS_REASONS is checked by the mutation (normalizeLossReason).
      return value.length > MAX_LEAD_BULK_LOSS_REASON_LENGTH
        ? { ok: false, error: "Choose a loss reason from the list." }
        : { ok: true, field, value: value || null };
    case "rating":
    case "industry":
    case "state":
      return value.length > MAX_LEAD_BULK_TEXT_LENGTH
        ? { ok: false, error: `${LEAD_BULK_UPDATE_LABELS[field]} must be ${MAX_LEAD_BULK_TEXT_LENGTH} characters or fewer.` }
        : { ok: true, field, value: value || null };
    case "tag": {
      const tag = value.replace(/\s+/g, " ");
      return tag.length > MAX_LEAD_BULK_TAG_LENGTH
        ? { ok: false, error: `Tags must be ${MAX_LEAD_BULK_TAG_LENGTH} characters or fewer.` }
        : { ok: true, field, value: tag || null };
    }
    case "productInterested": {
      // Membership in the Product Interested option list is checked by the mutation.
      const product = value.replace(/\s+/g, " ");
      return product.length > MAX_LEAD_BULK_TAG_LENGTH
        ? { ok: false, error: "Choose a product from the list." }
        : { ok: true, field, value: product || null };
    }
    case "organizationType":
      if (!value) return { ok: true, field, value: null };
      return (LEAD_BULK_ORGANIZATION_TYPES as readonly string[]).includes(value)
        ? { ok: true, field, value }
        : { ok: false, error: "Choose a valid organization type." };
    case "probability":
      // Sets the lead's primary opportunity probability in either direction (e.g. back to 0%).
      return (LEAD_BULK_PROBABILITIES as readonly string[]).includes(value)
        ? { ok: true, field, value }
        : { ok: false, error: "Choose a probability: 0, 10, 20, 40, 50, 80, or 100%." };
    default:
      return { ok: false, error: "This field cannot be bulk updated." };
  }
}

export function isValidLeadContactEmail(value: string) {
  const email = value.trim();
  return !email || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254);
}
