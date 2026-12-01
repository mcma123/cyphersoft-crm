export const leadImportColumns = [
  "First Name",
  "Last Name",
  "Contact's Name",
  "Company",
  "Title",
  "Phone",
  "Mobile",
  "Email",
  "Lead Source",
  "Lead Status",
  "Industry",
  "Annual Revenue (R)",
  "Rating",
  "Description",
  "First Contact Date",
  "Last Contact Date",
  "No. of Times Contacted",
  "Organization Type",
  "Terms",
  "Street Address",
  "State",
  "Data Source",
  "Lead Conversion Time",
  "Overall Sales Duration",
  "Reason for Loss",
  "Tag",
  "Product Interested",
] as const;

export const leadImportAcceptedHeaders = [
  ...leadImportColumns,
  "Contact Name",
  "Contact",
  "Lead Name",
  "Converted Contact",
  "Organization Name",
  "Account Name",
  "Role",
  "Deal Value (R)",
  "Deal Value",
  "Annual Revenue",
  "First Contact",
  "Last Contacted",
  "Last Touchpoint",
  "Last Activity Time",
  // Next actions are Tasks now; these columns are still accepted but ignored.
  "Next Action",
  "Next Action Date",
  "Next Step",
  "Date Next Action",
  "Notes",
  "Type",
  "Status",
  "Reason For Loss",
  "Loss Reason",
  "Tags",
  "Campaign Tag",
] as const;

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function rowValue(row: Record<string, unknown>, ...headings: string[]) {
  const targets = new Set(headings.map(normalizeHeader));
  const entry = Object.entries(row).find(([key]) => targets.has(normalizeHeader(key)));
  return entry?.[1];
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function numberValue(value: unknown) {
  if (typeof value === "number") return Number.isFinite(value) ? Math.max(0, value) : 0;
  const parsed = Number.parseFloat(stringValue(value).replace(/[^0-9.-]+/g, ""));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function optionalNumberValue(value: unknown) {
  if (stringValue(value) === "") return undefined;
  return numberValue(value);
}

function dateValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString().slice(0, 10);
  }
  return stringValue(value);
}

function importedLeadStatus(row: Record<string, unknown>) {
  const explicitStatus = stringValue(rowValue(row, "Lead Status"));
  if (explicitStatus) return explicitStatus;

  const workbookStatus = stringValue(rowValue(row, "Status")).toLowerCase();
  if (workbookStatus === "won") return "Converted";
  if (workbookStatus === "lost") return "Disqualified";
  return undefined;
}

function importedRating(row: Record<string, unknown>) {
  const explicitRating = stringValue(rowValue(row, "Rating"));
  if (explicitRating) return explicitRating;

  const workbookStatus = stringValue(rowValue(row, "Status")).toLowerCase();
  if (workbookStatus === "hot") return "Hot";
  if (workbookStatus === "warm") return "Warm";
  if (workbookStatus === "cold") return "Cold";
  return undefined;
}

function importedOrganizationType(row: Record<string, unknown>) {
  const explicitType = stringValue(rowValue(row, "Organization Type"));
  if (explicitType) return explicitType;

  const workbookType = stringValue(rowValue(row, "Type")).toLowerCase();
  const typeAliases: Record<string, string> = {
    primary: "Primary",
    "high organization": "High Organization",
    combined: "Combined",
    independent: "Private",
    "independent organization": "Private",
    private: "Private",
    public: "Public",
    international: "International",
  };
  return typeAliases[workbookType] || undefined;
}

function importedTerms(row: Record<string, unknown>) {
  const value = stringValue(rowValue(row, "Terms")).toLowerCase();
  if (value === "third term") return "Third term" as const;
  if (value === "fourth term") return "Fourth term" as const;
  return undefined;
}

export function mapLeadImportRow(row: Record<string, unknown>) {
  return {
    firstName: stringValue(rowValue(row, "First Name")),
    lastName: stringValue(rowValue(row, "Last Name")),
    contactName:
      stringValue(
        rowValue(
          row,
          "Contact's Name",
          "Contact Name",
          "Contact",
          "Lead Name",
          "Converted Contact",
        ),
      ) || undefined,
    company: stringValue(rowValue(row, "Company", "Organization Name", "Account Name")),
    title: stringValue(rowValue(row, "Title", "Role")) || undefined,
    phone: stringValue(rowValue(row, "Phone")) || undefined,
    mobile: stringValue(rowValue(row, "Mobile")) || undefined,
    email: stringValue(rowValue(row, "Email")),
    leadSource: stringValue(rowValue(row, "Lead Source")) || undefined,
    leadStatus: importedLeadStatus(row),
    industry: stringValue(rowValue(row, "Industry")) || undefined,
    annualRevenue: numberValue(
      rowValue(row, "Annual Revenue (R)", "Annual Revenue", "Deal Value (R)", "Deal Value"),
    ),
    rating: importedRating(row),
    description: stringValue(rowValue(row, "Description", "Notes")) || undefined,
    firstContactDate: dateValue(rowValue(row, "First Contact Date", "First Contact")) || undefined,
    lastContactDate:
      dateValue(
        rowValue(
          row,
          "Last Contact Date",
          "Last Contacted",
          "Last Touchpoint",
          "Last Activity Time",
        ),
      ) || undefined,
    numberOfTimesContacted: numberValue(rowValue(row, "No. of Times Contacted")),
    organizationType: importedOrganizationType(row),
    terms: importedTerms(row),
    streetAddress: stringValue(rowValue(row, "Street Address")) || undefined,
    state: stringValue(rowValue(row, "State")) || undefined,
    dataSource: stringValue(rowValue(row, "Data Source")) || undefined,
    leadConversionTime: optionalNumberValue(rowValue(row, "Lead Conversion Time")),
    overallSalesDuration: optionalNumberValue(rowValue(row, "Overall Sales Duration")),
    lossReason:
      stringValue(rowValue(row, "Reason for Loss", "Reason For Loss", "Loss Reason")) || undefined,
    tag: stringValue(rowValue(row, "Tag", "Tags", "Campaign Tag")) || undefined,
    // Blank is filled in from the description by the server.
    productInterested: stringValue(rowValue(row, "Product Interested")) || undefined,
  };
}
