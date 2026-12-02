import { SalespersonPicker } from "@/components/salesperson-picker";
import { MetaAdReport } from "./meta-ad-report";
import { useState, type DragEvent, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Database,
  Download,
  GripVertical,
  LayoutDashboard,
  Plus,
  RotateCcw,
  Settings2,
  Handshake,
  Presentation,
  Target,
  TrendingUp,
  Trash2,
  Trophy,
} from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency } from "@/core/utils/money";
import {
  REPORT_DATE_PRESETS,
  REPORT_DATE_PRESET_LABELS,
  REPORT_VISUALIZATION_LABELS,
  REPORT_WIDGET_CATALOG,
  REPORT_WIDGET_KEYS,
  type ReportDatePreset,
  type ReportWidgetKey,
  type ReportWidgetPreference,
} from "@/features/reports/domain/reports-dashboard";
import {
  useReportsOverview,
  type ReportsDashboardController,
} from "@/features/reports/ui/use-reports-overview";
import { useSession } from "@/lib/use-session";

const CHART_COLORS = [
  "#0F2A4D",
  "#2DD4BF",
  "#0F9488",
  "#f59e0b",
  "#8b5cf6",
  "#0891b2",
  "#db2777",
  "#64748b",
];
type ReportsOverview = NonNullable<ReportsDashboardController["overview"]>;

export function ReportsPage() {
  const { can, profileKey } = useSession();
  const canView = can("reports");
  // Meta ads ROI is for administrators only (reports.getMetaAdConversions refuses everyone else).
  const showMetaAds = profileKey === "admin";
  const canExport = can("reports", "export");
  const dashboard = useReportsOverview(canView);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draggedKey, setDraggedKey] = useState<ReportWidgetKey | null>(null);

  if (!canView) return <NoAccess moduleName="Reports" />;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
                <Badge variant="outline">Live data</Badge>
                {dashboard.overview ? (
                  <Badge variant="outline">
                    {dashboard.overview.viewerScope === "organization"
                      ? "Organization view"
                      : "My records"}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Custom pipeline, conversion, invoice, and product-sales analytics.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dashboard.overview ? (
              <div className="flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
                <Database className="h-3.5 w-3.5" />
                Source: {dashboard.overview.sourceTables.join(", ")}
              </div>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => setCustomizeOpen(true)}>
              <Settings2 className="mr-1.5 h-3.5 w-3.5" /> Customize
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" disabled={!canExport}>
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
          </div>
        </div>

        <DateRangeToolbar dashboard={dashboard} />

        {dashboard.isLoading || !dashboard.overview ? (
          dashboard.customRangeValid ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="h-32 animate-pulse bg-muted/40" />
              <Card className="h-32 animate-pulse bg-muted/40" />
              <Card className="h-80 animate-pulse bg-muted/40 md:col-span-2" />
            </div>
          ) : (
            <Card className="border-destructive/30 p-8 text-center text-sm text-destructive">
              Choose a valid start and end date. The start date cannot be after the end date.
            </Card>
          )
        ) : dashboard.widgets.length ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
            {dashboard.widgets.map((widget) => (
              <ReportWidget
                key={widget.key}
                widget={widget}
                overview={dashboard.overview!}
                onDragStart={(event) => {
                  setDraggedKey(widget.key);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", widget.key);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const source =
                    draggedKey ?? (event.dataTransfer.getData("text/plain") as ReportWidgetKey);
                  if (source) dashboard.reorderWidget(source, widget.key);
                  setDraggedKey(null);
                }}
              />
            ))}
          </div>
        ) : (
          <Card className="border-dashed p-10 text-center">
            <LayoutDashboard className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="mt-3 font-semibold">Your Reports dashboard is empty</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Add widgets from the approved catalog to build your report.
            </p>
            <Button className="mt-4" onClick={() => setCustomizeOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Add widgets
            </Button>
          </Card>
        )}

        {showMetaAds && dashboard.customRangeValid ? <MetaAdReport dashboard={dashboard} /> : null}

        {dashboard.overview ? (
          <div className="text-right text-xs text-muted-foreground">
            Updated {new Date(dashboard.overview.generatedAt).toLocaleString()} ·{" "}
            {dashboard.overview.timeZone}
          </div>
        ) : null}
      </div>
      <CustomizeReportsSheet
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        dashboard={dashboard}
      />
    </AppShell>
  );
}

