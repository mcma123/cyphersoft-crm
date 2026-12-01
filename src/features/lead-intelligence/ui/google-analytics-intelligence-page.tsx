import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BrainCircuit,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Settings2,
} from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { GoogleSourceDiscovery, IntelligenceConnection, IntelligenceReportKey } from "../domain/google-intelligence";
import { googleAdsApiOverviewUrl } from "../domain/google-intelligence-error";
import { useGoogleIntelligence } from "./use-google-intelligence";
import { LeadIntelligenceProviderNav } from "./lead-intelligence-provider-nav";

const reportTabs: Array<{ value: IntelligenceReportKey; label: string; source: "ga4" | "ads" }> = [
  { value: "analytics", label: "Analytics", source: "ga4" },
  { value: "insights", label: "Insights", source: "ads" },
  { value: "brand", label: "Brand Report", source: "ads" },
  { value: "search_terms", label: "Search Terms", source: "ads" },
  { value: "when_where", label: "When & Where Ads Showed", source: "ads" },
];

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function initialRange(days = 30) {
  const end = new Date();
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  return { startDate: isoDate(start), endDate: isoDate(end) };
}

function formatValue(value: number, format: string, currency = "ZAR") {
  if (format === "currency") {
    return new Intl.NumberFormat("en-ZA", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  }
  if (format === "percent") return new Intl.NumberFormat("en-ZA", { style: "percent", maximumFractionDigits: 1 }).format(value);
  return new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 2 }).format(value);
}

