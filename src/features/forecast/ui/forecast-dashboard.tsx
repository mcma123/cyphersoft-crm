import { SalespersonPicker } from "@/components/salesperson-picker";
import { useState, type DragEvent, type ReactNode } from "react";
import { useQuery } from "convex/react";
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
  ChevronLeft,
  ChevronRight,
  GripVertical,
  LayoutDashboard,
  ListFilter,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  FORECAST_WIDGET_CATALOG,
  FORECAST_WIDGET_KEYS,
  VISUALIZATION_LABELS,
  type ForecastWidgetKey,
  type ForecastWidgetPreference,
} from "../domain/forecast-dashboard";
import {
  forecastChartTooltipLabel,
  formatForecastChartCategory,
} from "../domain/forecast";
import { useForecastDashboard, type ForecastDashboardController } from "./use-forecast-dashboard";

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

type DashboardOverview = NonNullable<ForecastDashboardController["overview"]>;
type ChartPoint = {
  name: string;
  value: number;
  count?: number;
  paid?: number;
  outstanding?: number;
  leads?: number;
  demos?: number;
  open?: number;
  won?: number;
};

type DrilldownState = {
  key: "leads_by_source" | "email_health" | "invoices_by_account";
  title: string;
  groups: string[];
  // The dashboard's Salesperson filter, applied to the drill-down too.
  salespersonUserId?: string | null;
};

export function ForecastDashboard({ active }: { active: boolean }) {
  const dashboard = useForecastDashboard(active);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draggedKey, setDraggedKey] = useState<ForecastWidgetKey | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);

  if (!active) return null;

  if (dashboard.isLoading || !dashboard.overview) {
    return (
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="h-72 animate-pulse bg-muted/40 md:col-span-2" />
        <Card className="h-80 animate-pulse bg-muted/40" />
        <Card className="h-80 animate-pulse bg-muted/40" />
      </div>
    );
  }

  const overview = dashboard.overview;

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">Forecast analytics</h2>
              <Badge variant="outline">
                {dashboard.salespersonUserId
                  ? `${dashboard.salespeople.find((person) => person.id === dashboard.salespersonUserId)?.name ?? "Salesperson"}'s records`
                  : overview.viewer.scope === "organization"
                    ? "Organization view"
                    : "My records"}
              </Badge>
              {dashboard.isRefreshing ? <span className="text-xs text-muted-foreground">Updating…</span> : null}
            </div>
            <p className="text-sm text-muted-foreground">
              Live lifecycle, lead, demo, invoice, and email-delivery insights.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dashboard.salespeople.length ? (
              <SalespersonPicker
                salespeople={dashboard.salespeople}
                value={dashboard.salespersonUserId}
                onChange={dashboard.setSalespersonUserId}
              />
            ) : null}
            <Button variant="outline" onClick={() => setCustomizeOpen(true)}>
              <Settings2 className="mr-2 h-4 w-4" /> Customize dashboard
            </Button>
          </div>
        </div>

        {dashboard.widgets.length ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
            {dashboard.widgets.map((widget) => (
              <DashboardWidget
                key={widget.key}
                widget={widget}
                overview={overview}
                onDragStart={(event) => {
                  setDraggedKey(widget.key);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", widget.key);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const source =
                    draggedKey ?? (event.dataTransfer.getData("text/plain") as ForecastWidgetKey);
                  if (source) dashboard.reorderWidget(source, widget.key);
                  setDraggedKey(null);
                }}
                onOpenRecords={(state) => setDrilldown({ ...state, salespersonUserId: dashboard.salespersonUserId })}
              />
            ))}
          </div>
        ) : (
          <Card className="border-dashed p-10 text-center">
            <LayoutDashboard className="mx-auto h-8 w-8 text-muted-foreground" />
            <h3 className="mt-3 font-semibold">Your Forecast dashboard is empty</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Add widgets from the approved catalog to build your view.
            </p>
            <Button className="mt-4" onClick={() => setCustomizeOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Add widgets
            </Button>
          </Card>
        )}

        <div className="text-right text-xs text-muted-foreground">
          Updated {formatDateTime(overview.generatedAt)} · {overview.timeZone}
        </div>
      </div>

      <CustomizeDashboardSheet
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        dashboard={dashboard}
      />
      {drilldown ? (
        <DashboardRecordsSheet state={drilldown} onClose={() => setDrilldown(null)} />
      ) : null}
    </>
  );
}

