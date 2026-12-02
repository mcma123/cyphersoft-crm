import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  Facebook,
  LoaderCircle,
  RefreshCw,
  Settings2,
} from "lucide-react";
import {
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
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MetaAdAccount, MetaIntelligenceConnection, MetaMetricRow } from "../domain/meta-intelligence";
import { LeadIntelligenceProviderNav } from "./lead-intelligence-provider-nav";
import { useMetaIntelligence } from "./use-meta-intelligence";

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function initialRange(days = 30) {
  const end = new Date();
  return { startDate: isoDate(new Date(end.getTime() - (days - 1) * 86_400_000)), endDate: isoDate(end) };
}

function formatValue(value: number, format: string, currency = "ZAR") {
  if (format === "currency") return new Intl.NumberFormat("en-ZA", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  if (format === "percent") return new Intl.NumberFormat("en-ZA", { style: "percent", maximumFractionDigits: 2 }).format(value);
  return new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 2 }).format(value);
}

function connectionAlertTitle(status: MetaIntelligenceConnection["status"]) {
  if (status === "disconnected") return "Meta is not connected";
  if (status === "reauthorization_required") return "Meta needs to be reconnected";
  if (status === "access_blocked") return "Meta API access is blocked";
  return "Choose the ad account";
}

function connectionAlertDescription(connection: MetaIntelligenceConnection) {
  if (connection.status === "access_blocked") {
    return connection.isAdmin
      ? "Open the Meta App Dashboard and Business Support Home or Account Quality, resolve the API restriction, confirm the app is Live with ads_read access, then reconnect Meta."
      : "Meta has blocked the workspace integration. An administrator must resolve the restriction in Meta and reconnect the account.";
  }
  return connection.isAdmin
    ? "Connect the company Meta account and select one accessible ad account."
    : "An administrator must finish the workspace Meta connection before reports are available.";
}

