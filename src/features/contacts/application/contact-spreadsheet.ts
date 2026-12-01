export const contactImportColumns = [
  "First Name",
  "Last Name",
  "Contact Name",
  "Account Name",
  "Email",
  "Title",
  "Department",
  "Phone",
  "Mobile",
  "Description",
  "Email Opt Out",
  "Last Activity Time",
  "Mailing address building/flat",
  "Mailing street",
  "Mailing city",
  "Mailing state/province",
  "Mailing postal",
  "Mailing country",
  "Created Time",
  "Modified Time",
] as const;

export type ContactImportPayload = {
  firstName: string;
  lastName: string;
  fullName: string;
  // The contact's organization; Zoho exports call this column "Account Name".
  organizationName: string;
  email: string;
  title: string;
  department: string;
  phone: string;
  mobile: string;
  notes: string;
  emailOptOut: boolean;
  lastActivityAt: string;
  mailingAddressLine1: string;
  mailingStreet: string;
  mailingCity: string;
  mailingStateProvince: string;
  mailingPostalCode: string;
  mailingCountry: string;
  sourceCreatedAt: string;
  sourceUpdatedAt: string;
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function rowValue(row: Record<string, unknown>, ...headings: string[]) {
  const targets = new Set(headings.map(normalizeHeader));
  return Object.entries(row).find(([key]) => targets.has(normalizeHeader(key)))?.[1];
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function booleanValue(value: unknown) {
  if (typeof value === "boolean") return value;
  return ["true", "yes", "1", "y"].includes(stringValue(value).toLowerCase());
}

function dateTimeValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString();
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  const text = stringValue(value);
  if (!text) return "";
  const zohoDateTime = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  return zohoDateTime ? `${zohoDateTime[1]}T${zohoDateTime[2]}+02:00` : text;
}

export function mapContactImportRow(row: Record<string, unknown>): ContactImportPayload {
  const firstName = stringValue(rowValue(row, "First Name", "First"));
  const lastName = stringValue(rowValue(row, "Last Name", "Last"));
  const explicitFullName = stringValue(rowValue(row, "Contact Name", "Full Name", "Name"));

  return {
    firstName,
    lastName,
    fullName: explicitFullName || [firstName, lastName].filter(Boolean).join(" "),
    organizationName: stringValue(
      rowValue(row, "Account Name", "Organization Name", "Organization", "Account", "Company"),
    ),
    email: stringValue(rowValue(row, "Email")),
    title: stringValue(rowValue(row, "Title", "Job Title")),
    department: stringValue(rowValue(row, "Department")),
    phone: stringValue(rowValue(row, "Phone", "Work Phone")),
    mobile: stringValue(rowValue(row, "Mobile", "Mobile Phone")),
    notes: stringValue(rowValue(row, "Description", "Notes")),
    emailOptOut: booleanValue(rowValue(row, "Email Opt Out", "Email Opt-Out")),
    lastActivityAt: dateTimeValue(rowValue(row, "Last Activity Time", "Last Activity At")),
    mailingAddressLine1: stringValue(
      rowValue(row, "Mailing address building/flat", "Mailing Address Line 1"),
    ),
    mailingStreet: stringValue(rowValue(row, "Mailing street", "Mailing Street")),
    mailingCity: stringValue(rowValue(row, "Mailing city", "Mailing City")),
    mailingStateProvince: stringValue(
      rowValue(row, "Mailing state/province", "Mailing State", "Mailing Province"),
    ),
    mailingPostalCode: stringValue(
      rowValue(row, "Mailing postal", "Mailing Postal Code", "Mailing Zip"),
    ),
    mailingCountry: stringValue(rowValue(row, "Mailing country", "Mailing Country")),
    sourceCreatedAt: dateTimeValue(rowValue(row, "Created Time", "Created At")),
    sourceUpdatedAt: dateTimeValue(rowValue(row, "Modified Time", "Updated At")),
  };
}
