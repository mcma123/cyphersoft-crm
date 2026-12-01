import type { Deal } from "@/features/deals/domain/deal";

export const dealImportColumns = [
  "Deal Name",
  "Account",
  "Contact Name",
  "Contact Email",
  "Stage",
  "Status",
  "Value",
  "Probability",
  "Close Date",
  "Owner",
  "Description",
  "Last Activity Time",
  "Lead Source",
  "Loss Reason",
  "Product ID",
  "Quantity",
] as const;

export type DealImportPayload = {
  name: string;
  account: string;
  contactName?: string;
  contactEmail?: string;
  stage?: string;
  status?: string;
  value?: number;
  probability?: number;
  closeDate?: string;
  ownerName?: string;
  description?: string;
  lastContactedAt?: string;
  leadSource?: string;
  lossReason?: string;
  productId?: string;
  quantity?: number;
};

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function rowValue(row: Record<string, unknown>, ...headings: string[]) {
  const targets = new Set(headings.map(normalizeHeader));
  return Object.entries(row).find(([key]) => targets.has(normalizeHeader(key)))?.[1];
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();
}

function optionalNumber(value: unknown) {
  if (value === null || value === undefined || stringValue(value) === "") {
    return undefined;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  const parsed = Number.parseFloat(stringValue(value).replace(/[^0-9.-]+/g, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dateValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString().slice(0, 10);
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  return stringValue(value);
}

function dateTimeValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString();
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  const text = stringValue(value);
  if (!text) return "";
  const zohoDateTime = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  return zohoDateTime ? `${zohoDateTime[1]}T${zohoDateTime[2]}+02:00` : text;
}

export function normalizeImportedDealStage(value: unknown) {
  switch (stringValue(value).toLowerCase()) {
    case "needs analysis":
    case "qualification":
      return { stage: "Contacted", status: "On Track", probability: 10 } as const;
    case "identify decision makers":
    case "proposal/price quote":
    case "negotiation/review":
      return { stage: "Quote Sent", status: "On Track", probability: 50 } as const;
    case "closed won":
      return { stage: "Closed Won", status: "Closed Won", probability: 100 } as const;
    case "closed lost":
      return { stage: "Contacted", status: "Closed Lost", probability: 0 } as const;
    default:
      return null;
  }
}

export function mapDealImportRow(row: Record<string, unknown>): DealImportPayload {
  const sourceStage = rowValue(row, "Stage", "Deal Stage");
  const mappedStage = normalizeImportedDealStage(sourceStage);
  const explicitProbability = optionalNumber(rowValue(row, "Probability", "Probability %"));
  const acceptedProbability = [0, 10, 20, 40, 50, 80, 100].includes(explicitProbability ?? -1)
    ? explicitProbability
    : undefined;

  return {
    name: stringValue(rowValue(row, "Deal Name", "Name", "Deal")),
    account: stringValue(rowValue(row, "Account", "Account Name", "Company")),
    contactName: stringValue(rowValue(row, "Contact Name", "Contact")) || undefined,
    contactEmail: stringValue(rowValue(row, "Contact Email", "Email")) || undefined,
    stage: mappedStage?.stage ?? (stringValue(sourceStage) || undefined),
    status: stringValue(rowValue(row, "Status", "Deal Status")) || mappedStage?.status || undefined,
    value: optionalNumber(rowValue(row, "Value", "Deal Value", "Amount")),
    probability: mappedStage?.probability ?? acceptedProbability,
    closeDate:
      dateValue(rowValue(row, "Close Date", "Closing Date", "Expected Close Date")) || undefined,
    ownerName: stringValue(rowValue(row, "Owner", "Owner Name")) || undefined,
    description: stringValue(rowValue(row, "Description", "Notes")) || undefined,
    lastContactedAt:
      dateTimeValue(rowValue(row, "Last Activity Time", "Last Contacted At")) || undefined,
    leadSource: stringValue(rowValue(row, "Lead Source", "Source")) || undefined,
    lossReason: stringValue(rowValue(row, "Loss Reason", "Reason For Loss")) || undefined,
    productId: stringValue(rowValue(row, "Product ID", "Product")) || undefined,
    quantity: optionalNumber(rowValue(row, "Quantity", "Qty")),
  };
}

export function buildDealExportRows(deals: readonly Deal[]) {
  return deals.map((deal) => ({
    "Deal Name": deal.name,
    Account: deal.account,
    "Contact Name": deal.contactName,
    "Contact Email": deal.contactEmail,
    Stage: deal.stage,
    Status: deal.status,
    Value: deal.value,
    Probability: deal.probability,
    "Close Date": deal.closeDate,
    Owner: deal.owner,
    Description: deal.description,
    "Last Activity Time": deal.lastContactedAt ?? "",
    "Lead Source": deal.leadSource,
    "Loss Reason": deal.lossReason,
    "Product ID": deal.productId ?? "",
    Quantity: deal.quantity,
  }));
}