function AccountSetupDialog({
  connection,
  discover,
  save,
}: {
  connection: MetaIntelligenceConnection;
  discover: () => Promise<{ accounts: MetaAdAccount[] }>;
  save: (input: { adAccountId: string; adAccountName: string; currencyCode?: string; timeZone?: string }) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<MetaAdAccount[]>([]);
  const [accountId, setAccountId] = useState(connection.adAccountId ?? "");

  async function loadAccounts() {
    setLoading(true);
    try {
      const result = await discover();
      setAccounts(result.accounts);
      if (!accountId && result.accounts[0]) setAccountId(result.accounts[0].id);
    } catch (error) {
      toast.error("Could not load Meta ad accounts", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) void loadAccounts();
  }, [open]);

  const selected = accounts.find((account) => account.id === accountId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Settings2 className="mr-2 h-4 w-4" />Configure</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Meta Ads source</DialogTitle>
          <DialogDescription>Select the company ad account used by the shared dashboard.</DialogDescription>
        </DialogHeader>
        {loading ? <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Loading accounts from Meta…</div> : (
          <div className="space-y-2 py-3">
            <Label>Ad account</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger><SelectValue placeholder="Select an ad account" /></SelectTrigger>
              <SelectContent>{accounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name} ({account.currencyCode || "currency unavailable"}){account.active ? "" : " · inactive"}</SelectItem>)}</SelectContent>
            </Select>
            {!accounts.length ? <p className="text-sm text-muted-foreground">No ad accounts were returned. Confirm that the connected Meta user has access in Business Suite.</p> : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => void loadAccounts()} disabled={loading}>Reload</Button>
          <Button disabled={!selected || loading} onClick={async () => {
            if (!selected) return;
            try {
              await save({ adAccountId: selected.id, adAccountName: selected.name, currencyCode: selected.currencyCode || undefined, timeZone: selected.timeZone || undefined });
              toast.success("Meta ad account configured");
              setOpen(false);
            } catch (error) {
              toast.error("Could not save Meta configuration", { description: error instanceof Error ? error.message : "Please try again." });
            }
          }}>Save account</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BreakdownCard({ title, description, rows, currency }: { title: string; description: string; rows: MetaMetricRow[]; currency: string }) {
  const chartRows = useMemo(() => rows.slice().sort((a, b) => b.reach - a.reach).slice(0, 12), [rows]);
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
      <CardContent className="space-y-5">
        {chartRows.length ? <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} layout="vertical" margin={{ left: 20 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="label" width={125} tick={{ fontSize: 10 }} /><Tooltip formatter={(value: number, name: string) => name === "spend" ? formatValue(value, "currency", currency) : formatValue(value, "number")} /><Legend /><Bar dataKey="reach" name="Viewers" fill="#1877f2" radius={[0, 4, 4, 0]} /><Bar dataKey="engagements" name="Engagements" fill="#0F2A4D" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div> : <p className="py-12 text-center text-sm text-muted-foreground">Meta returned no breakdown data for this period.</p>}
        <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Segment</TableHead><TableHead>Views</TableHead><TableHead>Viewers</TableHead><TableHead>Engagements</TableHead><TableHead>Spend</TableHead></TableRow></TableHeader><TableBody>{rows.slice(0, 30).map((row) => <TableRow key={row.label}><TableCell className="font-medium capitalize">{row.label}</TableCell><TableCell>{formatValue(row.impressions, "number")}</TableCell><TableCell>{formatValue(row.reach, "number")}</TableCell><TableCell>{formatValue(row.engagements, "number")}</TableCell><TableCell>{formatValue(row.spend, "currency", currency)}</TableCell></TableRow>)}</TableBody></Table></div>
      </CardContent>
    </Card>
  );
}

function MetaLeadFormSyncAlert({
  connection,
  syncNow,
}: {
  connection: MetaIntelligenceConnection;
  syncNow: () => Promise<{ ran: boolean; reason?: string; created?: number; duplicates?: number }>;
}) {
  const [syncing, setSyncing] = useState(false);
  const lastSynced = connection.leadFormSyncedAt
    ? new Date(connection.leadFormSyncedAt).toLocaleString("en-ZA")
    : "not yet";
  if (!connection.leadFormsAllowed) {
    return (
      <Alert>
        <RefreshCw className="h-4 w-4" />
        <AlertTitle>Meta lead forms → bucket</AlertTitle>
        <AlertDescription>
          To bring Meta lead ad sign-ups into Leads, click <strong>Reconnect Meta</strong> and allow lead access. The
          Meta app needs the leads_retrieval permission, and the person connecting needs Leads Access on the
          Facebook Page (Business Settings → Integrations → Leads Access).
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant={connection.leadFormSyncError ? "destructive" : "default"}>
      <RefreshCw className="h-4 w-4" />
      <AlertTitle>Meta lead forms → bucket</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          New Meta lead ad sign-ups are added to Leads every 10 minutes with Lead Source "Meta", owned by the
          bucket user. Sign-ups whose email or phone is already on a lead are added as a note on that lead.
          Last synced: {lastSynced}.
        </p>
        {connection.leadFormSyncError ? <p>Last error: {connection.leadFormSyncError}</p> : null}
        <Button
          size="sm"
          variant="outline"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            try {
              const result = await syncNow();
              if (!result.ran) toast.info("Lead forms not synced", { description: result.reason });
              else toast.success("Lead forms synced", { description: `${result.created ?? 0} new lead(s), ${result.duplicates ?? 0} matched existing lead(s).` });
            } catch (error) {
              toast.error("Lead form sync failed", { description: error instanceof Error ? error.message : "Please try again." });
            } finally {
              setSyncing(false);
            }
          }}
        >
          {syncing ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Sync now
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function MetaAdsIntelligencePage() {
  const [preset, setPreset] = useState("30");
  const [range, setRange] = useState(() => initialRange());
  const page = useMetaIntelligence(range.startDate, range.endDate);
  const currency = page.connection?.currencyCode ?? "ZAR";

  useEffect(() => {
    const url = new URL(window.location.href);
    const status = url.searchParams.get("status");
    if (status === "connected") toast.success("Meta connected", { description: "Select the ad account to finish setup." });
    if (status === "denied") toast.error("Meta authorization was cancelled.");
    if (status === "error") toast.error("Meta connection failed. Check the app settings and callback URL.");
    if (status) { url.searchParams.delete("status"); window.history.replaceState({}, "", url); }
  }, []);

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1877f2]/10 text-[#1877f2]"><Facebook className="h-6 w-6" /></div><div><div className="flex items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">Lead Intelligence</h1><Badge variant="secondary">Meta Ads</Badge></div><p className="text-sm text-muted-foreground">Paid advertising reach, spend, engagement, audience, placement, and location analytics.</p></div></div>
          <div className="flex flex-wrap items-center gap-2">
            {page.connection?.providerDisplayName ? <Badge variant="outline">{page.connection.providerDisplayName}</Badge> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <AccountSetupDialog connection={page.connection} discover={page.discoverAdAccounts} save={page.saveConfiguration} /> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <Button variant="outline" onClick={() => void page.connect()}><ExternalLink className="mr-2 h-4 w-4" />Reconnect Meta</Button> : null}
            {page.connection?.isAdmin && page.connection.status === "disconnected" ? <Button onClick={() => void page.connect()}><ExternalLink className="mr-2 h-4 w-4" />Connect Meta</Button> : null}
            {page.connection?.isAdmin && page.connection.ready ? <Button variant="outline" disabled={page.loading} onClick={() => void page.refresh()}><RefreshCw className={`mr-2 h-4 w-4 ${page.loading ? "animate-spin" : ""}`} />Refresh</Button> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <Button variant="ghost" className="text-destructive" onClick={async () => { if (!window.confirm("Disconnect Meta Ads Intelligence and remove its cached reports?")) return; await page.disconnect({}); toast.success("Meta Ads Intelligence disconnected"); }}>Disconnect</Button> : null}
          </div>
        </div>

        <LeadIntelligenceProviderNav active="meta" />

        {!page.canView && !page.sessionLoading ? <Alert><AlertTriangle className="h-4 w-4" /><AlertTitle>Access unavailable</AlertTitle><AlertDescription>You do not have permission to view Lead Intelligence.</AlertDescription></Alert> : null}
        {page.connection?.ready && page.connection.isAdmin ? <MetaLeadFormSyncAlert connection={page.connection} syncNow={() => page.syncLeadFormsNow({})} /> : null}
        {page.connection && !page.connection.ready ? <Alert><Facebook className="h-4 w-4" /><AlertTitle>{connectionAlertTitle(page.connection.status)}</AlertTitle><AlertDescription>{connectionAlertDescription(page.connection)}</AlertDescription></Alert> : null}

        <Card><CardContent className="flex flex-wrap items-end gap-3 p-4"><div className="min-w-44 space-y-1.5"><Label>Date range</Label><Select value={preset} onValueChange={(value) => { setPreset(value); if (value !== "custom") setRange(initialRange(Number(value))); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem><SelectItem value="90">Last 90 days</SelectItem><SelectItem value="custom">Custom</SelectItem></SelectContent></Select></div><div className="space-y-1.5"><Label>From</Label><Input type="date" value={range.startDate} disabled={preset !== "custom"} onChange={(event) => setRange((current) => ({ ...current, startDate: event.target.value }))} /></div><div className="space-y-1.5"><Label>To</Label><Input type="date" value={range.endDate} disabled={preset !== "custom"} onChange={(event) => setRange((current) => ({ ...current, endDate: event.target.value }))} /></div>{page.report?.generatedAt ? <p className="ml-auto text-xs text-muted-foreground">Updated {new Date(page.report.generatedAt).toLocaleString("en-ZA")}{page.report.stale ? " · cached" : ""}</p> : null}</CardContent></Card>

        {page.error ? <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertTitle>Report unavailable</AlertTitle><AlertDescription>{page.error}</AlertDescription></Alert> : null}
        {page.report?.warning ? <Alert><AlertTriangle className="h-4 w-4" /><AlertTitle>Cached data</AlertTitle><AlertDescription>{page.report.warning}</AlertDescription></Alert> : null}
        {page.loading && !page.report ? <Card><CardContent className="flex items-center justify-center gap-2 py-20 text-muted-foreground"><LoaderCircle className="h-5 w-5 animate-spin" />Loading data from Meta…</CardContent></Card> : null}

        {page.report ? <>
          <p className="text-sm text-muted-foreground">{page.report.notice}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">{page.report.kpis.map((kpi) => <Card key={kpi.label}><CardHeader className="pb-2"><CardDescription>{kpi.label}</CardDescription><CardTitle className="text-2xl">{formatValue(kpi.value, kpi.format, currency)}</CardTitle>{kpi.change !== null ? <div className={`flex items-center text-xs ${kpi.change >= 0 ? "text-emerald-600" : "text-amber-600"}`}>{kpi.change >= 0 ? <ArrowUpRight className="mr-1 h-3.5 w-3.5" /> : <ArrowDownRight className="mr-1 h-3.5 w-3.5" />}{Math.abs(kpi.change).toFixed(1)}% vs prior period</div> : <p className="text-xs text-muted-foreground">No prior-period baseline</p>}</CardHeader></Card>)}</div>
          <Card><CardHeader><CardTitle>Performance trend</CardTitle><CardDescription>Daily views, unique viewers, and paid post engagements.</CardDescription></CardHeader><CardContent className="h-80"><ResponsiveContainer width="100%" height="100%"><LineChart data={page.report.series}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Legend /><Line type="monotone" dataKey="impressions" name="Views" stroke="#1877f2" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="reach" name="Viewers" stroke="#10b981" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="engagements" name="Engagements" stroke="#0F2A4D" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></CardContent></Card>
          <Card><CardHeader><CardTitle>Recent ads statistics</CardTitle><CardDescription>The ten most recently created ads and their performance during the selected period.</CardDescription></CardHeader><CardContent className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Ad</TableHead><TableHead>Campaign</TableHead><TableHead>Status</TableHead><TableHead>Views</TableHead><TableHead>Viewers</TableHead><TableHead>Engagements</TableHead><TableHead>Clicks</TableHead><TableHead>Spend</TableHead><TableHead>CTR</TableHead></TableRow></TableHeader><TableBody>{page.report.recentAds.map((ad) => <TableRow key={ad.id}><TableCell className="min-w-48 font-medium"><div>{ad.name}</div><div className="text-xs font-normal text-muted-foreground">{ad.createdAt ? new Date(ad.createdAt).toLocaleDateString("en-ZA") : ""}</div></TableCell><TableCell>{ad.campaign}</TableCell><TableCell><Badge variant="outline" className="capitalize">{ad.status.toLowerCase()}</Badge></TableCell><TableCell>{formatValue(ad.impressions, "number")}</TableCell><TableCell>{formatValue(ad.reach, "number")}</TableCell><TableCell>{formatValue(ad.engagements, "number")}</TableCell><TableCell>{formatValue(ad.clicks, "number")}</TableCell><TableCell>{formatValue(ad.spend, "currency", currency)}</TableCell><TableCell>{formatValue(ad.ctr / 100, "percent")}</TableCell></TableRow>)}{!page.report.recentAds.length ? <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Meta returned no ads for this account.</TableCell></TableRow> : null}</TableBody></Table></CardContent></Card>
          <div className="grid gap-5 xl:grid-cols-2"><BreakdownCard title="Audience" description="Aggregate unique reach by age and gender." rows={page.report.audience} currency={currency} /><BreakdownCard title="Placements" description="Performance by Meta platform and placement position." rows={page.report.placements} currency={currency} /><BreakdownCard title="Countries" description="Advertising performance by viewer country." rows={page.report.countries} currency={currency} /><BreakdownCard title="Locations" description="Advertising performance by viewer region." rows={page.report.regions} currency={currency} /></div>
        </> : null}
      </div>
    </AppShell>
  );
}
