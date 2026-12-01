import { useEffect, useState } from "react";
import {
  leadFilterColumns,
  type LeadFilterColumn,
} from "@/features/leads/application/filter-leads";

const STORAGE_KEY = "cyphersoft:leads:visible-columns:v2";
const allColumns = leadFilterColumns.map((column) => column.key);
const validColumns = new Set<LeadFilterColumn>(allColumns);

export function readStoredLeadColumns(): LeadFilterColumn[] {
  if (typeof window === "undefined") return allColumns;
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!Array.isArray(stored)) return allColumns;
    const columns = stored.filter(
      (column): column is LeadFilterColumn =>
        typeof column === "string" && validColumns.has(column as LeadFilterColumn),
    );
    if (columns.length === 0) return allColumns;
    return withNewColumnsOnce(columns);
  } catch {
    return allColumns;
  }
}

// Columns added after people saved their own column choices: shown once, then their choice sticks.
const NEW_COLUMNS: ReadonlyArray<{ key: LeadFilterColumn; flag: string }> = [
  { key: "receivedAt", flag: "cyphersoft:leads:visible-columns:received-added" },
];

function withNewColumnsOnce(columns: LeadFilterColumn[]) {
  const added = NEW_COLUMNS.filter(({ key, flag }) => !columns.includes(key) && !window.localStorage.getItem(flag));
  for (const { flag } of NEW_COLUMNS) window.localStorage.setItem(flag, "1");
  if (added.length === 0) return columns;
  const next = allColumns.filter((column) => columns.includes(column) || added.some(({ key }) => key === column));
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function useVisibleLeadColumns() {
  const [visibleColumns, setVisibleColumnsState] = useState<LeadFilterColumn[]>(() => [
    ...allColumns,
  ]);

  useEffect(() => {
    setVisibleColumnsState(readStoredLeadColumns());
  }, []);

  const setVisibleColumns = (columns: readonly LeadFilterColumn[]) => {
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
