import { AlertTriangle, CheckCircle2, Inbox, Mail, Percent, XCircle } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import type { EmailLogKind, EmailReport } from "../../../../convex/emailLog.lib";

// Sent/failed and the categorical kind colors were checked with the dataviz palette validator in both
// modes (CVD separation >= 8 except the light sent/failed pair, which also relies on stack order + legend).
const STATUS_CONFIG = {
  sent: { label: "Sent", theme: { light: "#0f8a5f", dark: "#008300" } },
  failed: { label: "Failed", theme: { light: "#e0262d", dark: "#e66767" } },
} satisfies ChartConfig;

const RATE_CONFIG = {
  successRate: { label: "Success rate", theme: { light: "#2a78d6", dark: "#3987e5" } },
} satisfies ChartConfig;

// Color follows the email type, never its rank. Rare types beyond the eight slots fold into "Other".
const KIND_COLORS: Partial<Record<EmailLogKind, { light: string; dark: string }>> = {
  bulk: { light: "#2a78d6", dark: "#3987e5" },
  lead: { light: "#eb6834", dark: "#d95926" },
  deal: { light: "#1baf7a", dark: "#199e70" },
  contact: { light: "#eda100", dark: "#c98500" },
  organization: { light: "#e87ba4", dark: "#d55181" },
  quote: { light: "#008300", dark: "#008300" },
  invoice: { light: "#6250d6", dark: "#9085e9" },
  demo_confirmation: { light: "#e34948", dark: "#e66767" },
};
const OTHER_COLOR = { light: "#8b8a86", dark: "#8f8e88" };
const MAX_DONUT_SLICES = 6;
const MAX_SENDER_BARS = 10;

const numberFormat = new Intl.NumberFormat();

function ChartCard({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
        {description ? <CardDescription className="text-xs">{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function EmptyChart({ message, height = 240 }: { message: string; height?: number }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 text-center" style={{ height }}>
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="max-w-xs text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

function KpiCard({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon: ReactNode }) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 truncate text-2xl font-semibold tabular-nums" title={value}>
            {value}
          </p>
          {hint ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={hint}>
              {hint}
            </p>
          ) : null}
        </div>
        <div className="text-muted-foreground">{icon}</div>
      </CardContent>
    </Card>
  );
}

export function EmailReportKpis({ report }: { report: EmailReport }) {
  const { totals } = report;
  const topFailure = report.byFailureCategory[0];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <KpiCard label="Total emails" value={numberFormat.format(totals.total)} icon={<Mail className="h-4 w-4" />} />
      <KpiCard
        label="Sent"
        value={numberFormat.format(totals.sent)}
        icon={<CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
      />
      <KpiCard
        label="Failed"
        value={numberFormat.format(totals.failed)}
        icon={<XCircle className="h-4 w-4 text-destructive" />}
      />
      <KpiCard
        label="Success rate"
        value={totals.successRate === null ? "—" : `${totals.successRate}%`}
        icon={<Percent className="h-4 w-4" />}
      />
      <KpiCard
        label="Most common failure"
        value={topFailure ? topFailure.label : "None"}
        hint={topFailure ? `${numberFormat.format(topFailure.count)} failed email${topFailure.count === 1 ? "" : "s"}` : "No failures in range"}
        icon={<AlertTriangle className="h-4 w-4" />}
      />
    </div>
  );
}

export function EmailReportKpisSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-[92px] w-full" />
      ))}
    </div>
  );
}

function VolumeChart({ report }: { report: EmailReport }) {
  if (report.totals.total === 0) return <EmptyChart message="No emails were sent or attempted in this range." height={300} />;
  return (
    <ChartContainer config={STATUS_CONFIG} className="aspect-auto h-[300px] w-full">
      <BarChart data={report.series} margin={{ left: -12, right: 8, top: 8 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} fontSize={11} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={44} fontSize={11} />
        <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="sent" stackId="volume" fill="var(--color-sent)" stroke="var(--card)" strokeWidth={1} maxBarSize={48} />
        <Bar
          dataKey="failed"
          stackId="volume"
          fill="var(--color-failed)"
          stroke="var(--card)"
          strokeWidth={1}
          radius={[4, 4, 0, 0]}
          maxBarSize={48}
        />
      </BarChart>
    </ChartContainer>
  );
}

function SuccessRateChart({ report }: { report: EmailReport }) {
  if (report.totals.total === 0) return <EmptyChart message="Success rate appears once emails are sent." />;
  return (
    <ChartContainer config={RATE_CONFIG} className="aspect-auto h-[240px] w-full">
      <LineChart data={report.series} margin={{ left: -12, right: 12, top: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} fontSize={11} />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickFormatter={(value: number) => `${value}%`}
          tickLine={false}
          axisLine={false}
          width={44}
          fontSize={11}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(value, _name, item) => {
                const total = (item.payload as { total?: number }).total ?? 0;
                return (
                  <span className="flex w-full justify-between gap-3">
                    <span className="text-muted-foreground">Success rate</span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {value}% of {numberFormat.format(total)}
                    </span>
                  </span>
                );
              }}
            />
          }
        />
        <Line
          dataKey="successRate"
          type="monotone"
          stroke="var(--color-successRate)"
          strokeWidth={2}
          dot={report.series.length <= 31 ? { r: 3 } : false}
          activeDot={{ r: 5 }}
          connectNulls={false}
        />
      </LineChart>
    </ChartContainer>
  );
}