function DateRangeToolbar({ dashboard }: { dashboard: ReportsDashboardController }) {
  return (
    <Card className="p-3">
      <div className="flex flex-wrap items-center gap-3">
        {dashboard.salespeople.length ? (
          <>
            <span className="text-sm font-medium">Salesperson</span>
            <SalespersonPicker
              salespeople={dashboard.salespeople}
              value={dashboard.salespersonUserId}
              onChange={dashboard.setSalespersonUserId}
            />
          </>
        ) : null}
        <span className="text-sm font-medium">Reporting period</span>
        <Select
          value={dashboard.datePreset}
          onValueChange={(value) => dashboard.setDatePreset(value as ReportDatePreset)}
        >
          <SelectTrigger className="w-[180px]" aria-label="Reporting period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {REPORT_DATE_PRESETS.map((preset) => (
              <SelectItem key={preset} value={preset}>
                {REPORT_DATE_PRESET_LABELS[preset]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {dashboard.datePreset === "custom" ? (
          <>
            <Input
              type="date"
              className="w-auto"
              aria-label="Report start date"
              value={dashboard.customStartDate}
              onChange={(event) =>
                dashboard.updateCustomRange(event.target.value, dashboard.customEndDate)
              }
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              className="w-auto"
              aria-label="Report end date"
              value={dashboard.customEndDate}
              onChange={(event) =>
                dashboard.updateCustomRange(dashboard.customStartDate, event.target.value)
              }
            />
          </>
        ) : null}
        {dashboard.overview?.dateRange.startDate ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {dashboard.overview.dateRange.startDate} to {dashboard.overview.dateRange.endDate}
          </span>
        ) : dashboard.overview ? (
          <span className="ml-auto text-xs text-muted-foreground">All available history</span>
        ) : null}
      </div>
    </Card>
  );
}

