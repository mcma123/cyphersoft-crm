import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

export const salesImportColumns = [
  "Date",
  "Transaction Type",
  "Invoice / Receipt No.",
  "Customer",
  "Product Description",
  "Qty Sold",
  "Product Category",
  "Source",
] as const;

type SalesListResult = {
  sales: Array<{
    id: string;
    transactionDate: string;
    transactionType: string;
    invoiceReceiptNo: string;
    customer: string;
    productDescription: string;
    qtySold: number;
    productCategory: string;
    source: string;
    updatedAt: string;
  }>;
  summary: {
    totalSales: number;
    totalQtySold: number;
  };
};

const EMPTY_SALES: SalesListResult["sales"] = [];

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function rowValue(row: Record<string, unknown>, heading: string) {
  const target = normalizeHeader(heading);
  const entry = Object.entries(row).find(([key]) => normalizeHeader(key) === target);
  return entry?.[1];
}

function stringValue(value: unknown) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function numberValue(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  const parsed = Number.parseFloat(stringValue(value).replace(/[^0-9.-]+/g, ""));
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

function dateValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString().slice(0, 10);
  }
  return stringValue(value);
}

function importedSalePayload(row: Record<string, unknown>) {
  return {
    transactionDate: dateValue(rowValue(row, "Date")),
    transactionType: stringValue(rowValue(row, "Transaction Type")) || undefined,
    invoiceReceiptNo: stringValue(rowValue(row, "Invoice / Receipt No.")) || undefined,
    customer: stringValue(rowValue(row, "Customer")),
    productDescription: stringValue(rowValue(row, "Product Description")),
    qtySold: numberValue(rowValue(row, "Qty Sold")),
    productCategory: stringValue(rowValue(row, "Product Category")) || undefined,
    source: stringValue(rowValue(row, "Source")) || undefined,
  };
}

export function useSalesPage(canView: boolean) {
  const result = useQuery(api.deals.listSales, canView ? {} : "skip") as
    | SalesListResult
    | undefined;
  const importSalesMutation = useMutation(api.deals.importSales);

  return {
    sales: result?.sales ?? EMPTY_SALES,
    summary: result?.summary ?? { totalSales: 0, totalQtySold: 0 },
    importSales: async (rows: Record<string, unknown>[]) => {
      let created = 0;
      let updated = 0;
      for (let index = 0; index < rows.length; index += 100) {
        const resultSet = await importSalesMutation({
          sales: rows.slice(index, index + 100).map(importedSalePayload),
        });
        created += resultSet.created;
        updated += resultSet.updated;
      }
      return { created, updated, total: created + updated };
    },
  };
}
