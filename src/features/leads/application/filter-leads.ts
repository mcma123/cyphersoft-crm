export const leadFilterColumns = [
  { key: "leadOwner", label: "Lead Owner" },
  { key: "firstName", label: "First Name" },
  { key: "lastName", label: "Last Name" },
  { key: "contactName", label: "Contact's Name" },
  { key: "company", label: "Organization" },
  { key: "title", label: "Title" },
  { key: "phone", label: "Phone" },
  { key: "mobile", label: "Mobile" },
  { key: "email", label: "Email" },
  { key: "leadSource", label: "Lead Source" },
  // Date and time the lead came in: the Meta / Google Ads form submission time, else when it was
  // added to the CRM. Display-only (see LEAD_DISPLAY_ONLY_COLUMNS).
  { key: "receivedAt", label: "Lead Received" },
  { key: "leadStatus", label: "Lead Status" },
  // The lead's own Region, else its linked organization's region.
  { key: "region", label: "Region" },
  // The lead's primary opportunity probability (10% contacted, 20% demo given, 40% quote created, ...).
  { key: "probability", label: "Probability" },
  // Due date of the lead's earliest open Follow-up task ("No follow-up" when it has none).
  { key: "nextFollowUp", label: "Next follow-up" },
  { key: "annualRevenue", label: "Annual Revenue (R)" },
  { key: "rating", label: "Rating" },
  { key: "description", label: "Description" },
  { key: "firstContactDate", label: "First Contact Date" },
  { key: "lastContactDate", label: "Last Contact Date" },
  { key: "numberOfTimesContacted", label: "No. of Times Contacted" },
  { key: "organizationType", label: "Organization Type" },
  { key: "dataSource", label: "Data Source" },
  { key: "leadConversionTime", label: "Lead Conversion Time" },
  { key: "overallSalesDuration", label: "Overall Sales Duration" },
  { key: "lossReason", label: "Reason for Loss" },
  { key: "tag", label: "Tag" },
  // Filled in from the lead's description (convex/leadProductInterest.lib.ts); editable.
  { key: "productInterested", label: "Product Interested" },
  // Bulk-emailed 10% leads that have not booked (convex/leadEmailFollowUp.lib.ts); computed.
  { key: "emailFollowUp", label: "Email follow-up" },
  // Bulk-emailed 10% leads with no demo, booking, WhatsApp reply or recent WhatsApp
  // (convex/leadWhatsAppFollowUp.lib.ts); computed.
  { key: "whatsAppFollowUp", label: "WhatsApp follow-up" },
] as const;

export type LeadFilterColumn = (typeof leadFilterColumns)[number]["key"];
export type LeadFilterField = LeadFilterColumn | "notes";

/** Columns shown in the table but not offered as filters (exact-value matching on a timestamp is useless). */
export const LEAD_DISPLAY_ONLY_COLUMNS: ReadonlySet<LeadFilterColumn> = new Set<LeadFilterColumn>(["receivedAt"]);

/** The columns offered in filter pickers (Leads filters, Emails > Send lead filters). */
export const leadFilterableColumns = leadFilterColumns.filter((column) => !LEAD_DISPLAY_ONLY_COLUMNS.has(column.key));
export const leadListFilterableColumns = [...leadFilterableColumns, { key: "notes", label: "Lead notes" }] as const;

/** "26 Oct 2026, 10:12" in South African time; "-" when blank or unreadable. */
export function formatLeadReceived(value: string | null | undefined, timeZone = "Africa/Johannesburg") {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export type LeadFilter = {
  column: LeadFilterField;
  value: string;
  operator?: "isBlank";
};

function normalizeFilterValue(value: unknown) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim().toLocaleLowerCase();
}

export function filterLeads<T extends Partial<Record<LeadFilterField, unknown>>>(
  leads: readonly T[],
  filters: readonly LeadFilter[],
) {
  if (filters.length === 0) {
    return [...leads];
  }

  return leads.filter((lead) =>
    filters.every((filter) =>
      filter.operator === "isBlank"
        ? (filter.column === "notes" && Array.isArray(lead.notes)
            ? lead.notes.length === 0
            : normalizeFilterValue(lead[filter.column]) === "")
        : normalizeFilterValue(lead[filter.column]) === normalizeFilterValue(filter.value),
    ),
  );
}