function ReportWidget({
  widget,
  overview,
  onDragStart,
  onDrop,
}: {
  widget: ReportWidgetPreference;
  overview: ReportsOverview;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}) {
  const catalog = REPORT_WIDGET_CATALOG[widget.key];
  const className =
    widget.size === "full"
      ? "md:col-span-2 xl:col-span-12"
      : widget.size === "medium"
        ? "xl:col-span-6"
        : "xl:col-span-3";
  return (
    <Card
      className={`${className} min-w-0 overflow-hidden`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm">{catalog.title}</CardTitle>
        <GripVertical
          className="h-4 w-4 cursor-grab text-muted-foreground"
          aria-label="Drag widget"
        />
      </CardHeader>
      <CardContent>
        <WidgetContent widget={widget} overview={overview} />
      </CardContent>
    </Card>
  );
}

function WidgetContent({
  widget,
  overview,
}: {
  widget: ReportWidgetPreference;
  overview: ReportsOverview;
}) {
  if (widget.visualization === "kpi")
    return <KpiContent widgetKey={widget.key} overview={overview} />;
  if (widget.key === "product_sales_breakdown")
    return <ProductSalesWidget overview={overview} visualization={widget.visualization} />;
  if (widget.key === "rep_performance")
    return <RepPerformanceWidget overview={overview} visualization={widget.visualization} />;
  if (widget.key === "conversion_funnel")
    return <ConversionWidget overview={overview} visualization={widget.visualization} />;
  return <RevenueWidget overview={overview} visualization={widget.visualization} />;
}

function KpiContent({
  widgetKey,
  overview,
}: {
  widgetKey: ReportWidgetKey;
  overview: ReportsOverview;
}) {
  const top = overview.summary.topPerformer;
  const content: Partial<
    Record<ReportWidgetKey, { value: string; detail: string; icon: ReactNode }>
  > = {
    invoice_revenue: {
      value: formatCurrency(overview.summary.invoiceRevenue),
      detail: "Non-cancelled invoices",
      icon: <TrendingUp className="h-4 w-4" />,
    },
    lead_conversion: {
      value: formatPercent(overview.summary.conversionRate),
      detail: `${overview.summary.wonDealCount} won from ${overview.summary.leadCount} leads`,
      icon: <Target className="h-4 w-4" />,
    },
    lead_demo_conversion: {
      value: formatPercent(overview.summary.leadToDemoRate),
      detail: `${overview.summary.leadsWithDemoCount} demos from ${overview.summary.leadCount} leads`,
      icon: <Presentation className="h-4 w-4" />,
    },
    demo_win_conversion: {
      value: formatPercent(overview.summary.demoToWinRate),
      detail: `${overview.summary.wonDemoCount} won from ${overview.summary.completedDemoCount} demos`,
      icon: <Handshake className="h-4 w-4" />,
    },
    open_pipeline: {
      value: String(overview.summary.openPipelineCount),
      detail: formatCurrency(overview.summary.openPipelineValue),
      icon: <BarChart3 className="h-4 w-4" />,
    },
    top_performer: {
      value: top?.rep ?? "No wins yet",
      detail: top ? `${top.closed} deals won` : "Closed deals will appear here",
      icon: <Trophy className="h-4 w-4" />,
    },
  };
  const item = content[widgetKey];
  if (!item) return null;
  return (
    <div className="flex min-h-20 items-start justify-between gap-3">
      <div>
        <div className="text-2xl font-semibold tracking-tight">{item.value}</div>
        <div className="mt-1 text-xs text-muted-foreground">{item.detail}</div>
      </div>
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
        {item.icon}
      </div>
    </div>
  );
}

function RevenueWidget({
  overview,
  visualization,
}: {
  overview: ReportsOverview;
  visualization: ReportWidgetPreference["visualization"];
}) {
  const data = overview.revenueTrend;
  if (!data.some((item) => item.revenue > 0))
    return <EmptyChart message="No invoice revenue exists in this period." />;
  if (visualization === "table") {
    return (
      <SimpleTable
        headers={["Month", "Revenue"]}
        rows={data.map((item) => [item.month, formatCurrency(item.revenue)])}
      />
    );
  }
  return (
    <ResponsiveContainer width="100%" height={260}>
      {visualization === "line" ? (
        <LineChart data={data}>
          <ChartAxes dataKey="month" currency />
          <Line type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2} />
        </LineChart>
      ) : visualization === "bar" ? (
        <BarChart data={data}>
          <ChartAxes dataKey="month" currency />
          <Bar dataKey="revenue" fill="var(--primary)" radius={[4, 4, 0, 0]} />
        </BarChart>
      ) : (
        <AreaChart data={data}>
          <ChartAxes dataKey="month" currency />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke="var(--primary)"
            fill="var(--primary)"
            fillOpacity={0.2}
          />
        </AreaChart>
      )}
    </ResponsiveContainer>
  );
}

