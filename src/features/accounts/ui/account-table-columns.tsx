import type { ReactNode } from "react";
import { formatCurrency } from "@/core/utils/money";
import {
  accountFilterColumns,
  type AccountFilterColumn,
} from "@/features/accounts/application/filter-accounts";

type AccountTableRecord = Record<AccountFilterColumn, string | number>;

type AccountTableColumn = {
  key: AccountFilterColumn;
  label: string;
  cellClassName?: string;
  render: (account: AccountTableRecord) => ReactNode;
};

const display = (value: string | number) => String(value).trim() || "-";

const renderers: Record<AccountFilterColumn, AccountTableColumn["render"]> = {
  name: (account) => account.name,
  contactName: (account) => display(account.contactName),
  dealsCount: (account) => account.dealsCount,
  openDeals: (account) => account.openDeals,
  touchpoints: (account) => account.touchpoints,
  lastContactAt: (account) => display(account.lastContactAt),
  totalValueZar: (account) => formatCurrency(Number(account.totalValueZar)),
  ownerName: (account) => display(account.ownerName),
  industry: (account) => display(account.industry),
  city: (account) => display(account.city),
  website: (account) => display(account.website),
  employeeBand: (account) => display(account.employeeBand),
};

export const accountTableColumns: readonly AccountTableColumn[] = accountFilterColumns.map(
  (column) => ({
    ...column,
    cellClassName:
      column.key === "name"
        ? "font-semibold"
        : column.key === "totalValueZar"
          ? "font-semibold whitespace-nowrap"
          : "text-sm",
    render: renderers[column.key],
  }),
);
