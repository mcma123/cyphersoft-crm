export const dealFilterColumns = [
  { key: "name", label: "Deal" },
  { key: "account", label: "Account" },
  { key: "region", label: "Region" },
  { key: "contactName", label: "Contact" },
  { key: "stage", label: "Stage" },
  { key: "status", label: "Status" },
  { key: "value", label: "Value" },
  { key: "probability", label: "Probability" },
  { key: "closeDate", label: "Close Date" },
  { key: "owner", label: "Owner" },
  { key: "leadSource", label: "Lead Source" },
  { key: "lastContactedAt", label: "Last Contact" },
  { key: "lossReason", label: "Loss Reason" },
  { key: "description", label: "Description" },
  { key: "tag", label: "Tag" },
] as const;

export type DealFilterColumn = (typeof dealFilterColumns)[number]["key"];

export type DealFilter = {
  column: DealFilterColumn;
  value: string;
};
