import {
  accountFilterColumns,
  type AccountFilterColumn,
} from "@/features/accounts/application/filter-accounts";

// Browser-persisted column visibility for the temporary "All Accounts" workspace.
// Named saved views persist their own visible columns in Convex.
const STORAGE_KEY = "cyphersoft:accounts:visible-columns:v1";
const allColumns = accountFilterColumns.map((column) => column.key);
const validColumns = new Set<AccountFilterColumn>(allColumns);

export function readStoredAccountColumns(): AccountFilterColumn[] {
  if (typeof window === "undefined") return allColumns;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!Array.isArray(stored)) return allColumns;
    const columns = stored.filter(
      (column): column is AccountFilterColumn =>
        typeof column === "string" && validColumns.has(column as AccountFilterColumn),
    );
    return columns.length > 0 ? columns : allColumns;
  } catch {
    return allColumns;
  }
}

export function writeStoredAccountColumns(columns: readonly AccountFilterColumn[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(columns));
  } catch {
    // Storage may be unavailable (private mode); the in-memory workspace still applies.
  }
}
