import type { Account } from "../domain/account";

export const accountExportColumns = [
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
] as const;

export function buildAccountExportRows(accounts: readonly Account[]) {
  return accounts.map((account) => ({
    Account: account.name,
    Contact: account.contactName ?? "",
    Deals: account.dealsCount,
    "Open Deals": account.openDeals,
    Touchpoints: account.touchpoints,
    "Last Contact": account.lastContactAt ?? "",
    "Total Value": account.totalValueZar,
    Owner: account.ownerName,
    Industry: account.industry ?? "",
    City: account.city ?? "",
    Website: account.website ?? "",
    "Company Size": account.employeeBand ?? "",
    Notes: account.notes ?? "",
  }));
}
