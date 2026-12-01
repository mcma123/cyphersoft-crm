// Pure rules for the Emails > Send recipient search. Dependency-free so the browser and tests can use it.

export const EMAIL_RECIPIENT_MODULES = ["leads", "deals", "contacts", "organizations", "demos", "quotes"] as const;
export type EmailRecipientModule = (typeof EMAIL_RECIPIENT_MODULES)[number];

export const DEFAULT_RECIPIENT_SEARCH_LIMIT = 50;
export const MAX_RECIPIENT_SEARCH_LIMIT = 100;

// Exact-value filters, the same columns as the Leads and Deals page filter popovers
// (src/features/leads/application/filter-leads.ts, convex/dealFilters.lib.ts DEAL_FILTER_COLUMNS).
export const EMAIL_RECIPIENT_FILTER_COLUMNS = {
  leads: [
    "leadOwner", "firstName", "lastName", "contactName", "company", "title", "phone", "mobile",
    "email", "leadSource", "leadStatus", "region", "probability", "nextFollowUp", "annualRevenue", "rating", "description",
    "firstContactDate", "lastContactDate", "numberOfTimesContacted", "organizationType", "dataSource",
    "leadConversionTime", "overallSalesDuration", "lossReason", "tag", "productInterested", "emailFollowUp",
    "whatsAppFollowUp",
  ],
  deals: [
    "name", "account", "region", "contactName", "stage", "status", "value", "probability", "closeDate",
    "owner", "leadSource", "lastContactedAt", "lossReason", "description", "tag",
  ],
  // `product` holds a product id and may repeat (a quote matches any of them); `status` is QUOTE_EMAIL_STATUSES.
  quotes: ["product", "status"],
} as const;

/** Columns that may be used more than once; the values are alternatives (any may match). */
// Region may repeat for Leads and Deals (a record in any picked region matches).
const REPEATABLE_FILTER_COLUMNS: Partial<Record<EmailRecipientModule, readonly string[]>> = {
  leads: ["region"],
  deals: ["region"],
  quotes: ["product"],
};

export const QUOTE_EMAIL_STATUSES = ["Draft", "Sent", "Accepted", "Declined", "Invoiced"] as const;

/** A quote converted to an invoice shows as Invoiced; otherwise its own status. */
export function quoteEmailStatus(quote: { status: string; convertedInvoiceId?: string | null }) {
  return quote.convertedInvoiceId ? "Invoiced" : quote.status;
}

/** Product filters match when the quote contains any chosen product; status must match exactly. */
export function matchesQuoteFilters(
  quote: { status: string; convertedInvoiceId?: string | null },
  productIds: ReadonlySet<string>,
  filters: readonly EmailRecipientFilter[],
) {
  const products = filters.filter((filter) => filter.column === "product").map((filter) => filter.value);
  if (products.length && !products.some((id) => productIds.has(id))) return false;
  const status = filters.find((filter) => filter.column === "status");
  return !status || quoteEmailStatus(quote) === status.value;
}
export const MAX_RECIPIENT_FILTERS = 25;

export type EmailRecipientFilter = { column: string; value: string };
export type FilterableRecipientModule = keyof typeof EMAIL_RECIPIENT_FILTER_COLUMNS;

export function recipientFiltersSupported(module: EmailRecipientModule): module is FilterableRecipientModule {
  return module === "leads" || module === "deals" || module === "quotes";
}

export function normalizeRecipientFilters(
  module: EmailRecipientModule,
  filters: readonly EmailRecipientFilter[] | undefined,
): { ok: true; filters: EmailRecipientFilter[] } | { ok: false; error: string } {
  if (!filters?.length) return { ok: true, filters: [] };
  if (!recipientFiltersSupported(module)) return { ok: false, error: "Filters are only available for Leads, Deals, and Quotes." };
  if (filters.length > MAX_RECIPIENT_FILTERS) {
    return { ok: false, error: `Use at most ${MAX_RECIPIENT_FILTERS} filters.` };
  }
  const columns: readonly string[] = EMAIL_RECIPIENT_FILTER_COLUMNS[module];
  const repeatable = REPEATABLE_FILTER_COLUMNS[module] ?? [];
  const seen = new Set<string>();
  const normalized: EmailRecipientFilter[] = [];
  for (const filter of filters) {
    if (!columns.includes(filter.column)) return { ok: false, error: `Unknown filter column "${filter.column}".` };
    const value = filter.value.trim();
    if (!value) return { ok: false, error: "Filter values cannot be empty." };
    const key = repeatable.includes(filter.column)
      ? `${filter.column}:${filter.column === "region" ? value.toLowerCase() : value}`
      : filter.column;
    if (seen.has(key)) {
      return {
        ok: false,
        error: repeatable.includes(filter.column)
          ? "Each value can only be chosen once."
          : "Each filter column can only be used once.",
      };
    }
    seen.add(key);
    normalized.push({ column: filter.column, value });
  }
  return { ok: true, filters: normalized };
}

export type EmailRecipientCandidate = {
  id: string;
  name: string;
  company: string;
  /** Extra text that search may match (e.g. the record's own email or contact name). */
  searchText: string;
  ownerName: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** Latest owner change (reassignment audit), when the module records one. */
  reassignedAt?: string;
  /** Created by a spreadsheet upload (see markUploadedBatches). */
  uploaded?: boolean;
};

