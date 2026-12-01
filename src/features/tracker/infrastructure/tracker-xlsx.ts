import * as XLSX from "xlsx";
import {
  buildTrackerExportRows,
  parseTrackerSheetRows,
} from "@/features/tracker/application/tracker-sheet";
import type { TrackerSheetTask, TrackerSummary, TrackerTask } from "@/features/tracker/domain/tracker";

const EASY_SHEET_NAME = "Easy Task Tracker";

/** Reads the "Easy Task Tracker" sheet when the workbook has one, otherwise the first sheet. */
export async function readTrackerFile(file: File): Promise<TrackerSheetTask[]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const sheetName =
    workbook.SheetNames.find((name) => name.trim().toLowerCase() === EASY_SHEET_NAME.toLowerCase()) ??
    workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) {
    throw new Error("The file has no worksheets.");
  }
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
    blankrows: false,
  });
  return parseTrackerSheetRows(rows, new Date().toISOString());
}

export function exportTrackerFile(input: {
  ownerName: string;
  tasks: readonly TrackerTask[];
  summary: TrackerSummary;
}) {
  const worksheet = XLSX.utils.aoa_to_sheet(buildTrackerExportRows(input));
  worksheet["!cols"] = [{ wch: 5 }, { wch: 48 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 44 }, { wch: 60 }];
  worksheet["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
  ];
  const headerRow = 7;
  const lastRow = headerRow + input.tasks.length;
  worksheet["!autofilter"] = { ref: `A${headerRow}:G${Math.max(lastRow, headerRow)}` };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, EASY_SHEET_NAME);
  XLSX.writeFile(workbook, `${input.ownerName} Task Tracker - ${new Date().toISOString().slice(0, 10)}.xlsx`, {
    bookType: "xlsx",
    compression: true,
  });
}
