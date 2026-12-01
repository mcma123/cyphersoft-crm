// Allowlisted bulk update rules for Deals (dependency-free; shared with the browser and tests).
// Loss reasons are checked against LOSS_REASONS in deals.ts (this file must stay import-free).

export const DEAL_BULK_UPDATE_FIELDS = [
  "owner",
  "status",
  "closeDate",
  "leadSource",
  "lossReason",
  "tag",
] as const;
export type DealBulkUpdateField = (typeof DEAL_BULK_UPDATE_FIELDS)[number];

// Closed Won is left out: it comes only from a Sales Manager marking the invoice paid.
export const DEAL_BULK_STATUSES = ["On Track", "At Risk", "Blocked", "Closed Lost"] as const;
export type DealBulkStatus = (typeof DEAL_BULK_STATUSES)[number];

export const MAX_DEAL_LEAD_SOURCE_LENGTH = 100;
export const MAX_DEAL_LOSS_REASON_LENGTH = 200;
// Same limit as MAX_DROPDOWN_OPTION_LENGTH in dropdownOptions.lib.ts.
export const MAX_DEAL_TAG_LENGTH = 80;

// Fields a Lead-linked Deal reads from its Lead (sharedDealProjection); bulk updates write the Lead.
export const DEAL_LEAD_PROJECTED_FIELDS = ["owner", "leadSource"] as const;

// Audit event written for each changed Deal (must exist in the admin audit registry).
export const DEAL_BULK_UPDATE_AUDIT_EVENT: string = "deal.updated";

export type NormalizedDealBulkUpdate =
  | { field: "owner"; value: string }
  | { field: "status"; value: DealBulkStatus }
  | { field: "closeDate" | "leadSource" | "lossReason" | "tag"; value: string };

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeDealBulkUpdate(field: string, value: string) {
  const fail = (error: string) => ({ ok: false as const, error });
  const ok = (update: NormalizedDealBulkUpdate) => ({ ok: true as const, update });
  if (!(DEAL_BULK_UPDATE_FIELDS as readonly string[]).includes(field)) {
    return fail("This field cannot be bulk-updated on deals.");
  }
  const text = value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  switch (field as DealBulkUpdateField) {
    case "owner":
      if (!text) return fail("Choose an owner from the list of CRM users.");
      return ok({ field: "owner", value: text });
    case "status":
      if (!(DEAL_BULK_STATUSES as readonly string[]).includes(text)) return fail("Choose a valid deal status.");
      return ok({ field: "status", value: text as DealBulkStatus });
    case "closeDate":
      if (text && !isIsoDate(text)) return fail(`${DEAL_BULK_UPDATE_LABELS.closeDate} must be a valid date.`);
      return ok({ field: "closeDate", value: text });
    case "leadSource":
      if (!text) return fail("Choose a lead source.");
      if (text.length > MAX_DEAL_LEAD_SOURCE_LENGTH) {
        return fail(`Lead source must be ${MAX_DEAL_LEAD_SOURCE_LENGTH} characters or fewer.`);
      }
      return ok({ field: "leadSource", value: text });
    case "tag":
      // Deal-only (never projected from the Lead); blank clears the tag.
      if (text.length > MAX_DEAL_TAG_LENGTH) return fail(`Tags must be ${MAX_DEAL_TAG_LENGTH} characters or fewer.`);
      return ok({ field: "tag", value: text });
    default:
      if (text.length > MAX_DEAL_LOSS_REASON_LENGTH) return fail("Choose a loss reason from the list.");
      return ok({ field: "lossReason", value: text });
  }
}

export const DEAL_BULK_UPDATE_LABELS: Record<DealBulkUpdateField, string> = {
  owner: "Owner",
  status: "Status",
  closeDate: "Close date",
  leadSource: "Lead source",
  lossReason: "Loss reason",
  tag: "Tag",
};
