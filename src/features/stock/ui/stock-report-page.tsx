import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CircleDollarSign,
  Database,
  PackageCheck,
} from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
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
import { formatCurrency } from "@/core/utils/money";
import { useStockReport } from "@/features/stock/ui/use-stock-report";
import { useSession } from "@/lib/use-session";

type StockRow = ReturnType<typeof useStockReport>["rows"][number];

export function StockReportPage() {
  const { can, isReadOnly } = useSession();
  const canView = can("stock");
  const { isLoading, rows, summary } = useStockReport(canView);

  if (!canView) {
    return <NoAccess moduleName="Stock Report" />;
  }

  const attentionCount = summary.lowStockCount + summary.outOfStockCount;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Stock Report</h1>
                {isReadOnly("stock") ? <Badge variant="outline">Read-only</Badge> : null}
              </div>
              <p className="text-sm text-muted-foreground">
                A live inventory report generated from the Products module.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <Database className="h-3.5 w-3.5" />
            Source: crm_products
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ReportMetric
            label="Products reported"
            value={`${summary.totalProducts}`}
            detail={`${summary.activeProducts} active products`}
            icon={<Boxes className="h-4 w-4" />}
          />
          <ReportMetric
            label="Tracked units"
            value={`${summary.trackedUnits}`}
            detail={`${summary.trackedProducts} tracked SKUs`}
            icon={<PackageCheck className="h-4 w-4" />}
          />
          <ReportMetric
            label="Needs attention"
            value={`${attentionCount}`}
            detail={`${summary.lowStockCount} low, ${summary.outOfStockCount} out`}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone={attentionCount > 0 ? "warning" : "positive"}
          />
          <ReportMetric
            label="Tracked stock value"
            value={formatCurrency(summary.inventoryValue)}
            detail="Quantity x product price"
            icon={<CircleDollarSign className="h-4 w-4" />}
          />
        </div>

        <Card className="overflow-hidden">
          <div className="grid gap-px bg-border md:grid-cols-4">
            <HealthCell
              label="Healthy tracked"
              value={Math.max(
                summary.trackedProducts - summary.lowStockCount - summary.outOfStockCount,
                0,
              )}
              className="text-emerald-700"
            />
            <HealthCell
              label="Low stock"
              value={summary.lowStockCount}
              className="text-amber-700"
            />
            <HealthCell
              label="Out of stock"
              value={summary.outOfStockCount}
              className="text-red-700"
            />
            <HealthCell
              label="Not quantity tracked"
              value={summary.nonTrackedCount}
              className="text-sky-700"
            />
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
            <div>
              <h2 className="font-semibold">Product inventory report</h2>
              <p className="text-sm text-muted-foreground">
                Values update automatically whenever a product is changed.
              </p>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <div>Last product update</div>
              <div className="mt-0.5 font-medium text-foreground">
                {summary.updatedAt ? formatDateTime(summary.updatedAt) : "No product updates yet"}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Stock mode</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="text-right">Low at</TableHead>
                  <TableHead className="text-right">Unit price</TableHead>
                  <TableHead className="text-right">Stock value</TableHead>
                  <TableHead>Stock health</TableHead>
                  <TableHead>Product status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={10} className="h-32 text-center text-muted-foreground">
                      Loading product inventory report...
                    </TableCell>
                  </TableRow>
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="h-32 text-center text-muted-foreground">
                      No products are currently stored in the database.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((product) => (
                    <TableRow key={product.id}>
                      <TableCell className="font-mono text-xs">{product.sku}</TableCell>
                      <TableCell className="min-w-64 font-medium">{product.name}</TableCell>
                      <TableCell className="min-w-52 text-sm text-muted-foreground">
                        {product.category}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{product.stockMode}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {product.stockMode === "Tracked" ? product.stockQuantity : "N/A"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {product.stockMode === "Tracked" ? product.lowStockThreshold : "N/A"}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(product.price)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {product.stockMode === "Tracked"
                          ? formatCurrency(product.inventoryValue)
                          : "N/A"}
                      </TableCell>
                      <TableCell>
                        <Badge className={stockHealthClass(product)}>
                          {stockHealthLabel(product)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={product.status === "Active" ? "secondary" : "outline"}>
                          {product.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}

function ReportMetric({
  label,
  value,
  detail,
  icon,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  tone?: "default" | "warning" | "positive";
}) {
  const toneClass =
    tone === "warning"
      ? "bg-amber-50 text-amber-700"
      : tone === "positive"
        ? "bg-emerald-50 text-emerald-700"
        : "bg-primary/10 text-primary";

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight">{value}</div>
          <div className="mt-1 text-xs text-muted-foreground">{detail}</div>
        </div>
        <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${toneClass}`}>
          {icon}
        </div>
      </div>
    </Card>
  );
}

function HealthCell({
  label,
  value,
  className,
}: {
  label: string;
  value: number;
  className: string;
}) {
  return (
    <div className="bg-card px-5 py-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${className}`}>{value}</div>
    </div>
  );
}

function stockHealthLabel(product: StockRow) {
  if (product.stockMode === "Unlimited") return "Unlimited";
  if (product.stockMode === "On request") return "On request";
  if (product.stockState === "out") return "Out of stock";
  if (product.stockState === "low") return "Low stock";
  return "Healthy";
}

function stockHealthClass(product: StockRow) {
  if (product.stockMode === "Unlimited") return "bg-sky-100 text-sky-700 hover:bg-sky-100";
  if (product.stockMode === "On request") return "bg-slate-100 text-slate-700 hover:bg-slate-100";
  if (product.stockState === "out") return "bg-red-100 text-red-700 hover:bg-red-100";
  if (product.stockState === "low") return "bg-amber-100 text-amber-700 hover:bg-amber-100";
  return "bg-emerald-100 text-emerald-700 hover:bg-emerald-100";
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
