import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { BarChart3, ExternalLink, Table2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import type { ChartSpec } from "../../../../convex/ai/charts.lib";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";

// One measure across categories -> one colour. Brand teal, checked with the dataviz palette validator:
// light #009180 passes lightness, chroma and 3:1 contrast on white; dark #24b6a1 passes on the dark surface.
const CONFIG = {
  value: { label: "Count", theme: { light: "#009180", dark: "#24b6a1" } },
} satisfies ChartConfig;

const numberFormat = new Intl.NumberFormat("en-ZA");
const randFormat = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 0 });

function TooltipBody({
  active,
  payload,
  spec,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label: string; value: number; secondary?: number } }>;
  spec: ChartSpec;
}) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs shadow-md">
      <div className="font-medium text-foreground">{point.label}</div>
      <div className="text-muted-foreground">
        {spec.valueLabel}: <span className="font-medium text-foreground">{numberFormat.format(point.value)}</span>
      </div>
      {spec.secondaryLabel && point.secondary !== undefined ? (
        <div className="text-muted-foreground">
          {spec.secondaryLabel}: <span className="font-medium text-foreground">{randFormat.format(point.secondary)}</span>
        </div>
      ) : null}
    </div>
  );
}

/** A chart the assistant returned (show_chart): single-series bars with hover tooltips and a table view. */
export function AssistantChart({ spec }: { spec: ChartSpec }) {
  const [asTable, setAsTable] = useState(false);
  const columns = spec.chart === "tasks_due_next_7_days"; // ordered days read left to right
  const empty = spec.data.every((point) => point.value === 0);
  const height = columns ? 200 : Math.max(120, spec.data.length * 30 + 24);

  return (
    <figure className="space-y-2 rounded-lg border border-border bg-card p-3">
      <figcaption className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-medium">{spec.title}</div>
          <div className="text-xs text-muted-foreground">
            {numberFormat.format(spec.total)} {spec.valueLabel.toLowerCase()} · {spec.scopeNote}
          </div>
        </div>
        {!empty ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            onClick={() => setAsTable((value) => !value)}
            aria-label={asTable ? "Show as chart" : "Show as table"}
            title={asTable ? "Show as chart" : "Show as table"}
          >
            {asTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
          </Button>
        ) : null}
      </figcaption>

      {empty ? (
        <p className="py-6 text-center text-xs text-muted-foreground">Nothing to show yet.</p>
      ) : asTable ? (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-normal">Group</th>
              <th className="py-1 text-right font-normal">{spec.valueLabel}</th>
              {spec.secondaryLabel ? <th className="py-1 text-right font-normal">{spec.secondaryLabel}</th> : null}
            </tr>
          </thead>
          <tbody>
            {spec.data.map((point) => (
              <tr key={point.label} className="border-t border-border">
                <td className="py-1">{point.label}</td>
                <td className="py-1 text-right font-medium">{numberFormat.format(point.value)}</td>
                {spec.secondaryLabel ? (
                  <td className="py-1 text-right">{randFormat.format(point.secondary ?? 0)}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ChartContainer config={CONFIG} className="w-full" style={{ height }}>
          {columns ? (
            <BarChart data={spec.data} margin={{ top: 16, right: 4, left: 4, bottom: 0 }} accessibilityLayer>
              <CartesianGrid vertical={false} strokeOpacity={0.4} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} fontSize={11} />
              <YAxis hide allowDecimals={false} />
              <ChartTooltip cursor={{ fillOpacity: 0.06 }} content={<TooltipBody spec={spec} />} />
              <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={24}>
                <LabelList dataKey="value" position="top" className="fill-foreground" fontSize={11} />
              </Bar>
            </BarChart>
          ) : (
            <BarChart
              data={spec.data}
              layout="vertical"
              margin={{ top: 0, right: 28, left: 0, bottom: 0 }}
              barCategoryGap={6}
              accessibilityLayer
            >
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis
                type="category"
                dataKey="label"
                width={110}
                tickLine={false}
                axisLine={false}
                fontSize={11}
                tickFormatter={(value: string) => (value.length > 16 ? `${value.slice(0, 15)}…` : value)}
              />
              <ChartTooltip cursor={{ fillOpacity: 0.06 }} content={<TooltipBody spec={spec} />} />
              <Bar dataKey="value" fill="var(--color-value)" radius={[0, 4, 4, 0]} maxBarSize={24}>
                <LabelList dataKey="value" position="right" className="fill-foreground" fontSize={11} />
              </Bar>
            </BarChart>
          )}
        </ChartContainer>
      )}

      <Button asChild size="sm" variant="outline" className="h-7 gap-1 text-xs">
        <Link to={spec.link as never}>
          Open {spec.link.replace("/", "")} <ExternalLink className="h-3 w-3" />
        </Link>
      </Button>
    </figure>
  );
}
