import * as XLSX from "xlsx";

const DEFAULT_HEADER_SCAN_ROWS = 50;

function normalizeHeader(value: unknown) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function hasRowContent(row: Record<string, unknown>) {
  return Object.values(row).some((value) => String(value ?? "").trim() !== "");
}

export type ParsedSpreadsheetRows = {
  rows: Record<string, unknown>[];
  sheetName: string;
  headerRowNumber: number;
  matchedHeaderCount: number;
};

export function parseSpreadsheetRows(
  workbook: XLSX.WorkBook,
  options: {
    acceptedHeaders: readonly string[];
    minimumHeaderMatches?: number;
    maxHeaderScanRows?: number;
    fallbackToFirstSheet?: boolean;
  },
): ParsedSpreadsheetRows {
  const acceptedHeaders = new Set(options.acceptedHeaders.map(normalizeHeader).filter(Boolean));
  const minimumHeaderMatches = Math.max(1, options.minimumHeaderMatches ?? 1);
  const maxHeaderScanRows = Math.max(1, options.maxHeaderScanRows ?? DEFAULT_HEADER_SCAN_ROWS);

  let bestMatch:
    | {
        sheetName: string;
        headerRowIndex: number;
        matchedHeaderCount: number;
      }
    | undefined;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const previewRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: true,
      blankrows: false,
    });

    for (
      let rowIndex = 0;
      rowIndex < Math.min(previewRows.length, maxHeaderScanRows);
      rowIndex += 1
    ) {
      const matchedHeaders = new Set(
        previewRows[rowIndex]
          .map(normalizeHeader)
          .filter((header) => header && acceptedHeaders.has(header)),
      );
      const matchedHeaderCount = matchedHeaders.size;
      if (matchedHeaderCount < minimumHeaderMatches) continue;

      if (!bestMatch || matchedHeaderCount > bestMatch.matchedHeaderCount) {
        bestMatch = { sheetName, headerRowIndex: rowIndex, matchedHeaderCount };
      }
    }
  }

  if (!bestMatch && options.fallbackToFirstSheet && workbook.SheetNames[0]) {
    bestMatch = {
      sheetName: workbook.SheetNames[0],
      headerRowIndex: 0,
      matchedHeaderCount: 0,
    };
  }

  if (!bestMatch) {
    const examples = options.acceptedHeaders.slice(0, 5).join(", ");
    throw new Error(
      `Could not find a recognizable header row. Include at least ${minimumHeaderMatches} expected column${minimumHeaderMatches === 1 ? "" : "s"}, such as ${examples}.`,
    );
  }

  const selectedSheet = workbook.Sheets[bestMatch.sheetName];
  const rows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(selectedSheet, {
      defval: "",
      range: bestMatch.headerRowIndex,
      raw: true,
    })
    .filter(hasRowContent);

  return {
    rows,
    sheetName: bestMatch.sheetName,
    headerRowNumber: bestMatch.headerRowIndex + 1,
    matchedHeaderCount: bestMatch.matchedHeaderCount,
  };
}
