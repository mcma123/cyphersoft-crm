import { useMemo } from "react";
import { Package2, TrendingUp } from "lucide-react";
import { ImportDataButton } from "@/components/import-data-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortMenu } from "@/components/sort-menu";
import { useStoredListSort } from "@/hooks/use-stored-list-sort";
import {
  DEFAULT_SALE_SORT,
  SALE_SORT_OPTIONS,
  sortSales,
} from "@/features/quotes/application/quote-sort";
import { salesImportColumns, useSalesPage } from "./use-sales-page";

type SalesModuleProps = {
  canEdit: boolean;
};

export function SalesModule({ canEdit }: SalesModuleProps) {
  const page = useSalesPage(true);
  const [sort, setSort] = useStoredListSort(
    "cyphersoft:quotes:sales:sort:v1",
    SALE_SORT_OPTIONS,
    DEFAULT_SALE_SORT,
  );
  const sales = useMemo(() => sortSales(page.sales, sort), [page.sales, sort]);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Package2 className="h-3.5 w-3.5" />
            Transactions
          </div>
          <div className="mt-1 text-2xl font-semibold">{page.summary.totalSales}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <TrendingUp className="h-3.5 w-3.5" />
            Qty sold
          </div>
          <div className="mt-1 text-2xl font-semibold">{page.summary.totalQtySold}</div>
        </Card>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Sales</h2>
          <p className="text-sm text-muted-foreground">
            Paid quote and invoice transactions imported from CSV or Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SortMenu options={SALE_SORT_OPTIONS} value={sort} onChange={setSort} />
          {canEdit ? (
            <ImportDataButton
              entityLabel="sales"
              expectedColumns={[...salesImportColumns]}
              onImport={page.importSales}
            />
          ) : null}
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="min-w-[1400px]">
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Transaction Type</TableHead>
                <TableHead>Invoice / Receipt No.</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Product Description</TableHead>
                <TableHead>Qty Sold</TableHead>
                <TableHead>Product Category</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.map((sale) => (
                <TableRow key={sale.id}>
                  <TableCell className="font-medium">{sale.transactionDate}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{sale.transactionType}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">{sale.invoiceReceiptNo || "-"}</TableCell>
                  <TableCell className="text-sm">{sale.customer}</TableCell>
                  <TableCell className="text-sm">{sale.productDescription}</TableCell>
                  <TableCell className="text-sm">{sale.qtySold}</TableCell>
                  <TableCell className="text-sm">{sale.productCategory}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{sale.source}</TableCell>
                </TableRow>
              ))}
              {!page.sales.length ? (
                <TableRow>
                  <TableCell
                    colSpan={8}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    No sales records imported yet.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