function KindDonut({ report }: { report: EmailReport }) {
  const legendId = useId().replace(/:/g, "");
  if (report.byKind.length === 0) return <EmptyChart message="No emails by type in this range." />;
  const colored = report.byKind.filter((entry) => KIND_COLORS[entry.kind]);
  const shown = colored.slice(0, MAX_DONUT_SLICES - 1);
  const shownKinds = new Set(shown.map((entry) => entry.kind));
  const otherTotal = report.byKind.filter((entry) => !shownKinds.has(entry.kind)).reduce((sum, entry) => sum + entry.total, 0);
  const slices = [
    ...shown.map((entry) => ({ key: entry.kind as string, label: entry.label, total: entry.total })),
    ...(otherTotal ? [{ key: "other", label: "Other", total: otherTotal }] : []),
  ];
  const config: ChartConfig = Object.fromEntries(
    slices.map((slice) => [
      slice.key,
      { label: slice.label, theme: KIND_COLORS[slice.key as EmailLogKind] ?? OTHER_COLOR },
    ]),
  );
  const total = report.totals.total;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row" data-kind-legend={legendId}>
      <ChartContainer config={config} className="aspect-square h-[200px] shrink-0">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent nameKey="key" hideLabel />} />
          <Pie
            data={slices}
            dataKey="total"
            nameKey="key"
            innerRadius={56}
            outerRadius={90}
            paddingAngle={slices.length > 1 ? 2 : 0}
            stroke="var(--card)"
            strokeWidth={2}
          >
            {slices.map((slice) => (
              <Cell key={slice.key} fill={`var(--color-${slice.key})`} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <ul className="w-full min-w-0 space-y-1.5 text-sm">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ background: `var(--kind-swatch-${slice.key})` }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{slice.label}</span>
            <span className="tabular-nums text-muted-foreground">
              {numberFormat.format(slice.total)} · {total ? Math.round((slice.total / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
      <style>{kindSwatchCss(legendId, slices.map((slice) => slice.key))}</style>
    </div>
  );
}

// Legend swatches live outside the ChartContainer, so they get their own light/dark variables.
function kindSwatchCss(legendId: string, keys: string[]) {
  const vars = (mode: "light" | "dark") =>
    keys.map((key) => `--kind-swatch-${key}: ${(KIND_COLORS[key as EmailLogKind] ?? OTHER_COLOR)[mode]};`).join(" ");
  const selector = `[data-kind-legend="${legendId}"]`;
  return `${selector} { ${vars("light")} } .dark ${selector} { ${vars("dark")} }`;
}

function FailureReasonsChart({ report }: { report: EmailReport }) {
  if (report.byFailureCategory.length === 0) return <EmptyChart message="No failed emails in this range." />;
  const height = Math.max(160, report.byFailureCategory.length * 36 + 24);
  return (
    <ChartContainer config={{ count: STATUS_CONFIG.failed }} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={report.byFailureCategory} layout="vertical" margin={{ left: 0, right: 24 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
        <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={150} fontSize={11} />
        <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent />} />
        <Bar dataKey="count" name="Failed" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={22} />
      </BarChart>
    </ChartContainer>
  );
}

function SenderChart({ report }: { report: EmailReport }) {
  if (report.bySender.length === 0) return <EmptyChart message="No senders in this range." />;
  const data = report.bySender.slice(0, MAX_SENDER_BARS);
  const height = Math.max(160, data.length * 36 + 48);
  return (
    <ChartContainer config={STATUS_CONFIG} className="aspect-auto w-full" style={{ height }}>
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 24 }}>
        <CartesianGrid horizontal={false} />
        <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} />
        <YAxis type="category" dataKey="senderName" tickLine={false} axisLine={false} width={130} fontSize={11} />
        <ChartTooltip cursor={{ fillOpacity: 0.4 }} content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="sent" stackId="sender" fill="var(--color-sent)" stroke="var(--card)" strokeWidth={1} maxBarSize={22} />
        <Bar
          dataKey="failed"
          stackId="sender"
          fill="var(--color-failed)"
          stroke="var(--card)"
          strokeWidth={1}
          radius={[0, 4, 4, 0]}
          maxBarSize={22}
        />
      </BarChart>
    </ChartContainer>
  );
}

const PERIOD_NOUN = { day: "day", week: "week", month: "month" } as const;

export function EmailReportCharts({
  report,
  period,
  showSenders,
}: {
  report: EmailReport;
  period: "day" | "week" | "month";
  showSenders: boolean;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard
        title="Emails sent vs failed"
        description={`Per ${PERIOD_NOUN[period]}, stacked`}
        className="lg:col-span-2"
      >
        <VolumeChart report={report} />
      </ChartCard>
      <ChartCard title="Success rate" description={`Sent as a share of attempts per ${PERIOD_NOUN[period]}`}>
        <SuccessRateChart report={report} />
      </ChartCard>
      <ChartCard title="Emails by type" description="Share of all attempts">
        <KindDonut report={report} />
      </ChartCard>
      <ChartCard title="Failures by reason" className={showSenders ? undefined : "lg:col-span-2"}>
        <FailureReasonsChart report={report} />
      </ChartCard>
      {showSenders ? (
        <ChartCard title="Emails by sender" description={`Top ${MAX_SENDER_BARS} senders`}>
          <SenderChart report={report} />
        </ChartCard>
      ) : null}
    </div>
  );
}

export function EmailReportChartsSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Skeleton className="h-[372px] w-full lg:col-span-2" />
      <Skeleton className="h-[312px] w-full" />
      <Skeleton className="h-[312px] w-full" />
    </div>
  );
}
