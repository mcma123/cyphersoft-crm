import { useState } from "react";
import { useAction, useQuery } from "convex/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, Crown, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import {
  AttentionList,
  BarList,
  ChangeBadge,
  KpiCard,
  Section,
  TargetsCard,
  type OwnerOverview,
} from "./owner-cards";
import {
  OWNER_PRESET_LABELS,
  dayLabel,
  monthName,
  percent,
  zar,
  zarShort,
  type OwnerPresetKey,
} from "./owner-format";

const NAVY = "#0F2A4D";
const TEAL = "#0F9488";
const MINT = "#2DD4BF";
const AMBER = "#f59e0b";
const PRESET_STORAGE_KEY = "owner-portal-preset";

function initialPreset(): OwnerPresetKey {
  if (typeof window === "undefined") return "this_month";
  const saved = window.localStorage.getItem(PRESET_STORAGE_KEY);
  return saved && saved in OWNER_PRESET_LABELS ? (saved as OwnerPresetKey) : "this_month";
}

export function OwnerPage() {
  const { can } = useSession();
  const allowed = can("owner");
  const [preset, setPreset] = useState<OwnerPresetKey>(initialPreset);
  const overview = useQuery(api.ownerPortal.getOverview, allowed ? { preset } : "skip");

  if (!allowed) return <NoAccess moduleName="Owner Portal" />;

  const choose = (value: string) => {
    setPreset(value as OwnerPresetKey);
    window.localStorage.setItem(PRESET_STORAGE_KEY, value);
  };
  const attentionCount = overview?.attention.reduce((total, group) => total + group.total, 0) ?? 0;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-3 py-4 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Owner Portal</h1>
              <p className="text-sm text-muted-foreground">
                {overview
                  ? `${dayLabel(overview.period.start)} – ${dayLabel(overview.period.end)}, compared with ${dayLabel(overview.previousPeriod.start)} – ${dayLabel(overview.previousPeriod.end)}`
                  : "Your business at a glance."}
              </p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {attentionCount > 0 ? (
              <a
                href="#attention"
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800"
              >
                <AlertTriangle className="h-3.5 w-3.5" /> {attentionCount} to chase
              </a>
            ) : null}
            <Select value={preset} onValueChange={choose}>
              <SelectTrigger className="ml-auto w-full sm:w-[170px]" aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(OWNER_PRESET_LABELS) as OwnerPresetKey[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {OWNER_PRESET_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {overview === undefined ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Card key={i} className="h-32 animate-pulse bg-muted/40" />
            ))}
          </div>
        ) : (
          <OwnerDashboard overview={overview} preset={preset} />
        )}
      </div>
    </AppShell>
  );
}

