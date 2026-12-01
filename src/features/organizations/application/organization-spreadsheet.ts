export const organizationImportExpectedColumns = [
  "Account",
  "Contact",
  "Deals",
  "Open Deals",
  "Touchpoints",
  "Last Contact",
  "Total Value",
  "Owner",
  "Industry",
  "City",
  "Website",
  "Company Size",
  "Notes",
  "Terms",
] as const;

export const organizationImportAcceptedHeaders = [
  ...organizationImportExpectedColumns,
  "name",
  "organization",
  "type",
  "status",
  "location",
  "region",
  "phone",
  "email",
  "size",
  "sizeLabel",
  "learners",
  "learnerCount",
  "grades",
  "gradeBands",
  "currentSolutions",
  "ownerName",
  "lastContactAt",
  "nextFollowUp",
  "nextFollowUpAt",
] as const;

export type OrganizationImportRow = {
  name: string;
  type: string;
  status: string;
  location: string;
  region: string;
  website: string;
  phone: string;
  email: string;
  sizeLabel: string;
  learnerCount: number;
  gradeBands: string[];
  currentSolutions: string[];
  ownerName: string;
  notes: string;
  lastContactAt: string;
  nextFollowUpAt: string;
  contactName: string;
  dealsCount: number;
  openDeals: number;
  touchpoints: number;
  totalValueZar: number;
  industry: string;
  city: string;
  employeeBand: string;
  terms?: OrganizationTerm;
};

function normalizeHeader(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function rowReader(row: Record<string, unknown>) {
  const normalized = new Map(
    Object.entries(row).map(([key, value]) => [normalizeHeader(key), value]),
  );
  return (...headers: string[]) => {
    for (const header of headers) {
      const value = normalized.get(normalizeHeader(header));
      if (value !== undefined && String(value).trim() !== "") return value;
    }
    return "";
  };
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function number(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : 0;
  const normalized = String(value ?? "")
    .replace(/[^0-9,.-]/g, "")
    .replace(/,(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function list(value: unknown) {
  return text(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function organizationTerm(value: unknown): OrganizationTerm | undefined {
  const normalized = text(value).toLowerCase();
  return ORGANIZATION_TERMS.find((term) => term.toLowerCase() === normalized);
}

export function mapOrganizationImportRow(row: Record<string, unknown>): OrganizationImportRow {
  const value = rowReader(row);
  const city = text(value("City", "city"));
  const employeeBand = text(value("Company Size", "employees", "employeeBand"));

  return {
    name: text(value("Account", "name", "organization")),
    type: text(value("type")),
    status: text(value("status")),
    location: text(value("location")) || city,
    region: text(value("region")),
    website: text(value("Website", "website")),
    phone: text(value("phone")),
    email: text(value("email")),
    sizeLabel: text(value("size", "sizeLabel")) || employeeBand,
    learnerCount: number(value("learners", "learnerCount")),
    gradeBands: list(value("grades", "gradeBands")),
    currentSolutions: list(value("currentSolutions")),
    ownerName: text(value("Owner", "owner", "ownerName")),
    notes: text(value("Notes", "notes")),
    lastContactAt: text(value("Last Contact", "lastContact", "lastContactAt", "lastContacted")),
    nextFollowUpAt: text(value("nextFollowUp", "nextFollowUpAt")),
    contactName: text(value("Contact", "contact", "contactName")),
    dealsCount: number(value("Deals", "deals", "dealsCount")),
    openDeals: number(value("Open Deals", "openDeals")),
    touchpoints: number(value("Touchpoints", "touchpoints")),
    totalValueZar: number(value("Total Value", "totalValue", "totalValueZar", "revenue")),
    industry: text(value("Industry", "industry")),
    city,
    employeeBand,
    terms: organizationTerm(value("Terms", "terms")),
  };
}

function normalizeIdentity(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeWebsiteHost(value: string) {
  const raw = value.trim().toLowerCase();
  if (!raw) return "";
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    return url.hostname.replace(/^www\./, "").replace(/\.$/, "");
  } catch {
    return raw
      .replace(/^[a-z]+:\/\//, "")
      .split(/[/?#]/, 1)[0]
      .replace(/^www\./, "");
  }
}

export function deduplicateOrganizationImportRows(rows: readonly OrganizationImportRow[]) {
  const seen = new Set<string>();
  const uniqueRows: OrganizationImportRow[] = [];
  let duplicates = 0;

  for (const row of rows) {
    const nameKey = normalizeIdentity(row.name);
    const websiteKey = normalizeWebsiteHost(row.website);
    const keys = [
      nameKey ? `name:${nameKey}` : "",
      websiteKey ? `website:${websiteKey}` : "",
    ].filter(Boolean);
    if (keys.some((key) => seen.has(key))) {
      duplicates += 1;
      continue;
    }
    keys.forEach((key) => seen.add(key));
    uniqueRows.push(row);
  }

  return { rows: uniqueRows, duplicates };
}
import { ORGANIZATION_TERMS, type OrganizationTerm } from "../domain/organization.ts";