function DashboardWidget({
  widget,
  overview,
  onDragStart,
  onDrop,
  onOpenRecords,
}: {
  widget: ForecastWidgetPreference;
  overview: DashboardOverview;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onOpenRecords: (state: DrilldownState) => void;
}) {
  const catalog = FORECAST_WIDGET_CATALOG[widget.key];
  const points = getWidgetData(overview, widget.key);
  const drilldownKey = catalog.drilldown;
  const className =
    widget.size === "full"
      ? "lg:col-span-2 xl:col-span-4"
      : widget.size === "medium"
        ? "xl:col-span-2"
        : "xl:col-span-1";

  return (
    <Card
      className={`${className} min-w-0 overflow-hidden`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 pb-2">
        <div className="min-w-0">
          <CardTitle className="text-sm">{catalog.title}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">{catalog.description}</p>
        </div>
        <GripVertical
          className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground"
          aria-label="Drag widget"
        />
      </CardHeader>
      <CardContent>
        <WidgetVisualization
          widget={widget}
          points={points}
          overview={overview}
          emptyMessage={`No data is available for ${catalog.title.toLowerCase()}.`}
        />
        {drilldownKey ? (
          <div className="mt-3 flex justify-end border-t pt-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                onOpenRecords({
                  key: drilldownKey,
                  title: catalog.title,
                  groups: points.map((point) => point.name),
                })
              }
            >
              <ListFilter className="mr-2 h-4 w-4" /> View records
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function WidgetVisualization({
  widget,
  points,
  overview,
  emptyMessage,
}: {
  widget: ForecastWidgetPreference;
  points: ChartPoint[];
  overview: DashboardOverview;
  emptyMessage: string;
}) {
  if (!points.length || points.every((point) => point.value === 0)) {
    return (
      <div className="flex h-60 items-center justify-center text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  if (widget.visualization === "funnel") return <LifecycleFunnel points={overview.funnel} />;
  if (widget.visualization === "kpi") return <KpiGrid points={points} />;
  if (widget.visualization === "table") {
    return <WidgetTable points={points} currency={isCurrencyWidget(widget.key)} />;
  }
  if (widget.visualization === "pie" || widget.visualization === "donut") {
    return <PieVisualization points={points} donut={widget.visualization === "donut"} />;
  }
  if (widget.visualization === "line" || widget.visualization === "area") {
    return (
      <TrendVisualization
        points={points}
        area={widget.visualization === "area"}
        currency={isCurrencyWidget(widget.key)}
      />
    );
  }
  return (
    <BarVisualization
      points={points}
      horizontal={widget.visualization === "horizontal_bar"}
      stacked={widget.visualization === "stacked_bar"}
      currency={isCurrencyWidget(widget.key)}
      widgetKey={widget.key}
    />
  );
}

function LifecycleFunnel({ points }: { points: ChartPoint[] }) {
  const main = points.slice(0, 5);
  const outcomes = points.slice(5);
  const max = Math.max(...main.map((point) => point.value), 1);
  return (
    <div className="space-y-2 py-2">
      {main.map((point, index) => {
        const width = Math.max(48, 100 - index * 10);
        return (
          <div
            key={point.name}
            className="mx-auto flex min-h-12 items-center justify-between rounded-md bg-gradient-to-r from-primary to-primary/70 px-4 text-primary-foreground shadow-sm"
            style={{ width: `${width}%`, opacity: 0.72 + (point.value / max) * 0.28 }}
          >
            <span className="text-sm font-medium">{point.name}</span>
            <span className="text-xl font-bold">{point.value}</span>
          </div>
        );
      })}
      <div className="mx-auto grid max-w-xl grid-cols-2 gap-3 pt-2">
        {outcomes.map((point) => (
          <div
            key={point.name}
            className={`rounded-lg border p-3 text-center ${point.name === "Closed won" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}
          >
            <div className="text-xs font-medium uppercase tracking-wide">{point.name}</div>
            <div className="mt-1 text-2xl font-bold">{point.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function KpiGrid({ points }: { points: ChartPoint[] }) {
  return (
    <div className={`grid gap-3 py-2 ${points.length > 1 ? "sm:grid-cols-3" : "grid-cols-1"}`}>
      {points.map((point) => (
        <div key={point.name} className="rounded-lg border bg-muted/20 p-4">
          <div className="text-xs font-medium text-muted-foreground">{point.name}</div>
          <div className="mt-2 text-3xl font-semibold tracking-tight">{point.value}</div>
        </div>
      ))}
    </div>
  );
}

function PieVisualization({ points, donut }: { points: ChartPoint[]; donut: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <PieChart>
        <Pie
          data={points}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="45%"
          outerRadius={85}
          innerRadius={donut ? 48 : 0}
          paddingAngle={2}
        >
          {points.map((point, index) => (
            <Cell key={point.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip />
        <Legend verticalAlign="bottom" height={44} />
      </PieChart>
    </ResponsiveContainer>
  );
}

function TrendVisualization({
  points,
  area,
  currency,
}: {
  points: ChartPoint[];
  area: boolean;
  currency: boolean;
}) {
  const Chart = area ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <Chart data={points} margin={{ top: 10, right: 16, bottom: 8, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="name" fontSize={11} />
        <YAxis fontSize={11} tickFormatter={currency ? formatCompactCurrency : undefined} />
        <Tooltip />
        {area ? (
          <Area
            type="monotone"
            dataKey="value"
            fill="#0F2A4D"
            fillOpacity={0.18}
            stroke="#0F2A4D"
          />
        ) : (
          <Line type="monotone" dataKey="value" stroke="#0F2A4D" strokeWidth={2} dot />
        )}
      </Chart>
    </ResponsiveContainer>
  );
}

function BarVisualization({
  points,
  horizontal,
  stacked,
  currency,
  widgetKey,
}: {
  points: ChartPoint[];
  horizontal: boolean;
  stacked: boolean;
  currency: boolean;
  widgetKey: ForecastWidgetKey;
}) {
  const chartPoints = points.slice(0, 12).map((point) => ({
    ...point,
    displayName: formatForecastChartCategory(widgetKey, point.name),
  }));
  const hasLongCategory = chartPoints.some((point) => point.displayName.length > 12);
  const rotateCategoryLabels = !horizontal && (chartPoints.length > 4 || hasLongCategory);
  const height = horizontal ? Math.max(260, Math.min(chartPoints.length, 10) * 38) : 280;
  const categoryAxisHeight = rotateCategoryLabels ? 66 : 42;
  const horizontalCategoryWidth = Math.min(
    180,
    Math.max(110, Math.max(...chartPoints.map((point) => point.displayName.length), 0) * 7),
  );
  const series =
    widgetKey === "invoices_by_account"
      ? [
          { key: "paid", name: "Paid", color: "#0f9f6e" },
          { key: "outstanding", name: "Outstanding", color: "#f59e0b" },
        ]
      : widgetKey === "owner_performance"
        ? [
            { key: "won", name: "Won", color: "#0f9f6e" },
            { key: "open", name: "Open", color: "#2563eb" },
          ]
        : null;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={chartPoints}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={{ top: 10, right: 18, bottom: rotateCategoryLabels ? 12 : 2, left: 4 }}
        accessibilityLayer
      >
        <CartesianGrid strokeDasharray="3 3" />
        {horizontal ? (
          <>
            <XAxis
              type="number"
              fontSize={11}
              tickFormatter={currency ? formatCompactCurrency : undefined}
            />
            <YAxis
              type="category"
              dataKey="displayName"
              width={horizontalCategoryWidth}
              interval={0}
              tick={{ fill: "#4b5563", fontSize: 11 }}
              tickMargin={8}
            />
          </>
        ) : (
          <>
            <XAxis
              dataKey="displayName"
              interval={0}
              height={categoryAxisHeight}
              angle={rotateCategoryLabels ? -22 : 0}
              textAnchor={rotateCategoryLabels ? "end" : "middle"}
              tick={{ fill: "#4b5563", fontSize: 11 }}
              tickMargin={10}
            />
            <YAxis fontSize={11} tickFormatter={currency ? formatCompactCurrency : undefined} />
          </>
        )}
        <Tooltip
          labelFormatter={(label, payload) =>
            forecastChartTooltipLabel(
              widgetKey,
              label,
              payload[0]?.payload?.displayName as string | number | undefined,
            )
          }
          formatter={(value, name) => [
            currency ? formatZar(Number(value)) : Number(value).toLocaleString("en-ZA"),
            String(name),
          ]}
        />
        {series && stacked ? (
          series.map((item) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              name={item.name}
              stackId="total"
              fill={item.color}
            />
          ))
        ) : (
          <Bar
            dataKey="value"
            name={currency ? "Value" : "Records"}
            fill="#0F2A4D"
            radius={[4, 4, 0, 0]}
          />
        )}
        {series && stacked ? <Legend /> : null}
      </BarChart>
    </ResponsiveContainer>
  );
}

function WidgetTable({ points, currency }: { points: ChartPoint[]; currency: boolean }) {
  const total = points.reduce((sum, point) => sum + (point.count ?? point.value), 0);
  return (
    <div className="max-h-72 overflow-auto rounded-md border">
      <div className="border-b bg-muted/30 px-3 py-2 text-xs font-medium">
        Total records: {total}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Group</TableHead>
            <TableHead className="text-right">Records</TableHead>
            {currency ? <TableHead className="text-right">Value</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {points.map((point) => (
            <TableRow key={point.name}>
              <TableCell className="font-medium">{point.name}</TableCell>
              <TableCell className="text-right">{point.count ?? point.value}</TableCell>
              {currency ? (
                <TableCell className="text-right">{formatZar(point.value)}</TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function CustomizeDashboardSheet({
  open,
  onOpenChange,
  dashboard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dashboard: ForecastDashboardController;
}) {
  const activeKeys = new Set(dashboard.widgets.map((widget) => widget.key));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Customize Forecast dashboard</SheetTitle>
          <SheetDescription>
            Choose widgets, chart styles, sizes, and order. Changes follow your account across
            devices.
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
              const catalog = FORECAST_WIDGET_CATALOG[widget.key];
              return (
                <Card key={widget.key} className="p-3">
                  <div className="flex items-start gap-2">
                    <GripVertical className="mt-2 h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{catalog.title}</div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <Select
                          value={widget.visualization}
                          onValueChange={(visualization) =>
                            dashboard.updateWidget(widget.key, {
                              visualization:
                                visualization as ForecastWidgetPreference["visualization"],
                            })
                          }
                        >
                          <SelectTrigger aria-label={`Visualization for ${catalog.title}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {catalog.visualizations.map((visualization) => (
                              <SelectItem key={visualization} value={visualization}>
                                {VISUALIZATION_LABELS[visualization]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select
                          value={widget.size}
                          onValueChange={(size) =>
                            dashboard.updateWidget(widget.key, {
                              size: size as ForecastWidgetPreference["size"],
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
            {FORECAST_WIDGET_KEYS.filter((key) => !activeKeys.has(key)).map((key) => {
              const catalog = FORECAST_WIDGET_CATALOG[key];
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
            {activeKeys.size === FORECAST_WIDGET_KEYS.length ? (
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

function DashboardRecordsSheet({ state, onClose }: { state: DrilldownState; onClose: () => void }) {
  const [group, setGroup] = useState("all");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [history, setHistory] = useState<Array<string | undefined>>([]);
  const result = useQuery(api.forecastDashboard.listDashboardRecords, {
    widgetKey: state.key,
    group: group === "all" ? undefined : group,
    cursor,
    ...(state.salespersonUserId ? { salespersonUserId: state.salespersonUserId as never } : {}),
  });

  function changeGroup(next: string) {
    setGroup(next);
    setCursor(undefined);
    setHistory([]);
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-4xl">
        <SheetHeader>
          <SheetTitle>{state.title} records</SheetTitle>
          <SheetDescription>
            Grouped source data with a maximum of 30 records per page.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 p-4">
          <div className="max-w-xs">
            <Select value={group} onValueChange={changeGroup}>
              <SelectTrigger aria-label="Filter record group">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                {state.groups.map((item) => (
                  <SelectItem key={item} value={item}>
                    {item}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Group</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Owner / email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                  {state.key === "invoices_by_account" ? <TableHead>Value</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result?.records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="font-medium">{record.group}</TableCell>
                    <TableCell>{record.primary}</TableCell>
                    <TableCell>{record.secondary}</TableCell>
                    <TableCell>{record.detail}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{record.status}</Badge>
                    </TableCell>
                    <TableCell>{formatDate(record.date)}</TableCell>
                    {state.key === "invoices_by_account" ? (
                      <TableCell>
                        {record.amount === null ? "—" : formatZar(record.amount)}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
                {result && !result.records.length ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      No records found for this group.
                    </TableCell>
                  </TableRow>
                ) : null}
                {!result ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                      Loading records…
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              disabled={!history.length}
              onClick={() => {
                const next = [...history];
                setCursor(next.pop());
                setHistory(next);
              }}
            >
              <ChevronLeft className="mr-2 h-4 w-4" /> Previous
            </Button>
            <span className="text-sm text-muted-foreground">Page {history.length + 1}</span>
            <Button
              variant="outline"
              disabled={!result || result.isDone || !result.continueCursor}
              onClick={() => {
                if (!result?.continueCursor) return;
                setHistory((current) => [...current, cursor]);
                setCursor(result.continueCursor ?? undefined);
              }}
            >
              Next <ChevronRight className="ml-2 h-4 w-4" />
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function getWidgetData(overview: DashboardOverview, key: ForecastWidgetKey): ChartPoint[] {
  switch (key) {
    case "lifecycle_funnel":
      return overview.funnel;
    case "lead_buckets":
      return overview.leadBuckets;
    case "completed_demos":
      return overview.completedDemos;
    case "email_health":
      return overview.emailHealth;
    case "invoices_by_account":
      return overview.invoicesByAccount;
    case "leads_by_source":
      return overview.leadsBySource;
    case "pipeline_probability":
      return overview.pipelineProbability;
    case "deals_stage_status":
      return overview.dealsStageStatus.stages;
    case "quote_status":
      return overview.quoteStatus;
    case "invoice_status":
      return overview.invoiceStatus;
    case "invoice_revenue_trend":
      return overview.invoiceRevenueTrend;
    case "demo_performance":
      return overview.demoPerformance.outcomes;
    case "owner_performance":
      return overview.ownerPerformance;
    case "lead_creation_trend":
      return overview.leadCreationTrend;
  }
}

function isCurrencyWidget(key: ForecastWidgetKey) {
  return key === "invoices_by_account" || key === "invoice_revenue_trend";
}

function formatZar(value: number) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCompactCurrency(value: number) {
  if (Math.abs(value) >= 1_000_000) return `R${(value / 1_000_000).toFixed(1)}m`;
  if (Math.abs(value) >= 1_000) return `R${Math.round(value / 1_000)}k`;
  return `R${Math.round(value)}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(date);
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
