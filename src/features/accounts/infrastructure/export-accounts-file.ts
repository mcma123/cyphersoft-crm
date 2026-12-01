import * as XLSX from "xlsx";
import {
  buildAccountExportRows,
  accountExportColumns,
} from "@/features/accounts/application/account-spreadsheet";
import type { Account } from "@/features/accounts/domain/account";

export type AccountExportFormat = "xlsx" | "csv";

function exportDateStamp() {
  return new Date().toISOString().slice(0, 10);
}

export function exportAccountsFile(accounts: readonly Account[], format: AccountExportFormat) {
  if (accounts.length === 0) {
    throw new Error("There are no accounts to export.");
  }

  const worksheet = XLSX.utils.json_to_sheet(buildAccountExportRows(accounts), {
    header: [...accountExportColumns],
  });
  worksheet["!cols"] = accountExportColumns.map((column) => ({
    wch: column === "Account" ? 34 : column === "Notes" ? 42 : 18,
  }));
  worksheet["!autofilter"] = { ref: worksheet["!ref"] ?? "A1:M1" };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Accounts");
  XLSX.writeFile(workbook, `accounts-${exportDateStamp()}.${format}`, {
    bookType: format,
    compression: format === "xlsx",
  });
}
