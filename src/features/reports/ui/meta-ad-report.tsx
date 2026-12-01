import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { rate, type MetaAdRoiRow } from "../../../../convex/metaAdReport.lib";
import { useMetaAdReport } from "./use-meta-ad-report";
import type { ReportsDashboardController } from "./use-reports-overview";

function percent(part: number, whole: number) {
  return whole > 0 ? `${Math.round(rate(part, whole) * 100)}%` : "—";
}

function dateLabel(key: string | null) {
  if (!key) return "";
  return new Date(`${key}T00:00:00Z`).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * Reports > Meta ads ROI (admins only): per Meta ad, the leads it brought in, completed demos, wins
 * and revenue, with Meta spend, cost per lead/demo/win and ROI; each ad opens a per-salesperson split.
 */
export function MetaAdReport({ dashboard }: { dashboard: ReportsDashboardController }) {
  const { report, spend, currency, trackingSince, spendRange, isLoading } = useMetaAdReport(dashboard, true);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const money = (value: number | null) =>
    value === null
      ? "—"
      : new Intl.NumberFormat("en-ZA", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  const spendMoney = (value: number | null) => (spend.status === "loading" && value === null ? "…" : money(value));
  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <Card>
      <CardHeader className="space-y-1 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Megaphone className="h-4 w-4 text-primary" />
          <CardTitle className="text-base">Meta ads ROI</CardTitle>
          <Badge variant="outline">Admins only</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Leads that came in through each Meta ad in this period, how many had a completed demo and how many were
          won, against what the ad spent. Open an ad to see each salesperson&apos;s conversion.
          {trackingSince ? ` Ad tracking starts ${dateLabel(trackingSince)}.` : ""}
          {spendRange ? ` Spend: ${dateLabel(spendRange.startDate)} – ${dateLabel(spendRange.endDate)}.` : ""}
        </p>
        {spend.status === "error" ? (
          <p className="text-xs text-destructive">Meta spend is unavailable: {spend.message} Lead figures are still shown.</p>
        ) : spend.status === "ready" && spend.warning ? (
          <p className="text-xs text-amber-600">{spend.warning}</p>
        ) : null}
      </CardHeader>
      <CardContent>
        {isLoading || !report ? (
          <div className="h-32 animate-pulse rounded-md bg-muted/40" />
        ) : report.rows.length === 0 ? (
          <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
            No Meta ad leads in this period.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[1100px] text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[260px]">Ad</TableHead>
                  <TableHead className="text-right">Spend</TableHead>
                  <TableHead className="text-right">Leads</TableHead>
                  <TableHead className="text-right">Cost / lead</TableHead>
                  <TableHead className="text-right">Demos</TableHead>
                  <TableHead className="text-right">Lead → demo</TableHead>
                  <TableHead className="text-right">Cost / demo</TableHead>
                  <TableHead className="text-right">Won</TableHead>
                  <TableHead className="text-right">Lead → won</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  <TableHead className="text-right">ROI</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.map((row) => (
                  <Fragment key={row.key}>
                    <AdRow row={row} open={open.has(row.key)} onToggle={() => toggle(row.key)} money={money} spendMoney={spendMoney} />
                    {open.has(row.key) ? <SalespersonRows row={row} /> : null}
                  </Fragment>
                ))}
                <AdRow
                  row={report.totals}
                  total
                  open={open.has(report.totals.key)}
                  onToggle={() => toggle(report.totals.key)}
                  money={money}
                  spendMoney={spendMoney}
                />
                {open.has(report.totals.key) ? <SalespersonRows row={report.totals} /> : null}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AdRow({
  row,
  open,
  onToggle,
  money,
  spendMoney,
  total,
}: {
  row: MetaAdRoiRow;
  open: boolean;
  onToggle: () => void;
  money: (value: number | null) => string;
  spendMoney: (value: number | null) => string;
  total?: boolean;
}) {
  const canOpen = row.salespeople.length > 0;
  return (
    <TableRow className={cn(total && "border-t-2 bg-muted/40 font-semibold")}>
      <TableCell>
        <button
          type="button"
          className="flex w-full items-start gap-1.5 text-left disabled:cursor-default"
          onClick={onToggle}
          disabled={!canOpen}
          aria-expanded={open}
        >
          {canOpen ? (
            open ? <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <span className="min-w-0">
            <span className="block truncate font-medium">{row.adName}</span>
            {row.campaignName && row.campaignName !== row.adName ? (
              <span className="block truncate text-muted-foreground">{row.campaignName}</span>
            ) : null}
            {row.repeatSubmissions ? (
              <span className="block text-muted-foreground">
                +{row.repeatSubmissions} repeat submission{row.repeatSubmissions === 1 ? "" : "s"} by existing leads
              </span>
            ) : null}
          </span>
        </button>
      </TableCell>
      <TableCell className="text-right tabular-nums">{spendMoney(row.spend)}</TableCell>
      <TableCell className="text-right tabular-nums">{row.leads}</TableCell>
      <TableCell className="text-right tabular-nums">{spendMoney(row.costPerLead)}</TableCell>
      <TableCell className="text-right tabular-nums">{row.demos}</TableCell>
      <TableCell className="text-right tabular-nums">{percent(row.demos, row.leads)}</TableCell>
      <TableCell className="text-right tabular-nums">{spendMoney(row.costPerDemo)}</TableCell>
      <TableCell className="text-right tabular-nums">{row.won}</TableCell>
      <TableCell className="text-right tabular-nums">{percent(row.won, row.leads)}</TableCell>
      <TableCell className="text-right tabular-nums">{money(row.revenue)}</TableCell>
      <TableCell className="text-right tabular-nums">{row.roi === null ? "—" : `${row.roi.toFixed(1)}×`}</TableCell>
    </TableRow>
  );
}

function SalespersonRows({ row }: { row: MetaAdRoiRow }) {
  return (
    <>
      {row.salespeople.map((person) => (
        <TableRow key={`${row.key}:${person.name}`} className="bg-muted/20 text-muted-foreground">
          <TableCell className="pl-8">{person.name}</TableCell>
          <TableCell />
          <TableCell className="text-right tabular-nums">{person.leads}</TableCell>
          <TableCell />
          <TableCell className="text-right tabular-nums">{person.demos}</TableCell>
          <TableCell className="text-right tabular-nums">{percent(person.demos, person.leads)}</TableCell>
          <TableCell />
          <TableCell className="text-right tabular-nums">{person.won}</TableCell>
          <TableCell className="text-right tabular-nums">{percent(person.won, person.leads)}</TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
      ))}
    </>
  );
}
