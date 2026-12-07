// Lead Hunter: pure helpers for the B2B Lead Finder (Apify actor getprospect/b2b-leads-finder).
// Only imports other .lib.ts data so Node tests can load it directly. Enum values are copied from the
// actor's input schema; industries come from GetProspect's list (leadHunterIndustries.lib.ts).
import { INDUSTRY_GROUPS } from "./leadHunterIndustries.lib.ts";

export const B2B_ACTOR_ID = "getprospect~b2b-leads-finder";

export const TITLE_MATCH_MODES = ["CONTAINS", "SMART", "EXACT"] as const;
export const SENIORITIES = [
  "Owner",
  "C-Suite",
  "Partner",
  "VP",
  "Head",
  "Director",
  "Manager",
  "Senior",
  "Mid-level",
  "Entry",
  "Intern",
] as const;
export const DEPARTMENTS = [
  "C-Suite",
  "Consulting",
  "Design",
  "Education & Coaching",
  "Engineering & Technical",
  "Finance",
  "Human Resources",
  "Information Technology",
  "Legal",
  "Marketing",
  "Medical & Health",
  "Operations",
  "Procurement & Purchasing",
  "Product",
  "Sales",
] as const;
export const COMPANY_SIZES = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1001-5000",
  "5001-10000",
  "10001+",
] as const;
export const EMAIL_MODES = ["verified", "none"] as const;

/** Group names first (broad), then every industry; spelled exactly as GetProspect expects. */
export const INDUSTRY_GROUP_NAMES = Object.keys(INDUSTRY_GROUPS).sort((a, b) => a.localeCompare(b));
const industryByKey = new Map<string, string>();
for (const name of [...INDUSTRY_GROUP_NAMES, ...Object.values(INDUSTRY_GROUPS).flat()]) {
  const key = name.toLowerCase();
  if (!industryByKey.has(key)) industryByKey.set(key, name);
}
export const ALL_INDUSTRY_NAMES = [...industryByKey.values()];

/** Up to 6 accepted names that contain the typed text (or one of its words); groups come first. */
export function suggestIndustries(value: string, limit = 6) {
  const query = value.trim().toLowerCase();
  if (!query) return [];
  const words = query.split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  const whole = ALL_INDUSTRY_NAMES.filter((name) => name.toLowerCase().includes(query));
  const partial = ALL_INDUSTRY_NAMES.filter(
    (name) => !whole.includes(name) && words.some((word) => name.toLowerCase().includes(word)),
  );
  return [...whole, ...partial].slice(0, limit);
}

/** Maps typed industries to GetProspect's exact spelling; unknown ones come back with suggestions. */
export function resolveIndustries(values: readonly string[] | undefined) {
  const valid: string[] = [];
  const invalid: { value: string; suggestions: string[] }[] = [];
  for (const raw of values ?? []) {
    const value = raw.trim();
    if (!value) continue;
    const match = industryByKey.get(value.toLowerCase());
    if (match) {
      if (!valid.includes(match)) valid.push(match);
    } else {
      invalid.push({ value, suggestions: suggestIndustries(value) });
    }
  }
  return { valid, invalid };
}

/** A readable error for industries GetProspect would reject, or null when all are accepted. */
export function industryFilterError(filters: B2bFilters) {
  const { invalid } = resolveIndustries(filters.industries);
  if (!invalid.length) return null;
  return invalid
    .map(({ value, suggestions }) =>
      `"${value}" is not an accepted industry${suggestions.length ? ` - try ${suggestions.map((s) => `"${s}"`).join(", ")}` : ""}.`,
    )
    .join(" ");
}

export type TitleMatchMode = (typeof TITLE_MATCH_MODES)[number];
export type EmailMode = (typeof EMAIL_MODES)[number];

/** Cap per search so one click can't spend more than ~$20 of Apify credit. */
export const MAX_RESULTS_PER_SEARCH = 5000;
export const MAX_COMPANY_DOMAINS = 100;
export const PRICE_PER_VERIFIED_LEAD_USD = 0.004;
export const PRICE_PER_LEAD_WITHOUT_EMAIL_USD = 0.0001;