export type EmailRecipientRecord = {
  id: string;
  name: string;
  company: string;
  email: string | null;
  ownerName: string | null;
  /** The date the chosen sort uses ("added", "reassigned", …); null when sorted by name. */
  sortedAt?: string | null;
};

// "Recently …" sorts show only records that have that date, newest first.
export const EMAIL_RECIPIENT_SORTS = [
  { value: "name", label: "Name (A–Z)" },
  { value: "added", label: "Recently added" },
  { value: "uploaded", label: "Recently uploaded" },
  { value: "reassigned", label: "Recently reassigned" },
  { value: "updated", label: "Recently updated" },
] as const;
export type EmailRecipientSort = (typeof EMAIL_RECIPIENT_SORTS)[number]["value"];

export const EMAIL_RECIPIENT_PERIODS = [
  { value: "any", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
] as const;
export type EmailRecipientPeriod = (typeof EMAIL_RECIPIENT_PERIODS)[number]["value"];

/** Modules that record reassignments (Deals use their Lead's). */
export const REASSIGNABLE_RECIPIENT_MODULES: readonly EmailRecipientModule[] = ["leads", "deals", "organizations"];

export function recipientSortsFor(module: EmailRecipientModule) {
  return EMAIL_RECIPIENT_SORTS.filter(
    (sort) =>
      (sort.value !== "reassigned" || REASSIGNABLE_RECIPIENT_MODULES.includes(module)) &&
      (sort.value !== "uploaded" || (module !== "demos" && module !== "quotes")),
  );
}

/** Earliest instant for a period; `startOfToday` is today's start in the workspace time zone. */
export function periodStart(period: EmailRecipientPeriod | undefined, now: number, startOfToday: number) {
  if (period === "today") return startOfToday;
  if (period === "7d") return now - 7 * 24 * 60 * 60 * 1000;
  if (period === "30d") return now - 30 * 24 * 60 * 60 * 1000;
  return null;
}

/**
 * Spreadsheet imports insert a whole batch in one transaction, so its rows share one createdAt;
 * manual creation never does. Marks every candidate whose createdAt is shared by another record.
 */
export function markUploadedBatches<T extends EmailRecipientCandidate>(candidates: T[], minBatch = 2) {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.createdAt) counts.set(candidate.createdAt, (counts.get(candidate.createdAt) ?? 0) + 1);
  }
  for (const candidate of candidates) {
    candidate.uploaded = Boolean(candidate.uploaded || (candidate.createdAt && (counts.get(candidate.createdAt) ?? 0) >= minBatch));
  }
  return candidates;
}

export function recipientSortDate(candidate: EmailRecipientCandidate, sort: EmailRecipientSort) {
  if (sort === "added") return candidate.createdAt ?? null;
  if (sort === "uploaded") return candidate.uploaded ? candidate.createdAt ?? null : null;
  if (sort === "reassigned") return candidate.reassignedAt ?? null;
  if (sort === "updated") return candidate.updatedAt ?? null;
  return null;
}

export function clampRecipientSearchLimit(limit: number | undefined) {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_RECIPIENT_SEARCH_LIMIT;
  return Math.min(MAX_RECIPIENT_SEARCH_LIMIT, Math.max(1, Math.floor(limit)));
}

export function normalizeRecipientSearch(value: string | undefined) {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/** Case-insensitive match of every search word across name, company, and extra text (e.g. email). */
export function matchesRecipientSearch(candidate: EmailRecipientCandidate, search: string) {
  const normalized = normalizeRecipientSearch(search);
  if (!normalized) return true;
  const haystack = `${candidate.name} ${candidate.company} ${candidate.searchText}`.toLowerCase();
  return normalized.split(" ").every((word) => haystack.includes(word));
}

function byName(left: EmailRecipientCandidate, right: EmailRecipientCandidate) {
  return (
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" }) ||
    left.company.localeCompare(right.company, undefined, { sensitivity: "base" }) ||
    left.id.localeCompare(right.id)
  );
}

/**
 * Filters by search, then sorts by name or by the chosen date (newest first, keeping only records
 * that have it and, with `since`, only those on or after it), and caps the result.
 * `total` is the number of matches before the cap.
 */
export function selectRecipientCandidates<T extends EmailRecipientCandidate>(
  candidates: T[],
  search: string | undefined,
  limit: number | undefined,
  options: { sort?: EmailRecipientSort; since?: number | null } = {},
) {
  const max = clampRecipientSearchLimit(limit);
  const matches = matchRecipientCandidates(candidates, search, options);
  return { records: matches.slice(0, max), truncated: matches.length > max, total: matches.length };
}

/** Every candidate selectRecipientCandidates would show, in display order, without the cap. */
export function matchRecipientCandidates<T extends EmailRecipientCandidate>(
  candidates: T[],
  search: string | undefined,
  options: { sort?: EmailRecipientSort; since?: number | null } = {},
) {
  const sort = options.sort ?? "name";
  let matches = candidates.filter((candidate) => matchesRecipientSearch(candidate, search ?? ""));
  if (sort === "name") {
    matches.sort(byName);
  } else {
    const dated = matches
      .map((candidate) => ({ candidate, time: Date.parse(recipientSortDate(candidate, sort) ?? "") }))
      .filter((item) => Number.isFinite(item.time) && (options.since == null || item.time >= options.since));
    dated.sort((left, right) => right.time - left.time || byName(left.candidate, right.candidate));
    matches = dated.map((item) => item.candidate);
  }
  return matches;
}