function ConversionWidget({
  overview,
  visualization,
}: {
  overview: ReportsOverview;
  visualization: ReportWidgetPreference["visualization"];
}) {
  const data = overview.conversionFunnel;
  if (!data.some((item) => item.count > 0))
    return <EmptyChart message="No lead or deal records exist in this period." />;
  if (visualization === "table")
    return (
      <SimpleTable
        headers={["Stage", "Records"]}
        rows={data.map((item) => [item.stage, item.count])}
      />
    );
  const horizontal = visualization === "horizontal_bar";
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"}>
        <CartesianGrid strokeDasharray="3 3" />
        {horizontal ? (
          <>
            <XAxis type="number" fontSize={12} />
            <YAxis type="category" dataKey="stage" width={90} fontSize={12} />
          </>
        ) : (
          <>
            <XAxis dataKey="stage" fontSize={12} />
            <YAxis fontSize={12} />
          </>
        )}
        <Tooltip />
        <Bar
          dataKey="count"
          fill="var(--primary)"
          radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function RepPerformanceWidget({
  overview,
  visualization,
}: {
  overview: ReportsOverview;
  visualization: ReportWidgetPreference["visualization"];
}) {
  const data = overview.repPerformance;
  if (!data.length) return <EmptyChart message="No deal performance exists in this period." />;
  if (visualization === "table") {
    return (
      <SimpleTable
        headers={["Salesperson", "Won", "Open", "Won value"]}
        rows={data.map((item) => [
          item.rep,
          item.closed,
          item.pipeline,
          formatCurrency(item.wonRevenue),
        ])}
      />
    );
  }
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="rep" fontSize={12} />
        <YAxis fontSize={12} />
        <Tooltip />
        <Legend />
        <Bar
          dataKey="closed"
          name="Closed deals"
          stackId={visualization === "stacked_bar" ? "deals" : undefined}
          fill="var(--primary)"
          radius={[4, 4, 0, 0]}
        />
        <Bar
          dataKey="pipeline"
          name="Open deals"
          stackId={visualization === "stacked_bar" ? "deals" : undefined}
          fill="var(--chart-4)"
          radius={[4, 4, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function ProductSalesWidget({
  overview,
  visualization,
}: {
  overview: ReportsOverview;
  visualization: ReportWidgetPreference["visualization"];
}) {
  const allProducts = overview.productSales;
  if (!allProducts.length)
    return <EmptyChart message="No paid invoice product sales exist in this period." />;
  if (visualization === "table") {
    return (
      <div>
        <p className="mb-3 text-xs text-muted-foreground">
          Revenue excludes VAT and invoice-level fees or discounts.
        </p>
        <SimpleTable
          headers={["Product", "Revenue", "Units", "Invoices", "Share"]}
          rows={allProducts.map((item) => [
            item.productName,
            formatCurrency(item.revenue),
            item.units,
            item.invoiceCount,
            formatPercent(item.share),
          ])}
        />
      </div>
    );
  }
  const data = allProducts.slice(0, 10);
  if (visualization === "pie" || visualization === "donut") {
    return (
      <div>
        <p className="mb-2 text-xs text-muted-foreground">
          Top 10 products · paid pre-tax line revenue
        </p>
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie
              data={data}
              dataKey="revenue"
              nameKey="productName"
              innerRadius={visualization === "donut" ? 70 : 0}
              outerRadius={110}
            >
              {data.map((item, index) => (
                <Cell key={item.productId} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={formatProductTooltipValue} />
            <Legend />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }
  const horizontal = visualization === "horizontal_bar";
  return (
    <div>
      <p className="mb-2 text-xs text-muted-foreground">
        Top 10 products · paid pre-tax line revenue. Hover for revenue; use Table for units and
        invoice counts.
      </p>
      <ResponsiveContainer width="100%" height={Math.max(300, data.length * 38)}>
        <BarChart
          data={data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={horizontal ? { left: 24 } : undefined}
        >
          <CartesianGrid strokeDasharray="3 3" />
          {horizontal ? (
            <>
              <XAxis type="number" tickFormatter={formatCompactCurrency} />
              <YAxis type="category" dataKey="productName" width={150} fontSize={11} />
            </>
          ) : (
            <>
              <XAxis dataKey="productName" fontSize={11} />
              <YAxis tickFormatter={formatCompactCurrency} />
            </>
          )}
          <Tooltip formatter={formatProductTooltipValue} />
          <Bar
            dataKey="revenue"
            name="Product revenue"
            fill="var(--primary)"
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartAxes({ dataKey, currency }: { dataKey: string; currency?: boolean }) {
  return (
    <>
      <CartesianGrid strokeDasharray="3 3" />
      <XAxis dataKey={dataKey} fontSize={12} />
      <YAxis fontSize={12} tickFormatter={currency ? formatCompactCurrency : undefined} />
      <Tooltip formatter={currency ? (value) => formatCurrency(Number(value)) : undefined} />
    </>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-[240px] items-center justify-center text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}

function SimpleTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: Array<Array<string | number>>;
}) {
  return (
    <div className="max-h-96 overflow-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {headers.map((header) => (
              <TableHead key={header}>{header}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, rowIndex) => (
            <TableRow key={`${row[0]}-${rowIndex}`}>
              {row.map((cell, index) => (
                <TableCell
                  key={`${headers[index]}-${index}`}
                  className={index === 0 ? "font-medium" : "text-right"}
                >
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function CustomizeReportsSheet({
  open,
  onOpenChange,
  dashboard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dashboard: ReportsDashboardController;
}) {
  const activeKeys = new Set(dashboard.widgets.map((widget) => widget.key));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Customize Reports</SheetTitle>
          <SheetDescription>
            Choose widgets, chart styles, sizes, and order. Layout changes follow your account
            across devices.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-6 p-4">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Your widgets</h3>
              <Button variant="ghost" size="sm" onClick={dashboard.resetWidgets}>
                <RotateCcw className="mr-2 h-4 w-4" /> Reset
              </Button>
            </div>
            {dashboard.widgets.map((widget, index) => {
              const catalog = REPORT_WIDGET_CATALOG[widget.key];
              return (
                <Card key={widget.key} className="p-3">
                  <div className="flex items-start gap-2">
                    <GripVertical className="mt-2 h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{catalog.title}</div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <Select
                          value={widget.visualization}
                          onValueChange={(value) =>
                            dashboard.updateWidget(widget.key, {
                              visualization: value as ReportWidgetPreference["visualization"],
                            })
                          }
                        >
                          <SelectTrigger aria-label={`Visualization for ${catalog.title}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {catalog.visualizations.map((visualization) => (
                              <SelectItem key={visualization} value={visualization}>
                                {REPORT_VISUALIZATION_LABELS[visualization]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select
                          value={widget.size}
                          onValueChange={(value) =>
                            dashboard.updateWidget(widget.key, {
                              size: value as ReportWidgetPreference["size"],
                            })
                          }
                        >
                          <SelectTrigger aria-label={`Size for ${catalog.title}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="small">Small</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="full">Full width</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={index === 0}
                        onClick={() => dashboard.moveWidget(widget.key, -1)}
                        aria-label={`Move ${catalog.title} up`}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={index === dashboard.widgets.length - 1}
                        onClick={() => dashboard.moveWidget(widget.key, 1)}
                        aria-label={`Move ${catalog.title} down`}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => dashboard.removeWidget(widget.key)}
                        aria-label={`Remove ${catalog.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </section>
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Widget catalog</h3>
            {REPORT_WIDGET_KEYS.filter((key) => !activeKeys.has(key)).map((key) => {
              const catalog = REPORT_WIDGET_CATALOG[key];
              return (
                <div
                  key={key}
                  className="flex items-start justify-between gap-3 rounded-lg border p-3"
                >
                  <div>
                    <div className="text-sm font-medium">{catalog.title}</div>
                    <div className="mt-1 text-xs text-muted-foreground">{catalog.description}</div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => dashboard.addWidget(key)}>
                    <Plus className="mr-1 h-4 w-4" /> Add
                  </Button>
                </div>
              );
            })}
            {activeKeys.size === REPORT_WIDGET_KEYS.length ? (
              <p className="text-sm text-muted-foreground">
                All available widgets are on your dashboard.
              </p>
            ) : null}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function formatProductTooltipValue(
  value: unknown,
  _name: unknown,
  entry: { payload?: { units?: number; invoiceCount?: number } },
) {
  const units = entry.payload?.units ?? 0;
  const invoices = entry.payload?.invoiceCount ?? 0;
  return [`${formatCurrency(Number(value))} · ${units} units · ${invoices} invoices`, "Revenue"];
}

function formatCompactCurrency(value: number) {
  if (value === 0) return "R0";
  if (Math.abs(value) >= 1_000_000) return `R${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `R${Math.round(value / 1_000)}k`;
  return `R${Math.round(value)}`;
}
