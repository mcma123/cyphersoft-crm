// Registry and pure rules for user-managed dropdown fields (Settings > Dropdown fields). Import-free
// so the browser and node tests can use it. Options live in `crm_dropdown_options` (see
// dropdownOptions.ts); until a field has stored rows, its `defaults` are the list.

export const DROPDOWN_FIELDS = [
  "tag",
  "leadSource",
  "lossReason",
  "accountIndustry",
  "accountEmployeeBand",
  "productCategory",
  "productInterested",
] as const;

export type DropdownField = (typeof DROPDOWN_FIELDS)[number];

export const MAX_DROPDOWN_OPTION_LENGTH = 80;
export const MAX_DROPDOWN_OPTIONS_PER_FIELD = 200;

export type DropdownFieldDef = {
  key: DropdownField;
  label: string;
  modules: string;
  description: string;
  defaults: readonly string[];
  /** Options the system writes itself; they cannot be renamed or deleted. */
  locked: readonly string[];
};

export const DROPDOWN_FIELD_DEFS: Record<DropdownField, DropdownFieldDef> = {
  tag: {
    key: "tag",
    label: "Tag",
    modules: "Leads, Deals, Tasks",
    description: "Campaign or grouping tag. Salespeople can also add tags from the Tag dropdown.",
    defaults: [],
    locked: [],
  },
  leadSource: {
    key: "leadSource",
    label: "Lead Source",
    modules: "Leads, Deals",
    description: "Where the lead came from.",
    defaults: [
      "Meta",
      "Google ads",
      "Website Lead",
      "Cold call",
      "Email outreach",
      "Expo/Event",
      "Internal Referral",
      "External Referral",
      "Drop-off",
      "Existing Contact",
    ],
    // Written by the Meta/Google lead forms and by Contacts → Convert to lead.
    locked: ["Google ads", "Meta", "Existing Contact"],
  },
  lossReason: {
    key: "lossReason",
    label: "Reason for Loss",
    modules: "Leads, Deals",
    description: "Why a lead or deal was lost.",
    defaults: [
      "Do not offer C&R as a subject",
      "Lost to competitor",
      "Budget constraints",
      "Moved to next year budget",
      "Declined by Head Office",
      "AI training is done internally/Microsoft/Department/other",
      "Have purchased with us",
      "Not interested - do not contact requested",
      "Company looking to partner with SYS",
      "Potential Foundation recipient",
      "Incorrect contact details/call blocked",
    ],
    locked: [],
  },
  accountIndustry: {
    key: "accountIndustry",
    label: "Industry",
    modules: "Accounts",
    description: "The account's industry.",
    defaults: ["Banking", "Insurance", "Retail", "Telecom", "E-commerce", "Education", "Healthcare", "Other"],
    locked: [],
  },
  accountEmployeeBand: {
    key: "accountEmployeeBand",
    label: "Company size",
    modules: "Accounts",
    description: "Number of employees.",
    defaults: ["1-50", "50-200", "200-1k", "1k-5k", "5k-10k", "10k+", "50k+"],
    locked: [],
  },
  productCategory: {
    key: "productCategory",
    label: "Product category",
    modules: "Products",
    description: "Catalogue category for products.",
    defaults: [],
    locked: [],
  },
  productInterested: {
    key: "productInterested",
    label: "Product Interested",
    modules: "Leads",
    description:
      "Products a lead is interested in (one or more). Filled in automatically from the lead's description; salespeople can pick more, including Active products from the Products module, and add new options from the lead.",
    // Keep in step with PRODUCT_INTEREST_OPTIONS (leadProductInterest.lib.ts), which the auto-fill writes.
    defaults: ["Cubroid Coding Blocks", "Customised Organization App", "Coding & Robotics"],
    locked: ["Cubroid Coding Blocks", "Customised Organization App", "Coding & Robotics"],
  },
};

/** Dropdowns the system depends on; listed read-only in Settings with the reason. */
export const SYSTEM_DROPDOWNS: ReadonlyArray<{ label: string; modules: string; reason: string }> = [
  { label: "Deal stage, status and probability", modules: "Deals, Forecast", reason: "Drive the probability ladder, pipeline visibility and Closed Won/Lost handling." },
  { label: "Lead status", modules: "Leads", reason: "Feeds Forecast, demo booking and lead conversion rules." },
  { label: "Task status, type and priority", modules: "Tasks", reason: "Done completes tasks; Follow-up drives automatic follow-up tasks and calendar entries." },
  { label: "Demo type, status and outcome", modules: "Demos", reason: "Online creates Meet/Zoom links; completion rules and demo counters depend on status." },
  { label: "Organization type and status", modules: "Organizations, Leads", reason: "Stored as fixed values; summaries and new-organization defaults depend on them." },
  { label: "Terms", modules: "Organizations, Leads", reason: "Stored as fixed values (Three Term / Four Term)." },
  { label: "Contact role, position, decision role and influence", modules: "Contacts, Organogram", reason: "Drive organogram grouping and decision-maker counts." },
  { label: "Product stock mode and status, quote status", modules: "Products, Quotes", reason: "Drive stock deduction and quote approval rules." },
];

export function isDropdownField(value: string): value is DropdownField {
  return (DROPDOWN_FIELDS as readonly string[]).includes(value);
}

/** Trims and collapses inner whitespace; blank -> undefined. Keeps the user's casing. */
export function normalizeOptionName(value: string | undefined | null) {
  const name = (value ?? "").replace(/\s+/g, " ").trim();
  return name ? name.slice(0, MAX_DROPDOWN_OPTION_LENGTH) : undefined;
}

/** Case- and spacing-insensitive identity of an option ("Campaign  A" === "campaign a"). */
export function optionKey(value: string | undefined | null) {
  return (normalizeOptionName(value) ?? "").toLowerCase();
}

/** The listed option matching `value` (exact option spelling), or the normalized value when unlisted. */
export function canonicalOption(value: string | undefined | null, options: readonly string[]) {
  const name = normalizeOptionName(value);
  if (!name) return undefined;
  const key = name.toLowerCase();
  return options.find((option) => optionKey(option) === key) ?? name;
}

/**
 * Manual saves pick from the option list. Blank clears, and the record's unchanged legacy value
 * stays valid so unrelated edits don't fail.
 */
export function normalizeListedOption(
  value: string | undefined | null,
  options: readonly string[],
  previous: string | undefined,
  error: string,
) {
  const name = canonicalOption(value, options);
  if (!name) return { ok: true as const, value: undefined };
  if (options.includes(name)) return { ok: true as const, value: name };
  if (previous !== undefined && optionKey(previous) === optionKey(name)) {
    return { ok: true as const, value: normalizeOptionName(previous) };
  }
  return { ok: false as const, error };
}

/** Dropdown options: the listed values, plus a record's legacy value so it stays visible. */
export function optionsWithLegacy(options: readonly string[], current?: string) {
  const legacy = normalizeOptionName(current);
  return legacy && !options.some((option) => optionKey(option) === optionKey(legacy))
    ? [legacy, ...options]
    : [...options];
}

export function isLockedOption(field: DropdownField, name: string) {
  return DROPDOWN_FIELD_DEFS[field].locked.some((locked) => optionKey(locked) === optionKey(name));
}
