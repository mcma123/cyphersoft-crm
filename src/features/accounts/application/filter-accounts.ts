export const accountFilterColumns = [
  { key: "name", label: "Account" },
  { key: "contactName", label: "Contact" },
  { key: "dealsCount", label: "Deals" },
  { key: "openDeals", label: "Open Deals" },
  { key: "touchpoints", label: "Touchpoints" },
  { key: "lastContactAt", label: "Last Contact" },
  { key: "totalValueZar", label: "Total Value" },
  { key: "ownerName", label: "Owner" },
  { key: "industry", label: "Industry" },
  { key: "city", label: "City" },
  { key: "website", label: "Website" },
  { key: "employeeBand", label: "Company Size" },
] as const;

export type AccountFilterColumn = (typeof accountFilterColumns)[number]["key"];

export type AccountFilter = {
  column: AccountFilterColumn;
  value: string;
};
