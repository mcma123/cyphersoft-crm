import type { SortAccessors, SortOption } from "./listSort.lib";

// Leads list sort options and accessors over the stored `crm_leads` document shape.
// Shared by `leads.listLeadsPage` / `leads.listLeadIds`, lead views, and the browser.
// Only type imports here, so Node's strip-types test runner can load this file directly;
// the first two options mirror RECENTLY_UPDATED_OPTION and RECENTLY_ADDED_OPTION.
export const LEAD_SORT_OPTIONS: readonly SortOption[] = [
  { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" },
  { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" },
  { key: "name", label: "Name", kind: "text", defaultDir: "asc" },
  { key: "company", label: "Company", kind: "text", defaultDir: "asc" },
  { key: "lastActivityAt", label: "Last activity", kind: "date", defaultDir: "desc" },
  { key: "value", label: "Value", kind: "number", defaultDir: "desc" },
];

export type SortableLeadDocument = {
  _id: string;
  name: string;
  company: string;
  value: number;
  annualRevenue?: number;
  lastActivityAt?: string;
  lastContactDate?: string;
  createdAt?: string;
  updatedAt: string;
};

export const leadSortAccessors: SortAccessors<SortableLeadDocument> = {
  updatedAt: (lead) => lead.updatedAt,
  createdAt: (lead) => lead.createdAt,
  name: (lead) => lead.name?.trim(),
  company: (lead) => lead.company?.trim(),
  // The later of the activity timestamp and the day-only Last Contact Date (legacy free text ignored),
  // matching the Last activity period filter.
  lastActivityAt: (lead) => {
    const contactDay = lead.lastContactDate && /^\d{4}-\d{2}-\d{2}$/.test(lead.lastContactDate) ? lead.lastContactDate : undefined;
    if (!lead.lastActivityAt) return contactDay;
    return contactDay && contactDay > lead.lastActivityAt ? contactDay : lead.lastActivityAt;
  },
  // Matches the Leads value column: annual revenue overrides the legacy value.
  value: (lead) => lead.annualRevenue ?? lead.value,
};

export function isLeadSortKey(key: string) {
  return LEAD_SORT_OPTIONS.some((option) => option.key === key);
}

/**
 * The sort key a lead list or saved view really uses: missing or unknown falls back to Recently updated.
 * Saved views store the default sort as absent, so view counts must resolve it the same way as the list.
 */
export function effectiveLeadSortKey(sort: unknown): string {
  const key = sort && typeof sort === "object" ? (sort as { key?: unknown }).key : undefined;
  return typeof key === "string" && isLeadSortKey(key) ? key : "updatedAt";
}
