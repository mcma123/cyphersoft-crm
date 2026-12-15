import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import { ArrowDownRight, ArrowUpRight, ChevronRight, Minus, Pencil } from "lucide-react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";
import { relativeChange, zar } from "./owner-format";

export type OwnerOverview = NonNullable<FunctionReturnType<typeof api.ownerPortal.getOverview>>;

export function Section({
  title,
  description,
  action,
  children,
  id,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <Card id={id} className="min-w-0 scroll-mt-20 p-4 sm:p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** "▲ 12%" coloured by whether the move is good for the business. */
export function ChangeBadge({
  current,
  previous,
  higherIsBetter = true,
}: {
  current: number | null;
  previous: number | null;
  higherIsBetter?: boolean;
}) {
  const delta = relativeChange(current, previous);
  if (delta === null) {
    return <span className="text-xs text-muted-foreground">{previous === 0 && current ? "New" : "—"}</span>;
  }
  const flat = Math.abs(delta) < 0.005;
  const good = flat ? null : delta > 0 === higherIsBetter;
  const Icon = flat ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium",
        good === null ? "text-muted-foreground" : good ? "text-emerald-600" : "text-rose-600",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {Math.abs(Math.round(delta * 100))}%
    </span>
  );
}

export function KpiCard({
  label,
  value,
  detail,
  current,
  previous,
  higherIsBetter,
  spark,
  tone = "#0F9488",
}: {
  label: string;
  value: string;
  detail?: string;
  current: number | null;
  previous: number | null;
  higherIsBetter?: boolean;
  spark?: number[];
  tone?: string;
}) {
  const data = (spark ?? []).map((v, i) => ({ i, v }));
  return (
    <Card className="flex min-w-0 flex-col justify-between gap-2 p-3 sm:p-4">
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
        <div className="mt-1 truncate text-lg font-semibold tabular-nums sm:text-2xl">{value}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <ChangeBadge current={current} previous={previous} higherIsBetter={higherIsBetter} />
          <span className="text-[11px] text-muted-foreground">vs previous</span>
        </div>
        {detail ? <div className="mt-1 truncate text-xs text-muted-foreground">{detail}</div> : null}
      </div>
      {data.length > 1 ? (
        <div className="h-8" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <Area type="monotone" dataKey="v" stroke={tone} fill={tone} fillOpacity={0.12} strokeWidth={1.5} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------
// Targets

type Pace = OwnerOverview["targets"]["revenue"];

function PaceRow({ label, pace, money }: { label: string; pace: Pace; money: boolean }) {
  if (!pace) {
    return (
      <div className="py-2">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">No target set.</div>
      </div>
    );
  }
  const show = (n: number) => (money ? zar(n) : String(Math.round(n)));
  const status =
    pace.status === "achieved"
      ? { text: "Target reached", className: "text-emerald-600" }
      : pace.status === "on_pace"
        ? { text: "On pace", className: "text-emerald-600" }
        : { text: `Behind pace by ${show(pace.gap)}`, className: "text-amber-600" };
  return (
    <div className="py-2">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-sm tabular-nums">
          {show(pace.actual)} <span className="text-muted-foreground">/ {show(pace.target)}</span>
        </div>
      </div>
      <Progress value={Math.min(100, pace.progress * 100)} className="mt-1.5 h-2" />
      <div className="mt-1 flex justify-between text-xs">
        <span className={status.className}>{status.text}</span>
        <span className="text-muted-foreground">{pace.daysLeft} days left</span>
      </div>
    </div>
  );
}

export function TargetsCard({ targets }: { targets: OwnerOverview["targets"] }) {
  const [open, setOpen] = useState(false);
  return (
    <Section
      title="This month's targets"
      description="Progress so far, and whether the month is on pace."
      action={
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
        </Button>
      }
    >
      <div className="divide-y">
        <PaceRow label="Revenue invoiced" pace={targets.revenue} money />
        <PaceRow label="New leads" pace={targets.newLeads} money={false} />
        <PaceRow label="Deals won" pace={targets.dealsWon} money={false} />
      </div>
      <TargetsDialog open={open} onOpenChange={setOpen} saved={targets.saved} />
    </Section>
  );
}

function TargetsDialog({
  open,
  onOpenChange,
  saved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saved: OwnerOverview["targets"]["saved"];
}) {
  const saveTargets = useMutation(api.ownerPortal.saveTargets);
  const [revenue, setRevenue] = useState("");
  const [leads, setLeads] = useState("");
  const [won, setWon] = useState("");
  const [saving, setSaving] = useState(false);
  const toNumber = (value: string) => {
    const cleaned = value.replace(/[^\d.]/g, "");
    return cleaned ? Number(cleaned) : undefined;
  };
  const handleOpen = (next: boolean) => {
    if (next) {
      setRevenue(saved.revenueZar ? String(saved.revenueZar) : "");
      setLeads(saved.newLeads ? String(saved.newLeads) : "");
      setWon(saved.dealsWon ? String(saved.dealsWon) : "");
    }
    onOpenChange(next);
  };
  const save = async () => {
    setSaving(true);
    try {
      await saveTargets({ revenueZar: toNumber(revenue), newLeads: toNumber(leads), dealsWon: toNumber(won) });
      toast.success("Targets saved.");
      onOpenChange(false);
    } catch (error) {
      toast.error(readableErrorMessage(error, "The targets couldn't be saved."));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>This month's targets</DialogTitle>
          <DialogDescription>Leave a box empty to have no target for it.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="target-revenue">Revenue invoiced (R)</Label>
            <Input id="target-revenue" inputMode="decimal" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="e.g. 250000" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="target-leads">New leads</Label>
            <Input id="target-leads" inputMode="numeric" value={leads} onChange={(e) => setLeads(e.target.value)} placeholder="e.g. 40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="target-won">Deals won</Label>
            <Input id="target-won" inputMode="numeric" value={won} onChange={(e) => setWon(e.target.value)} placeholder="e.g. 8" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save targets"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------------
// Needs attention

type AlertGroup = OwnerOverview["attention"][number];

function AlertLink({ kind, id, children }: { kind: AlertGroup["kind"]; id: string; children: ReactNode }) {
  const className = "flex items-center gap-2 rounded-md px-2 py-2 hover:bg-muted/60";
  switch (kind) {
    case "overdue_invoice":
      return (
        <Link to="/quotes" search={{ section: "invoices", invoice: id }} className={className}>
          {children}
        </Link>
      );
    case "quote_waiting":
      return (
        <Link to="/quotes" search={{ quote: id }} className={className}>
          {children}
        </Link>
      );
    case "stale_deal":
      return (
        <Link to="/deals" search={{ deal: id }} className={className}>
          {children}
        </Link>
      );
    case "overdue_task":
      return (
        <Link to="/tasks" search={{ task: id }} className={className}>
          {children}
        </Link>
      );
    case "low_stock":
      return (
        <Link to="/stock" className={className}>
          {children}
        </Link>
      );
  }
}

export function AttentionList({ groups }: { groups: AlertGroup[] }) {
  const active = groups.filter((group) => group.total > 0);
  return (
    <Section id="attention" title="Needs attention" description="Things to chase today. Tap one to open it.">
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing needs your attention right now.</p>
      ) : (
        <div className="space-y-4">
          {active.map((group) => (
            <div key={group.kind}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <h3
                  className={cn(
                    "text-sm font-semibold",
                    group.kind === "overdue_invoice" ? "text-rose-600" : "text-amber-700",
                  )}
                >
                  {group.label} · {group.total}
                </h3>
                {group.amount > 0 ? <span className="text-xs tabular-nums text-muted-foreground">{zar(group.amount)}</span> : null}
              </div>
              <ul className="divide-y rounded-md border">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <AlertLink kind={group.kind} id={item.id}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{item.title}</div>
                        <div className="truncate text-xs text-muted-foreground">{item.detail}</div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </AlertLink>
                  </li>
                ))}
              </ul>
              {group.total > group.items.length ? (
                <p className="mt-1 text-xs text-muted-foreground">+{group.total - group.items.length} more</p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Horizontal bars as plain blocks (readable on a phone without a chart library). */
export function BarList({
  rows,
  format,
  color = "bg-primary/70",
}: {
  rows: Array<{ label: string; value: number; detail?: string }>;
  format: (value: number) => string;
  color?: string;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing in this period.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.label}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="shrink-0 tabular-nums">
              {format(row.value)}
              {row.detail ? <span className="ml-1 text-xs text-muted-foreground">{row.detail}</span> : null}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted">
            <div className={cn("h-2 rounded-full", color)} style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
