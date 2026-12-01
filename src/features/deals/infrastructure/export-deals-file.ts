import * as XLSX from "xlsx";
import { buildDealExportRows } from "@/features/deals/application/deal-spreadsheet";
import type { Deal } from "@/features/deals/domain/deal";

export type DealExportFormat = "xlsx" | "csv";

function exportDateStamp() {
  return new Date().toISOString().slice(0, 10);
}

export function exportDealsFile(deals: readonly Deal[], format: DealExportFormat) {
  if (deals.length === 0) {
    throw new Error("There are no deals to export.");
  }

  const worksheet = XLSX.utils.json_to_sheet(buildDealExportRows(deals));
  worksheet["!cols"] = [
    { wch: 32 },
    { wch: 26 },
    { wch: 24 },
    { wch: 30 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 20 },
    { wch: 16 },
    { wch: 36 },
    { wch: 18 },
    { wch: 10 },
  ];
  worksheet["!autofilter"] = { ref: worksheet["!ref"] ?? "A1:N1" };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Deals");
  XLSX.writeFile(workbook, `deals-${exportDateStamp()}.${format}`, {
    bookType: format,
    compression: format === "xlsx",
  });
}
