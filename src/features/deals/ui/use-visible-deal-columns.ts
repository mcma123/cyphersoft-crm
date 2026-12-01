import { useEffect, useState } from "react";
import {
  dealFilterColumns,
  type DealFilterColumn,
} from "@/features/deals/application/filter-deals";

const STORAGE_KEY = "cyphersoft:deals:visible-columns:v1";
const allColumns = dealFilterColumns.map((column) => column.key);
const validColumns = new Set<DealFilterColumn>(allColumns);

export function readStoredDealColumns(): DealFilterColumn[] {
  if (typeof window === "undefined") return allColumns;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!Array.isArray(stored)) return allColumns;
    const columns = stored.filter(
      (column): column is DealFilterColumn =>
        typeof column === "string" && validColumns.has(column as DealFilterColumn),
    );
    return columns.length > 0 ? columns : allColumns;
  } catch {
    return allColumns;
  }
}

export function useVisibleDealColumns() {
  const [visibleColumns, setVisibleColumnsState] = useState<DealFilterColumn[]>(() => [
    ...allColumns,
  ]);

  useEffect(() => setVisibleColumnsState(readStoredDealColumns()), []);

  const setVisibleColumns = (columns: readonly DealFilterColumn[]) => {
    const uniqueColumns = allColumns.filter((column) => columns.includes(column));
    const next = uniqueColumns.length > 0 ? uniqueColumns : allColumns;
    setVisibleColumnsState(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  };

  const resetVisibleColumns = () => setVisibleColumns(allColumns);
  return { visibleColumns, setVisibleColumns, resetVisibleColumns };
}
