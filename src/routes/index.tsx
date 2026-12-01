import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import {
  TrendingUp,
  Target,
  Handshake,
  Trophy,
  XCircle,
  DollarSign,
  Calendar as CalendarIcon,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  MoreHorizontal,
  UserPlus,
  CalendarRange,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useSession } from "@/lib/use-session";
import { api } from "../../convex/_generated/api";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard - Cyphersoft CRM" },
      { name: "description", content: "Sales pipeline, leads, deals, and tasks at a glance." },
      { property: "og:title", content: "Cyphersoft CRM" },
      { property: "og:description", content: "Simple, fast CRM for modern sales teams." },
    ],
  }),
  component: Dashboard,
});

const PIE_COLORS = [
  "oklch(0.585 0.222 27.5)",
  "oklch(0.70 0.18 30)",
  "oklch(0.45 0.18 25)",
  "oklch(0.80 0.12 50)",
  "oklch(0.65 0.05 20)",
];

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCompactCurrency(value: number) {
  if (value >= 1_000_000) {
    return `R ${(value / 1_000_000).toFixed(2)}M`;
  }
  if (value >= 1_000) {
    return `R ${(value / 1_000).toFixed(0)}k`;
  }
  return `R ${value}`;
}

function Dashboard() {
  const { session, profile } = useSession();
  const overview = useQuery(api.dashboard.getOverview, {});
  const navigate = useNavigate({ from: "/" });
  const greetingName = session?.name?.split(" ")[0] ?? "there";

  const subtitleByProfile: Record<string, string> = {
    "Sales Only": "Your personal pipeline at a glance.",
    "Sales + Development": "Sales, dev work, and CRM momentum in one view.",
    "Product / Stock Manager": "Live inventory, stock health, and product readiness.",
    "Sales Manager": "Your team's activity, forecast, and pipeline.",
    Admin: "System-wide overview of every team and module.",
  };

  if (!overview) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] space-y-6 px-6 py-6">
          <Card className="p-6">
            <div className="text-sm text-muted-foreground">Loading dashboard...</div>
          </Card>
        </div>
      </AppShell>
    );
  }

  if (profile === "Product / Stock Manager") {
    const summary = overview.productSummary;
    const productCards = [
      { label: "Tracked units", value: `${summary.trackedUnits}`, to: "/stock" as const },
      { label: "Tracked products", value: `${summary.trackedProducts}`, to: "/products" as const },
      { label: "Active products", value: `${summary.activeProducts}`, to: "/products" as const },
      { label: "Low-stock SKUs", value: `${summary.lowStockCount}`, to: "/stock" as const, tone: "text-amber-600" },
      { label: "Out of stock", value: `${summary.outOfStockCount}`, to: "/stock" as const, tone: "text-rose-600" },
      { label: "Non-tracked products", value: `${summary.nonTrackedCount}`, to: "/products" as const },
      { label: "Stock value", value: formatCompactCurrency(summary.inventoryValue), to: "/stock" as const, tone: "text-primary" },
      {
        label: "Last stock update",
        value: summary.updatedAt ? new Date(summary.updatedAt).toLocaleDateString() : "No updates yet",
        to: "/stock" as const,
        compact: true,
      },
    ];

    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1400px] space-y-6 px-6 py-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Product Dashboard
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">Hello {greetingName} - stock control</h1>
            <p className="mt-1 text-sm text-muted-foreground">{subtitleByProfile[profile]}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {productCards.map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => void navigate({ to: card.to })}
                className="text-left"
              >
                <Card className="cursor-pointer p-4 transition hover:shadow-[var(--shadow-card)]">
                  <div className="text-xs text-muted-foreground">{card.label}</div>
                  <div className={`mt-1 font-semibold ${card.compact ? "text-sm" : "text-2xl"} ${card.tone ?? ""}`}>
                    {card.value}
                  </div>
                </Card>
              </button>
            ))}
          </div>
        </div>
      </AppShell>
    );
  }

  const kpis = [
    {
      label: "Total Leads",
      value: `${overview.summary.totalLeads}`,
      delta: "live",
      up: true,
      icon: Target,
      tint: "bg-primary/10 text-primary",
      to: "/leads" as const,
    },
    // Company-wide new Leads (not owner-scoped), the same as Leads' Date added period they open.
    {
      label: "Today's New Leads",
      value: `${overview.summary.newLeadsToday}`,
      delta: "added today",
      up: true,
      icon: UserPlus,
      tint: "bg-emerald-500/10 text-emerald-600",
      to: "/leads" as const,
      added: "today",
    },
    {
      label: "New Leads (90 days)",
      value: `${overview.summary.newLeads90d}`,
      delta: "past 90 days",
      up: true,
      icon: CalendarRange,
      tint: "bg-primary/10 text-primary",
      to: "/leads" as const,
      added: "90d",
    },
    {
      label: "Active Deals",
      value: `${overview.summary.activeDeals}`,
      delta: "open",
      up: true,
      icon: Handshake,
      tint: "bg-amber-500/10 text-amber-600",
      to: "/deals" as const,
    },
    {
      label: "Pipeline Value",
      value: formatCompactCurrency(overview.summary.pipelineValue),
      delta: "open",
      up: true,
      icon: DollarSign,
      tint: "bg-primary/10 text-primary",
      to: "/deals" as const,
    },
    {
      label: "Won Deals",
      value: `${overview.summary.wonDeals}`,
      delta: "closed",
      up: true,
      icon: Trophy,
      tint: "bg-emerald-500/10 text-emerald-600",
      to: "/deals" as const,
      status: "Closed Won",
    },
    {
      label: "Lost Deals",
      value: `${overview.summary.lostDeals}`,
      delta: "closed",
      up: false,
      icon: XCircle,
      tint: "bg-rose-500/10 text-rose-600",
      to: "/deals" as const,
      status: "Closed Lost",
    },
    {
      label: "Upcoming Meetings",
      value: `${overview.summary.upcomingMeetings}`,
      delta: "scheduled",
      up: true,
      icon: CalendarIcon,
      tint: "bg-sky-500/10 text-sky-600",
      to: "/calendar" as const,
      hash: "upcoming",
    },
    {
      label: "Overdue Tasks",
      value: `${overview.summary.overdueTasks}`,
      delta: "needs attention",
      up: false,
      icon: AlertTriangle,
      tint: "bg-rose-500/10 text-rose-600",
      to: "/tasks" as const,
      status: "Overdue",
    },
  ];

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-6 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {profile} dashboard
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Hello, {greetingName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {subtitleByProfile[profile] ?? "Here's how your pipeline is moving this week."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm">
              Live data
            </Button>
            <Button
              size="sm"
              className="bg-primary text-primary-foreground hover:bg-primary/90"
              onClick={() => void navigate({ to: "/deals", search: { create: "1" } })}
            >
              New deal
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {kpis.map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() =>
                void navigate({
                  to: kpi.to,
                  search:
                    "status" in kpi
                      ? { status: kpi.status }
                      : "added" in kpi
                        ? { added: kpi.added }
                        : undefined,
                  hash: "hash" in kpi ? kpi.hash : undefined,
                })
              }
              className="text-left"
            >
              <Card className="cursor-pointer border-border shadow-none transition hover:shadow-[var(--shadow-card)]">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <div className={`flex h-8 w-8 items-center justify-center rounded-md ${kpi.tint}`}>
                      <kpi.icon className="h-4 w-4" />
                    </div>
                    <span
                      className={`flex items-center gap-0.5 text-[11px] font-medium ${
                        kpi.up ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {kpi.up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                      {kpi.delta}
                    </span>
                  </div>
                  <div className="mt-3">
                    <div className="text-2xl font-semibold tracking-tight text-foreground">{kpi.value}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{kpi.label}</div>
                  </div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Card className="border-border lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-base">Deals by stage</CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">Live pipeline distribution</p>
              </div>
              <Button variant="ghost" size="icon" className="h-7 w-7">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={overview.dealsByStage} barSize={28}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="oklch(0.92 0.008 20)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="stage"
                    stroke="oklch(0.50 0.015 20)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="oklch(0.50 0.015 20)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid oklch(0.92 0.008 20)",
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="count" fill="oklch(0.585 0.222 27.5)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Leads by source</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">Current database distribution</p>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={overview.leadsBySource}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {overview.leadsBySource.map((_: { name: string; value: number }, index: number) => (
                      <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid oklch(0.92 0.008 20)",
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {overview.leadsBySource.map((source: { name: string; value: number }, index: number) => (
                  <div
                    key={source.name}
                    className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: PIE_COLORS[index % PIE_COLORS.length] }}
                    />
                    {source.name}
                    <span className="ml-auto font-medium text-foreground">{source.value}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Card className="border-border lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-base">Revenue by product</CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">Invoiced revenue, R thousands</p>
              </div>
              <Badge variant="outline" className="text-[10px]">
                Live
              </Badge>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={overview.revenueByProduct}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="oklch(0.92 0.008 20)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="product"
                    stroke="oklch(0.50 0.015 20)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    stroke="oklch(0.50 0.015 20)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      border: "1px solid oklch(0.92 0.008 20)",
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    stroke="oklch(0.585 0.222 27.5)"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: "oklch(0.585 0.222 27.5)" }}
                    activeDot={{ r: 6 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Lead status mix</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">Current database breakdown</p>
            </CardHeader>
            <CardContent className="space-y-3">
              {overview.leadStatusBreakdown.map((item: { label: string; count: number }) => {
                const max = Math.max(
                  ...overview.leadStatusBreakdown.map((entry: { label: string; count: number }) => entry.count),
                  1,
                );
                const width = (item.count / max) * 100;

                return (
                  <div key={item.label}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-foreground">{item.label}</span>
                      <span className="font-medium text-muted-foreground">{item.count}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <KanbanPreview
            title="Hot leads"
            subtitle="Needs follow-up"
            cards={overview.highlights.hotLeads}
            accent="bg-primary"
          />
          <KanbanPreview
            title="Open deals"
            subtitle="Active pipeline"
            cards={overview.highlights.openDeals}
            accent="bg-amber-500"
          />
          <KanbanPreview
            title="My tasks"
            subtitle="Today and upcoming"
            cards={overview.highlights.myTasks}
            accent="bg-emerald-500"
          />
        </div>
      </div>
    </AppShell>
  );
}

function KanbanPreview({
  title,
  subtitle,
  cards,
  accent,
}: {
  title: string;
  subtitle: string;
  cards: {
    id: string;
    title: string;
    meta: string;
    tag: string;
    ownerInitials: string;
    statusLabel: string;
  }[];
  accent: string;
}) {
  return (
    <Card className="border-border">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${accent}`} />
          <div>
            <CardTitle className="text-sm">{title}</CardTitle>
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground">
          View all
        </Button>
      </CardHeader>
      <CardContent className="space-y-2">
        {cards.length > 0 ? (
          cards.map((card) => (
            <div
              key={card.id}
              className="cursor-pointer rounded-md border border-border bg-card p-3 transition hover:border-primary/40 hover:shadow-[var(--shadow-card)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{card.title}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{card.meta}</p>
                </div>
                <Badge
                  variant="secondary"
                  className="shrink-0 border-0 bg-primary/10 text-[10px] text-primary"
                >
                  {card.tag}
                </Badge>
              </div>
              <div className="mt-2.5 flex items-center justify-between">
                <Avatar className="h-5 w-5 border-2 border-card">
                  <AvatarFallback className="bg-primary text-[9px] text-primary-foreground">
                    {card.ownerInitials}
                  </AvatarFallback>
                </Avatar>
                <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <TrendingUp className="h-3 w-3" />
                  {card.statusLabel}
                </span>
              </div>
            </div>
          ))
        ) : (
          <div className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground">
            No records yet.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