export type B2bFilters = {
  jobTitles?: string[];
  excludeJobTitles?: string[];
  titleMatch?: string;
  seniorities?: string[];
  departments?: string[];
  personLocations?: string[];
  companyLocations?: string[];
  companyDomains?: string[];
  industries?: string[];
  companySizes?: string[];
  companyKeywords?: string[];
  maxPerCompany?: number;
  emailMode?: string;
  maxResults?: number;
};

export type B2bActorInput = {
  jobTitles?: string[];
  excludeJobTitles?: string[];
  titleMatch: TitleMatchMode;
  seniorities?: string[];
  departments?: string[];
  personLocations?: string[];
  companyLocations?: string[];
  companyDomains?: string[];
  industries?: string[];
  companySizes?: string[];
  companyKeywords?: string[];
  maxPerCompany?: number;
  emailMode: EmailMode;
  maxResults: number;
  countOnly: boolean;
};

function cleanList(values: readonly string[] | undefined, allowed?: readonly string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    const value = raw.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    if (allowed && !allowed.includes(value)) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }
  return out;
}

function cleanDomain(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number) {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** True when at least one filter narrows the search (an empty search would match everyone). */
export function hasAnyFilter(filters: B2bFilters) {
  const lists: (keyof B2bFilters)[] = [
    "jobTitles",
    "seniorities",
    "departments",
    "personLocations",
    "companyLocations",
    "companyDomains",
    "industries",
    "companySizes",
    "companyKeywords",
  ];
  return lists.some((key) => cleanList(filters[key] as string[] | undefined).length > 0);
}

export function buildB2bActorInput(filters: B2bFilters, options: { countOnly?: boolean } = {}): B2bActorInput {
  const input: B2bActorInput = {
    titleMatch: (TITLE_MATCH_MODES as readonly string[]).includes(filters.titleMatch ?? "")
      ? (filters.titleMatch as TitleMatchMode)
      : "CONTAINS",
    emailMode: filters.emailMode === "none" ? "none" : "verified",
    maxResults: clampInt(filters.maxResults, 1, MAX_RESULTS_PER_SEARCH, 25),
    countOnly: options.countOnly === true,
  };
  const lists: [keyof B2bActorInput, string[]][] = [
    ["jobTitles", cleanList(filters.jobTitles)],
    ["excludeJobTitles", cleanList(filters.excludeJobTitles)],
    ["seniorities", cleanList(filters.seniorities, SENIORITIES)],
    ["departments", cleanList(filters.departments, DEPARTMENTS)],
    ["personLocations", cleanList(filters.personLocations)],
    ["companyLocations", cleanList(filters.companyLocations)],
    ["companyDomains", cleanList((filters.companyDomains ?? []).map(cleanDomain)).slice(0, MAX_COMPANY_DOMAINS)],
    ["industries", resolveIndustries(filters.industries).valid],
    ["companySizes", cleanList(filters.companySizes, COMPANY_SIZES)],
    ["companyKeywords", cleanList(filters.companyKeywords)],
  ];
  for (const [key, values] of lists) {
    if (values.length) (input as Record<string, unknown>)[key] = values;
  }
  if (filters.maxPerCompany !== undefined && Number.isFinite(filters.maxPerCompany) && filters.maxPerCompany > 0) {
    input.maxPerCompany = clampInt(filters.maxPerCompany, 1, 100, 1);
  }
  return input;
}

/** Most a search can cost: Apify stops the run at this charge (maxTotalChargeUsd). */
export function estimateCostUsd(maxResults: number, emailMode: string) {
  const perLead = emailMode === "none" ? PRICE_PER_LEAD_WITHOUT_EMAIL_USD : PRICE_PER_VERIFIED_LEAD_USD;
  const cost = Math.max(1, Math.round(maxResults)) * perLead;
  return Math.round(cost * 10000) / 10000;
}

export type B2bProspect = {
  getprospectId?: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  emailStatus?: string;
  jobTitle?: string;
  seniority?: string;
  departments?: string;
  linkedinUrl?: string;
  city?: string;
  state?: string;
  country?: string;
  jobStartDate?: string;
  companyName?: string;
  companyDomain?: string;
  companyLinkedinUrl?: string;
  companyIndustry?: string;
  companySize?: string;
  companyEmployeeCount?: number;
  companyCountry?: string;
};

function text(value: unknown, max = 500): string | undefined {
  if (value === null || value === undefined) return undefined;
  const raw = Array.isArray(value) ? value.filter((part) => part !== null && part !== undefined).join(", ") : String(value);
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function url(value: unknown): string | undefined {
  const raw = text(value, 1000);
  return raw && /^https?:\/\//i.test(raw) ? raw : undefined;
}

/** Maps one dataset item to a prospect; returns null for the count row or rows without a person. */
export function mapApifyItemToProspect(item: unknown): B2bProspect | null {
  if (!item || typeof item !== "object") return null;
  const row = item as Record<string, unknown>;
  if (row.status !== undefined && row.status !== "lead") return null;
  const firstName = text(row.first_name, 200);
  const lastName = text(row.last_name, 200);
  const fullName = text(row.full_name, 300) ?? ([firstName, lastName].filter(Boolean).join(" ") || undefined);
  if (!fullName) return null;
  const employees = typeof row.company_employee_count === "number" && Number.isFinite(row.company_employee_count)
    ? row.company_employee_count
    : undefined;
  const prospect: B2bProspect = {
    getprospectId: text(row.getprospect_id, 100),
    fullName,
    firstName,
    lastName,
    email: text(row.email, 320)?.toLowerCase(),
    emailStatus: text(row.email_status, 50),
    jobTitle: text(row.job_title, 300),
    seniority: text(row.seniority, 100),
    departments: text(row.departments, 300),
    linkedinUrl: url(row.linkedin_url),
    city: text(row.city, 200),
    state: text(row.state, 200),
    country: text(row.country, 200),
    jobStartDate: text(row.job_start_date, 50),
    companyName: text(row.company_name, 300),
    companyDomain: text(row.company_domain, 300),
    companyLinkedinUrl: url(row.company_linkedin_url),
    companyIndustry: text(row.company_industry, 200),
    companySize: text(row.company_size, 50),
    companyEmployeeCount: employees,
    companyCountry: text(row.company_country, 200),
  };
  for (const key of Object.keys(prospect) as (keyof B2bProspect)[]) {
    if (prospect[key] === undefined) delete prospect[key];
  }
  return prospect;
}

/** Reads `total` from a countOnly run's single `{status:"count"}` row. */
export function readCountTotal(items: unknown): number | null {
  if (!Array.isArray(items)) return null;
  for (const item of items) {
    if (item && typeof item === "object" && (item as Record<string, unknown>).status === "count") {
      const total = (item as Record<string, unknown>).total;
      if (typeof total === "number" && Number.isFinite(total)) return total;
    }
  }
  return null;
}

/** Polling delay for a still-running Apify run: 15 s for the first minutes, then 60 s. */
export function nextPollDelayMs(attempt: number) {
  return attempt < 8 ? 15_000 : 60_000;
}

/** Give up polling after roughly 3 hours. */
export const MAX_POLL_ATTEMPTS = 8 + 175;

export type ApifyRunStatus = "READY" | "RUNNING" | "SUCCEEDED" | "FAILED" | "TIMING-OUT" | "TIMED-OUT" | "ABORTING" | "ABORTED";

export function isRunFinished(status: string) {
  return ["SUCCEEDED", "FAILED", "TIMED-OUT", "ABORTED"].includes(status);
}

/** Description text for a CRM lead created from a prospect. */
export function prospectLeadDescription(prospect: B2bProspect) {
  const location = [prospect.city, prospect.state, prospect.country].filter(Boolean).join(", ");
  const lines = [
    "Found with Lead Hunter (B2B Lead Finder).",
    prospect.seniority || prospect.departments
      ? `Seniority: ${prospect.seniority ?? "-"} · Department: ${prospect.departments ?? "-"}`
      : undefined,
    prospect.linkedinUrl ? `LinkedIn: ${prospect.linkedinUrl}` : undefined,
    location ? `Location: ${location}` : undefined,
    prospect.companyDomain ? `Company website: ${prospect.companyDomain}` : undefined,
    prospect.companyLinkedinUrl ? `Company LinkedIn: ${prospect.companyLinkedinUrl}` : undefined,
    prospect.companySize ? `Company size: ${prospect.companySize}` : undefined,
    prospect.emailStatus ? `Email status: ${prospect.emailStatus}` : undefined,
  ];
  return lines.filter(Boolean).join("\n");
}