function OwnerDashboard({ overview, preset }: { overview: OwnerOverview; preset: OwnerPresetKey }) {
  const k = overview.kpis;
  const trend = overview.trend;
  const spark = (pick: (row: (typeof trend)[number]) => number) => trend.map(pick);
  return (
    <>
      <AiSummaryCard overview={overview} preset={preset} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Revenue invoiced" value={zar(k.revenue.value)} current={k.revenue.value} previous={k.revenue.previous} spark={spark((r) => r.revenue)} />
        <KpiCard label="Cash collected" value={zar(k.cash.value)} current={k.cash.value} previous={k.cash.previous} spark={spark((r) => r.cash)} tone={MINT} />
        <KpiCard
          label="Money owed to you"
          value={zar(k.outstanding.value)}
          detail={k.outstanding.overdue > 0 ? `${zar(k.outstanding.overdue)} overdue` : "Nothing overdue"}
          current={k.outstanding.value}
          previous={k.outstanding.previous}
          higherIsBetter={false}
          spark={spark((r) => r.outstandingZar)}
          tone={AMBER}
        />
        <KpiCard
          label="Deals won"
          value={String(k.dealsWon.value)}
          detail={zar(k.dealsWon.amount)}
          current={k.dealsWon.value}
          previous={k.dealsWon.previous}
          spark={spark((r) => r.dealsWon)}
          tone={NAVY}
        />
        <KpiCard label="Win rate" value={percent(k.winRate.value)} detail="Won ÷ (won + lost)" current={k.winRate.value} previous={k.winRate.previous} />
        <KpiCard label="New leads" value={String(k.newLeads.value)} current={k.newLeads.value} previous={k.newLeads.previous} spark={spark((r) => r.newLeads)} tone={NAVY} />
        <KpiCard
          label="Quotes sent"
          value={String(k.quotesSent.value)}
          detail={zar(k.quotesSent.amount)}
          current={k.quotesSent.amount}
          previous={k.quotesSent.previousAmount}
          spark={spark((r) => r.quotesSentValue)}
        />
        <KpiCard
          label="Open pipeline"
          value={zar(k.openPipeline.value)}
          detail={`${k.openPipeline.count} open deals · avg won deal ${k.averageDealSize.value === null ? "—" : zar(k.averageDealSize.value)}`}
          current={k.openPipeline.value}
          previous={k.openPipeline.previous}
          spark={spark((r) => r.openPipelineValue)}
          tone={MINT}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TargetsCard targets={overview.targets} />
        <div className="min-w-0 lg:col-span-2">
          <TrendCharts trend={trend} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Sales funnel" description="From new lead to won deal, in this period.">
          <BarList rows={overview.funnel.map((row) => ({ label: row.stage, value: row.count }))} format={(v) => String(v)} />
        </Section>
        <Section title="Money owed to you" description={`By how long ago it was invoiced. Total ${zar(overview.receivables.total)}.`}>
          <BarList
            rows={overview.receivables.buckets.map((b) => ({ label: b.label, value: b.amount, detail: `(${b.count})` }))}
            format={zar}
            color="bg-amber-500/80"
          />
          {overview.receivables.topDebtors.length ? (
            <>
              <h3 className="mb-1 mt-4 text-sm font-semibold">Customers who owe the most</h3>
              <ul className="divide-y text-sm">
                {overview.receivables.topDebtors.map((row) => (
                  <li key={row.name} className="flex items-baseline justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">{row.name}</span>
                    <span className="shrink-0 tabular-nums">
                      {zar(row.amount)}
                      <span className="ml-1 text-xs text-muted-foreground">oldest {row.oldestDays}d</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title="Products sold"
          description={`Paid and part-paid invoices in this period (before VAT). Stock on hand worth ${zar(overview.products.stockValue)}.`}
        >
          <BarList
            rows={overview.products.top.map((p) => ({ label: p.name, value: p.revenue, detail: `· ${p.units} sold` }))}
            format={zar}
            color="bg-teal-600/80"
          />
          {overview.products.lowStock.length ? (
            <>
              <h3 className="mb-1 mt-4 text-sm font-semibold text-amber-700">Running low</h3>
              <ul className="divide-y text-sm">
                {overview.products.lowStock.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">{p.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {p.stockQuantity <= 0 ? "Out of stock" : `${p.stockQuantity} left`}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Section>
        <ActivitySection overview={overview} />
      </div>

      <TeamSection team={overview.team} />

      <AttentionList groups={overview.attention} />

      <p className="text-right text-xs text-muted-foreground">
        Updated live · invoices are counted as overdue 30 days after their invoice date.
      </p>
    </>
  );
}

function AiSummaryCard({ overview, preset }: { overview: OwnerOverview; preset: OwnerPresetKey }) {
  const generate = useAction(api.ownerPortalActions.generateSummary);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await generate({ preset });
    } catch (error) {
      toast.error(readableErrorMessage(error, "The AI summary couldn't be written."));
    } finally {
      setBusy(false);
    }
  };
  const summary = overview.aiSummary;
  return (
    <Card className="border-primary/20 bg-primary/[0.03] p-4">
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          {summary ? (
            <>
              <p className="text-sm leading-relaxed">{summary.text}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                AI summary of {OWNER_PRESET_LABELS[preset].toLowerCase()} · written{" "}
                {new Date(summary.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Get a short plain-English read of these numbers: what grew, what shrank and what to do next.
            </p>
          )}
        </div>
        <Button size="sm" variant={summary ? "ghost" : "default"} onClick={() => void run()} disabled={busy} className="shrink-0">
          {busy ? (
            <LoaderCircle className="h-4 w-4 animate-spin" />
          ) : summary ? (
            <RefreshCw className="h-4 w-4" />
          ) : (
            <>
              <Sparkles className="mr-1.5 h-4 w-4" /> Summarise
            </>
          )}
        </Button>
      </div>
    </Card>
  );
}

function TrendCharts({ trend }: { trend: OwnerOverview["trend"] }) {
  const [view, setView] = useState<"money" | "sales" | "pipeline">("money");
  const data = trend.map((row) => ({ ...row, label: monthName(row.month) }));
  const tabs = [
    { key: "money", label: "Revenue & cash" },
    { key: "sales", label: "Leads & wins" },
    { key: "pipeline", label: "Pipeline & owed" },
  ] as const;
  return (
    <Section
      title="Last 12 months"
      action={
        <div className="flex rounded-md border p-0.5 text-xs">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setView(tab.key)}
              className={`rounded px-2 py-1 ${view === tab.key ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          {view === "money" ? (
            <BarChart data={data} margin={{ left: -8, right: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={zarShort} tick={{ fontSize: 11 }} width={52} />
              <Tooltip formatter={(value: number) => zar(value)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="revenue" name="Invoiced" fill={NAVY} radius={[3, 3, 0, 0]} />
              <Bar dataKey="cash" name="Cash in" fill={MINT} radius={[3, 3, 0, 0]} />
            </BarChart>
          ) : view === "sales" ? (
            <LineChart data={data} margin={{ left: -16, right: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={40} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="newLeads" name="New leads" stroke={NAVY} strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="dealsWon" name="Deals won" stroke={TEAL} strokeWidth={2} dot={false} />
            </LineChart>
          ) : (
            <AreaChart data={data} margin={{ left: -8, right: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={zarShort} tick={{ fontSize: 11 }} width={52} />
              <Tooltip formatter={(value: number) => zar(value)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="openPipelineValue" name="Open pipeline" stroke={TEAL} fill={TEAL} fillOpacity={0.15} />
              <Area type="monotone" dataKey="outstandingZar" name="Owed to you" stroke={AMBER} fill={AMBER} fillOpacity={0.15} />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </Section>
  );
}

function ActivitySection({ overview }: { overview: OwnerOverview }) {
  const { current, previous, leadSources } = overview.activity;
  const stats = [
    { label: "Emails sent", value: current.emailsSent, before: previous.emailsSent },
    { label: "WhatsApp messages", value: current.whatsappSent, before: previous.whatsappSent },
    { label: "Social posts", value: current.socialPosts, before: previous.socialPosts },
    { label: "Demos given", value: current.demosCompleted, before: previous.demosCompleted },
  ];
  return (
    <Section title="Marketing & activity" description="What the team sent out, and where new leads came from.">
      <div className="grid grid-cols-2 gap-2">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-md border p-2.5">
            <div className="text-xs text-muted-foreground">{stat.label}</div>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-semibold tabular-nums">{stat.value}</span>
              <ChangeBadge current={stat.value} previous={stat.before} />
            </div>
          </div>
        ))}
      </div>
      <h3 className="mb-2 mt-4 text-sm font-semibold">Lead sources</h3>
      <BarList rows={leadSources.map((row) => ({ label: row.source, value: row.count }))} format={(v) => String(v)} color="bg-sky-600/70" />
    </Section>
  );
}

function TeamSection({ team }: { team: OwnerOverview["team"] }) {
  return (
    <Section title="Team" description="Each salesperson's results in this period. Overdue tasks are as of today.">
      {team.length === 0 ? (
        <p className="text-sm text-muted-foreground">No team activity in this period.</p>
      ) : (
        <>
          <ul className="divide-y md:hidden">
            {team.map((row) => (
              <li key={row.name} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{row.name}</span>
                  <span className="tabular-nums">{zar(row.revenue)}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {row.dealsWon} won ({zar(row.dealsWonValue)}) · {row.newLeads} leads · {row.emailsSent} emails
                  {row.overdueTasks ? <span className="text-amber-700"> · {row.overdueTasks} overdue tasks</span> : null}
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm md:table">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 font-medium">Salesperson</th>
                <th className="py-2 text-right font-medium">Invoiced</th>
                <th className="py-2 text-right font-medium">Deals won</th>
                <th className="py-2 text-right font-medium">Won value</th>
                <th className="py-2 text-right font-medium">New leads</th>
                <th className="py-2 text-right font-medium">Emails sent</th>
                <th className="py-2 text-right font-medium">Overdue tasks</th>
              </tr>
            </thead>
            <tbody>
              {team.map((row) => (
                <tr key={row.name} className="border-b last:border-0">
                  <td className="py-2 font-medium">{row.name}</td>
                  <td className="py-2 text-right tabular-nums">{zar(row.revenue)}</td>
                  <td className="py-2 text-right tabular-nums">{row.dealsWon}</td>
                  <td className="py-2 text-right tabular-nums">{zar(row.dealsWonValue)}</td>
                  <td className="py-2 text-right tabular-nums">{row.newLeads}</td>
                  <td className="py-2 text-right tabular-nums">{row.emailsSent}</td>
                  <td className={`py-2 text-right tabular-nums ${row.overdueTasks ? "text-amber-700" : ""}`}>{row.overdueTasks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Section>
  );
}