function SetupDialog({
  connection,
  discoverSources,
  saveConfiguration,
  reconnectGoogle,
}: {
  connection: IntelligenceConnection;
  discoverSources: () => Promise<GoogleSourceDiscovery>;
  saveConfiguration: (values: any) => Promise<any>;
  reconnectGoogle: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [properties, setProperties] = useState<Array<{ id: string; name: string }>>([]);
  const [customers, setCustomers] = useState<Array<{ id: string; name: string; currencyCode?: string; timeZone?: string }>>([]);
  const [analyticsAccountCount, setAnalyticsAccountCount] = useState<number | null>(null);
  const [propertyId, setPropertyId] = useState(connection.gaPropertyId ?? "");
  const [customerId, setCustomerId] = useState(connection.adsCustomerId ?? "");
  const [brandTerms, setBrandTerms] = useState(connection.brandTerms.join("\n"));

  async function discover() {
    setLoading(true);
    try {
      const result = await discoverSources();
      setProperties(result.properties);
      setCustomers(result.customers);
      setAnalyticsAccountCount(result.analyticsAccountCount);
      if (!propertyId && result.properties[0]) setPropertyId(result.properties[0].id);
      if (!customerId && result.customers[0]) setCustomerId(result.customers[0].id);
    } catch (error) {
      toast.error("Could not load Google data sources", { description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) void discover();
  }, [open]);

  const property = properties.find((item) => item.id === propertyId);
  const customer = customers.find((item) => item.id === customerId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Settings2 className="mr-2 h-4 w-4" />Configure</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Google Intelligence sources</DialogTitle>
          <DialogDescription>Select the shared Google Ads customer. A GA4 property is optional and can be added later.</DialogDescription>
        </DialogHeader>
        {loading ? <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Loading sources from Google…</div> : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>GA4 property (optional)</Label>
              <Select value={propertyId} onValueChange={setPropertyId} disabled={!properties.length}>
                <SelectTrigger><SelectValue placeholder={properties.length ? "Select a property" : "No GA4 properties available"} /></SelectTrigger>
                <SelectContent>{properties.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} ({item.id})</SelectItem>)}</SelectContent>
              </Select>
              {analyticsAccountCount !== null && !properties.length ? (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>GA4 is not connected</AlertTitle>
                  <AlertDescription className="space-y-3">
                    <p>{analyticsAccountCount === 0
                      ? `Google reports that ${connection.providerEmail ?? "the connected account"} cannot access any Google Analytics account.`
                      : "The connected Google Analytics account does not contain an active GA4 property."} Google Ads reports will still work. To add Analytics later, give this account at least Viewer access to the required GA4 property, then reload, or reconnect with a different Google account.</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void reconnectGoogle()}>Reconnect Google</Button>
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>
            <div className="space-y-2"><Label>Google Ads customer</Label><Select value={customerId} onValueChange={setCustomerId}><SelectTrigger><SelectValue placeholder="Select a customer" /></SelectTrigger><SelectContent>{customers.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label htmlFor="brand-terms">Brand terms</Label><Textarea id="brand-terms" rows={5} value={brandTerms} onChange={(event) => setBrandTerms(event.target.value)} placeholder="Company name&#10;brand phrase&#10;website hostname" /><p className="text-xs text-muted-foreground">One term per line. Matching is case-insensitive and uses whole words or phrases.</p></div>
          </div>
        )}
          <DialogFooter><Button variant="outline" onClick={() => void discover()} disabled={loading}>Reload</Button><Button disabled={!customerId || loading} onClick={async () => { try { await saveConfiguration({ gaPropertyId: propertyId || undefined, gaPropertyName: propertyId ? property?.name ?? connection.gaPropertyName ?? propertyId : undefined, adsCustomerId: customerId, adsCustomerName: customer?.name ?? connection.adsCustomerName ?? customerId, adsCurrencyCode: customer?.currencyCode || undefined, adsTimeZone: customer?.timeZone || undefined, brandTerms: brandTerms.split("\n") }); toast.success(propertyId ? "Google Intelligence configured" : "Google Ads Intelligence configured"); setOpen(false); } catch (error) { toast.error("Could not save configuration", { description: error instanceof Error ? error.message : "Please try again." }); } }}>Save sources</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LeadFormSyncAlert({
  connection,
  syncNow,
}: {
  connection: IntelligenceConnection;
  syncNow: () => Promise<{ ran: boolean; reason?: string; created?: number; duplicates?: number }>;
}) {
  const [syncing, setSyncing] = useState(false);
  const lastSynced = connection.leadFormSyncedAt
    ? new Date(connection.leadFormSyncedAt).toLocaleString("en-ZA")
    : "not yet";
  return (
    <Alert variant={connection.leadFormSyncError ? "destructive" : "default"}>
      <RefreshCw className="h-4 w-4" />
      <AlertTitle>Google Ads lead forms → bucket</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          New lead-form sign-ups are added to Leads every 10 minutes, owned by the bucket user. Sign-ups
          whose email or phone is already on a lead are added as a note on that lead. Last synced: {lastSynced}.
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

export function GoogleAnalyticsIntelligencePage() {
  const [reportKey, setReportKey] = useState<IntelligenceReportKey>("insights");
  const [preset, setPreset] = useState("30");
  const [range, setRange] = useState(() => initialRange());
  const page = useGoogleIntelligence(reportKey, range.startDate, range.endDate);

  useEffect(() => {
    const url = new URL(window.location.href);
    const status = url.searchParams.get("status");
    if (status === "connected") toast.success("Google connected", { description: "Choose the GA4 and Ads sources to finish setup." });
    if (status === "denied") toast.error("Google authorization was cancelled.");
    if (status === "error") toast.error("Google connection failed. Please try again.");
    if (status) { url.searchParams.delete("status"); window.history.replaceState({}, "", url); }
  }, []);

  const seriesKeys = useMemo(() => Object.keys(page.report?.series?.[0] ?? {}).filter((key) => key !== "label" && typeof page.report?.series?.[0]?.[key] === "number").slice(0, 3), [page.report?.series]);
  const currency = page.connection?.adsCurrencyCode ?? "ZAR";
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><BrainCircuit className="h-6 w-6" /></div><div><div className="flex items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">Lead Intelligence</h1><Badge variant="secondary">Google</Badge></div><p className="text-sm text-muted-foreground">GA4 and Google Ads performance, insights, search intent, and delivery intelligence.</p></div></div>
          <div className="flex flex-wrap items-center gap-2">
            {page.connection?.providerEmail ? <Badge variant="outline">{page.connection.providerEmail}</Badge> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <SetupDialog connection={page.connection} discoverSources={page.discoverSources} saveConfiguration={page.saveConfiguration} reconnectGoogle={page.connect} /> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <Button variant="outline" onClick={() => void page.connect()}><ExternalLink className="mr-2 h-4 w-4" />Reconnect Google</Button> : null}
            {page.connection?.isAdmin && page.connection.status === "disconnected" ? <Button onClick={() => void page.connect()}><ExternalLink className="mr-2 h-4 w-4" />Connect Google</Button> : null}
            {page.connection?.isAdmin && page.connection.ready ? <Button variant="outline" disabled={page.loading} onClick={() => void page.refresh()}><RefreshCw className={`mr-2 h-4 w-4 ${page.loading ? "animate-spin" : ""}`} />Refresh</Button> : null}
            {page.connection?.isAdmin && page.connection.status !== "disconnected" ? <Button variant="ghost" className="text-destructive" onClick={async () => { if (!window.confirm("Disconnect Google Lead Intelligence and remove its cached reports?")) return; await page.disconnect({}); toast.success("Google Lead Intelligence disconnected"); }}>Disconnect</Button> : null}
          </div>
        </div>

        <LeadIntelligenceProviderNav active="google" />

        {!page.canView && !page.sessionLoading ? <Alert><AlertTriangle className="h-4 w-4" /><AlertTitle>Access unavailable</AlertTitle><AlertDescription>You do not have permission to view Lead Intelligence.</AlertDescription></Alert> : null}
        {page.connection && !page.connection.ready ? <Alert><BarChart3 className="h-4 w-4" /><AlertTitle>{page.connection.status === "disconnected" ? "Google is not connected" : page.connection.status === "reauthorization_required" ? "Google needs to be reconnected" : "Choose a Google Ads customer"}</AlertTitle><AlertDescription>{page.connection.isAdmin ? "Connect the workspace Google account and select a Google Ads customer. GA4 is optional." : "An administrator must finish the workspace Google Ads connection before reports are available."}</AlertDescription></Alert> : null}
        {page.connection?.ready && page.connection.isAdmin ? <LeadFormSyncAlert connection={page.connection} syncNow={page.syncLeadFormsNow} /> : null}
        {page.connection?.ready && !page.connection.hasGa4 ? <Alert><BarChart3 className="h-4 w-4" /><AlertTitle>Google Ads-only mode</AlertTitle><AlertDescription>Google Ads reporting is available. Connect a GA4 property later if you also want website Analytics reports.</AlertDescription></Alert> : null}

        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 p-4">
            <div className="min-w-44 space-y-1.5"><Label>Date range</Label><Select value={preset} onValueChange={(value) => { setPreset(value); if (value !== "custom") setRange(initialRange(Number(value))); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem><SelectItem value="90">Last 90 days</SelectItem><SelectItem value="custom">Custom</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5"><Label>From</Label><Input type="date" value={range.startDate} disabled={preset !== "custom"} onChange={(event) => setRange((current) => ({ ...current, startDate: event.target.value }))} /></div>
            <div className="space-y-1.5"><Label>To</Label><Input type="date" value={range.endDate} disabled={preset !== "custom"} onChange={(event) => setRange((current) => ({ ...current, endDate: event.target.value }))} /></div>
            {page.report?.generatedAt ? <p className="ml-auto text-xs text-muted-foreground">Updated {new Date(page.report.generatedAt).toLocaleString("en-ZA")}{page.report.stale ? " · cached" : ""}</p> : null}
          </CardContent>
        </Card>

        <Tabs value={reportKey} onValueChange={(value) => setReportKey(value as IntelligenceReportKey)}><TabsList className="h-auto w-full flex-wrap justify-start">{reportTabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value} disabled={tab.source === "ga4" && !page.connection?.hasGa4}>{tab.label}</TabsTrigger>)}</TabsList></Tabs>

        {page.error ? <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertTitle>{page.error.code === "google_ads_project_access_required" ? "Google Ads production access required" : "Report unavailable"}</AlertTitle><AlertDescription className="space-y-2"><p>{page.error.message}</p>{page.error.code === "google_ads_project_access_required" && page.connection?.isAdmin ? <Button asChild size="sm" variant="outline"><a href={googleAdsApiOverviewUrl(page.error.projectNumber)} target="_blank" rel="noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Open Google Ads API Overview</a></Button> : null}{page.error.requestId ? <p className="text-xs">Google request ID: {page.error.requestId}</p> : null}</AlertDescription></Alert> : null}
        {page.report?.warning ? <Alert><AlertTriangle className="h-4 w-4" /><AlertTitle>Cached data</AlertTitle><AlertDescription>{page.report.warning}</AlertDescription></Alert> : null}
        {page.loading && !page.report ? <Card><CardContent className="flex items-center justify-center gap-2 py-20 text-muted-foreground"><LoaderCircle className="h-5 w-5 animate-spin" />Loading data from Google…</CardContent></Card> : null}

        {page.report ? <>
          {page.report.notice ? <p className="text-sm text-muted-foreground">{page.report.notice}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{page.report.kpis.map((kpi) => <Card key={kpi.label}><CardHeader className="pb-2"><CardDescription>{kpi.label}</CardDescription><CardTitle className="text-2xl">{formatValue(kpi.value, kpi.format, currency)}</CardTitle>{kpi.change !== undefined && kpi.change !== null ? <div className={`flex items-center text-xs ${kpi.change >= 0 ? "text-emerald-600" : "text-amber-600"}`}>{kpi.change >= 0 ? <ArrowUpRight className="mr-1 h-3.5 w-3.5" /> : <ArrowDownRight className="mr-1 h-3.5 w-3.5" />}{Math.abs(kpi.change).toFixed(1)}% vs prior period</div> : null}</CardHeader></Card>)}</div>
          {page.report.insights?.length ? <div className="grid gap-3 md:grid-cols-2">{page.report.insights.map((insight) => <Card key={insight.title}><CardHeader><div className="flex items-center justify-between gap-2"><CardTitle className="text-base">{insight.title}</CardTitle><Badge variant={insight.tone === "positive" ? "default" : "secondary"}>{insight.source}</Badge></div><CardDescription>{insight.description}</CardDescription></CardHeader></Card>)}</div> : null}
          {page.report.series?.length ? <Card><CardHeader><CardTitle>Performance trend</CardTitle><CardDescription>Daily or segment-level data returned by Google.</CardDescription></CardHeader><CardContent className="h-80"><ResponsiveContainer width="100%" height="100%"><LineChart data={page.report.series}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={24} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Legend />{seriesKeys.map((key, index) => <Line key={key} type="monotone" dataKey={key} stroke={["#2563eb", "#10b981", "#f59e0b"][index]} strokeWidth={2} dot={false} />)}</LineChart></ResponsiveContainer></CardContent></Card> : null}
          {page.report.tables.map((table) => <Card key={table.title}><CardHeader><CardTitle>{table.title}</CardTitle></CardHeader><CardContent className="overflow-x-auto"><Table><TableHeader><TableRow>{table.columns.map((column) => <TableHead key={column}>{column}</TableHead>)}</TableRow></TableHeader><TableBody>{table.rows.map((row, rowIndex) => <TableRow key={`${table.title}-${rowIndex}`}>{row.map((cell, cellIndex) => <TableCell key={cellIndex} className={cellIndex === 0 ? "font-medium" : ""}>{typeof cell === "number" ? new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 2 }).format(cell) : cell}</TableCell>)}</TableRow>)}{!table.rows.length ? <TableRow><TableCell colSpan={table.columns.length} className="py-8 text-center text-muted-foreground">Google returned no rows for this period.</TableCell></TableRow> : null}</TableBody></Table></CardContent></Card>)}
        </> : null}
      </div>
    </AppShell>
  );
}
