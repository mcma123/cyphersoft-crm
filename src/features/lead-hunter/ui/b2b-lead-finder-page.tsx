import { useMemo, useState, type KeyboardEvent } from "react";
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Hash,
  Linkedin,
  LoaderCircle,
  Mail,
  MapPin,
  Search,
  UserPlus,
  UserSearch,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  COMPANY_SIZES,
  DEPARTMENTS,
  MAX_RESULTS_PER_SEARCH,
  SENIORITIES,
  estimateCostUsd,
  type B2bFilters,
} from "../../../../convex/leadHunter.lib";
import { LeadHunterNav } from "./lead-hunter-nav";
import { useB2bLeadFinder } from "./use-b2b-lead-finder";

type Prospect = Doc<"lead_hunter_prospects">;
type ListKey =
  | "jobTitles"
  | "excludeJobTitles"
  | "personLocations"
  | "companyLocations"
  | "companyDomains"
  | "industries"
  | "companyKeywords"
  | "seniorities"
  | "departments"
  | "companySizes";

const EMPTY_FILTERS: B2bFilters = {
  jobTitles: [],
  excludeJobTitles: [],
  titleMatch: "CONTAINS",
  seniorities: [],
  departments: [],
  personLocations: [],
  companyLocations: [],
  companyDomains: [],
  industries: [],
  companySizes: [],
  companyKeywords: [],
  emailMode: "verified",
  maxResults: 25,
};

function formatUsd(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 4 : 2 }).format(value);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-ZA").format(value);
}

/** Tag input: Enter or comma adds a value; pasted comma/line lists are split. */
function TagInput({
  label,
  placeholder,
  values,
  onChange,
  hint,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (values: string[]) => void;
  hint?: string;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const parts = raw.split(/[,\n;]/).map((part) => part.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...values];
    for (const part of parts) if (!next.some((value) => value.toLowerCase() === part.toLowerCase())) next.push(part);
    onChange(next);
    setDraft("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  };
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border bg-background px-2 py-1.5 focus-within:ring-1 focus-within:ring-ring">
        {values.map((value) => (
          <Badge key={value} variant="secondary" className="gap-1 pr-1 font-normal">
            {value}
            <button
              type="button"
              className="rounded-sm opacity-60 hover:opacity-100"
              aria-label={`Remove ${value}`}
              onClick={() => onChange(values.filter((item) => item !== value))}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        <input
          className="min-w-32 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          value={draft}
          placeholder={values.length ? "" : placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => add(draft)}
          onPaste={(event) => {
            const text = event.clipboardData.getData("text");
            if (/[,\n;]/.test(text)) {
              event.preventDefault();
              add(text);
            }
          }}
        />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ChipGroup({
  label,
  options,
  values,
  onChange,
}: {
  label: string;
  options: readonly string[];
  values: string[];
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        {values.length ? (
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => onChange([])}>
            Clear
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const selected = values.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(selected ? values.filter((value) => value !== option) : [...values, option])}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs transition-colors",
                selected ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: Doc<"lead_hunter_searches">["status"] }) {
  if (status === "running") {
    return (
      <Badge variant="secondary" className="gap-1">
        <LoaderCircle className="h-3 w-3 animate-spin" />Running
      </Badge>
    );
  }
  if (status === "succeeded") {
    return (
      <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-600">
        <CheckCircle2 className="h-3 w-3" />Done
      </Badge>
    );
  }
  if (status === "aborted") return <Badge variant="outline">Cancelled</Badge>;
  return <Badge variant="destructive">Failed</Badge>;
}

function searchSummary(input: B2bFilters) {
  const parts = [
    input.jobTitles?.join(", "),
    input.seniorities?.join(", "),
    input.departments?.join(", "),
    input.personLocations?.join(", "),
    input.industries?.join(", "),
    input.companyDomains?.length ? `${input.companyDomains.length} domain(s)` : undefined,
    input.companySizes?.length ? `${input.companySizes.join(", ")} staff` : undefined,
  ].filter(Boolean);
  return parts.join(" · ") || "All filters";
}

function ProspectSheet({ prospect, onClose }: { prospect: Prospect | null; onClose: () => void }) {
  const location = prospect ? [prospect.city, prospect.state, prospect.country].filter(Boolean).join(", ") : "";
  const rows: [string, string | number | undefined][] = prospect
    ? [
        ["Job title", prospect.jobTitle],
        ["Seniority", prospect.seniority],
        ["Department", prospect.departments],
        ["In role since", prospect.jobStartDate],
        ["Location", location || undefined],
        ["Email", prospect.email],
        ["Email status", prospect.emailStatus],
      ]
    : [];
  const companyRows: [string, string | number | undefined][] = prospect
    ? [
        ["Company", prospect.companyName],
        ["Website", prospect.companyDomain],
        ["Industry", prospect.companyIndustry],
        ["Size", prospect.companySize],
        ["Employees", prospect.companyEmployeeCount],
        ["Country", prospect.companyCountry],
      ]
    : [];
  return (
    <Sheet open={prospect !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {prospect ? (
          <>
            <SheetHeader>
              <SheetTitle>{prospect.fullName}</SheetTitle>
              <SheetDescription>
                {[prospect.jobTitle, prospect.companyName].filter(Boolean).join(" at ")}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex flex-wrap gap-2">
              {prospect.linkedinUrl ? (
                <Button asChild size="sm" variant="outline">
                  <a href={prospect.linkedinUrl} target="_blank" rel="noreferrer">
                    <Linkedin className="mr-2 h-4 w-4" />LinkedIn profile
                  </a>
                </Button>
              ) : null}
              {prospect.email ? (
                <Button asChild size="sm" variant="outline">
                  <a href={`mailto:${prospect.email}`}>
                    <Mail className="mr-2 h-4 w-4" />Email
                  </a>
                </Button>
              ) : null}
              {prospect.importedLeadId ? <Badge variant="secondary">In CRM</Badge> : null}
            </div>
            <h3 className="mt-6 text-sm font-semibold">Person</h3>
            <dl className="mt-2 space-y-2 text-sm">
              {rows.filter(([, value]) => value !== undefined && value !== "").map(([label, value]) => (
                <div key={label} className="grid grid-cols-3 gap-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="col-span-2 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            <h3 className="mt-6 text-sm font-semibold">Company</h3>
            <dl className="mt-2 space-y-2 text-sm">
              {companyRows.filter(([, value]) => value !== undefined && value !== "").map(([label, value]) => (
                <div key={label} className="grid grid-cols-3 gap-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="col-span-2 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            {prospect.companyLinkedinUrl ? (
              <Button asChild size="sm" variant="link" className="mt-2 px-0">
                <a href={prospect.companyLinkedinUrl} target="_blank" rel="noreferrer">
                  <Linkedin className="mr-2 h-4 w-4" />Company LinkedIn
                </a>
              </Button>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function B2bLeadFinderPage() {
  const page = useB2bLeadFinder();
  const [filters, setFilters] = useState<B2bFilters>(EMPTY_FILTERS);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selected, setSelected] = useState<Set<Id<"lead_hunter_prospects">>>(new Set());
  const [openProspect, setOpenProspect] = useState<Prospect | null>(null);

  const setList = (key: ListKey) => (values: string[]) => {
    setFilters((current) => ({ ...current, [key]: values }));
    page.setCountTotal(null);
  };
  const update = (patch: Partial<B2bFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    page.setCountTotal(null);
  };

  const maxResults = filters.maxResults ?? 25;
  const estimate = estimateCostUsd(maxResults, filters.emailMode ?? "verified");
  const hasFilter = [
    filters.jobTitles,
    filters.seniorities,
    filters.departments,
    filters.personLocations,
    filters.companyLocations,
    filters.companyDomains,
    filters.industries,
    filters.companySizes,
    filters.companyKeywords,
  ].some((list) => (list?.length ?? 0) > 0);

  const prospects = page.prospects.results;
  const selectable = useMemo(() => prospects.filter((prospect) => !prospect.importedLeadId), [prospects]);
  const allSelected = selectable.length > 0 && selectable.every((prospect) => selected.has(prospect._id));

  if (!page.canView && !page.sessionLoading) return <NoAccess moduleName="Lead Hunter" />;

  const toggle = (id: Id<"lead_hunter_prospects">) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runSearch = async () => {
    setConfirmOpen(false);
    const started = await page.start(filters);
    if (started) setSelected(new Set());
  };

  const importSelected = async () => {
    const ok = await page.importAsLeads([...selected]);
    if (ok) setSelected(new Set());
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-6 md:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UserSearch className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Lead Hunter</h1>
              <Badge variant="secondary">B2B Lead Finder</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Find key decision makers by role, seniority, location and company, with verified work emails and LinkedIn profiles.
            </p>
          </div>
        </div>

        <LeadHunterNav active="b2b" />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card>
            <CardHeader>
              <CardTitle>Who are you looking for?</CardTitle>
              <CardDescription>
                Type a value and press Enter. Count matches for free before you run a paid search.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <TagInput label="Job titles" placeholder="e.g. CEO, Head of Sales" values={filters.jobTitles ?? []} onChange={setList("jobTitles")} />
                <TagInput label="Exclude job titles" placeholder="e.g. Intern, Assistant" values={filters.excludeJobTitles ?? []} onChange={setList("excludeJobTitles")} />
                <div className="space-y-1.5">
                  <Label>Title matching</Label>
                  <Select value={filters.titleMatch ?? "CONTAINS"} onValueChange={(value) => update({ titleMatch: value })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CONTAINS">Contains every word (default)</SelectItem>
                      <SelectItem value="SMART">Smart: related roles and synonyms (broader)</SelectItem>
                      <SelectItem value="EXACT">Exact title only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <TagInput
                  label="Person location"
                  placeholder="e.g. South Africa"
                  values={filters.personLocations ?? []}
                  onChange={setList("personLocations")}
                  hint={'Country, "Province, Country" or "City, Province, Country".'}
                />
              </div>

              <ChipGroup label="Seniority" options={SENIORITIES} values={filters.seniorities ?? []} onChange={setList("seniorities")} />
              <ChipGroup label="Department" options={DEPARTMENTS} values={filters.departments ?? []} onChange={setList("departments")} />

              <div className="grid gap-4 md:grid-cols-2">
                <TagInput label="Industries" placeholder="e.g. Software Development" values={filters.industries ?? []} onChange={setList("industries")} hint="LinkedIn-style industry names. A misspelt one fails the search with suggestions." />
                <TagInput label="Company keywords" placeholder="e.g. payments, logistics" values={filters.companyKeywords ?? []} onChange={setList("companyKeywords")} />
                <TagInput label="Company location" placeholder="e.g. Gauteng, South Africa" values={filters.companyLocations ?? []} onChange={setList("companyLocations")} />
                <TagInput label="Company domains" placeholder="e.g. acme.co.za" values={filters.companyDomains ?? []} onChange={setList("companyDomains")} hint="Only people at these companies (max 100)." />
              </div>

              <ChipGroup label="Company size (employees)" options={COMPANY_SIZES} values={filters.companySizes ?? []} onChange={setList("companySizes")} />

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lh-max-per-company">Max people per company</Label>
                  <Input
                    id="lh-max-per-company"
                    type="number"
                    min={1}
                    max={100}
                    placeholder="No limit"
                    value={filters.maxPerCompany ?? ""}
                    onChange={(event) => update({ maxPerCompany: event.target.value ? Number(event.target.value) : undefined })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Emails</Label>
                  <Select value={filters.emailMode ?? "verified"} onValueChange={(value) => update({ emailMode: value })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="verified">Verified work email only</SelectItem>
                      <SelectItem value="none">No emails (cheaper)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lh-max-results">Max leads</Label>
                  <Input
                    id="lh-max-results"
                    type="number"
                    min={1}
                    max={MAX_RESULTS_PER_SEARCH}
                    value={maxResults}
                    onChange={(event) => update({ maxResults: Math.min(MAX_RESULTS_PER_SEARCH, Math.max(1, Number(event.target.value) || 1)) })}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button variant="outline" disabled={!hasFilter || page.counting} onClick={() => void page.count(filters)}>
                  {page.counting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Hash className="mr-2 h-4 w-4" />}
                  Count matches (free)
                </Button>
                <Button disabled={!hasFilter || !page.canSearch || page.starting} onClick={() => setConfirmOpen(true)}>
                  {page.starting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                  Find leads
                </Button>
                <Button variant="ghost" onClick={() => { setFilters(EMPTY_FILTERS); page.setCountTotal(null); }}>
                  Reset
                </Button>
                {page.countTotal !== null ? (
                  <span className="text-sm">
                    <strong>{formatNumber(page.countTotal)}</strong> people match
                    {filters.emailMode !== "none" ? " (some may have no verified email)" : ""}.
                  </span>
                ) : null}
                <span className="ml-auto text-xs text-muted-foreground">
                  Up to {formatNumber(maxResults)} leads · max {formatUsd(estimate)}
                </span>
              </div>
              {!hasFilter ? (
                <p className="text-xs text-muted-foreground">Add at least one filter, such as a job title, seniority or location.</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Searches</CardTitle>
              <CardDescription>Recent B2B Lead Finder runs. Pick one to see its people.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {page.searches === undefined ? (
                <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" />Loading…
                </div>
              ) : page.searches.length === 0 ? (
                <p className="py-6 text-sm text-muted-foreground">No searches yet.</p>
              ) : (
                <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
                  {page.searches.map((search) => (
                    <div
                      key={search._id}
                      role="button"
                      tabIndex={0}
                      onClick={() => { page.setSelectedSearchId(search._id); setSelected(new Set()); }}
                      onKeyDown={(event) => { if (event.key === "Enter") { page.setSelectedSearchId(search._id); setSelected(new Set()); } }}
                      className={cn(
                        "w-full cursor-pointer rounded-md border p-3 text-left transition-colors hover:bg-muted/60",
                        page.selectedSearchId === search._id && "border-primary bg-primary/5",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 text-sm font-medium">{searchSummary(search.input)}</p>
                        <StatusBadge status={search.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{formatNumber(search.resultCount)} people</span>
                        <span>{new Date(search.createdAt).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })}</span>
                        <span>{search.createdByName}</span>
                      </div>
                      {search.errorMessage ? <p className="mt-1 text-xs text-destructive">{search.errorMessage}</p> : null}
                      {search.status === "running" && search.canManage ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mt-1 h-7 px-2 text-xs"
                          onClick={(event) => { event.stopPropagation(); void page.abort(search._id); }}
                        >
                          <Ban className="mr-1 h-3 w-3" />Cancel
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {page.selectedSearch ? (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle>Decision makers</CardTitle>
                <CardDescription>{searchSummary(page.selectedSearch.input)}</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {selected.size ? <span className="text-sm text-muted-foreground">{selected.size} selected</span> : null}
                <Button disabled={!selected.size || page.importing} onClick={() => void importSelected()}>
                  {page.importing ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                  Add to Leads
                </Button>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {page.selectedSearch.status === "running" ? (
                <Alert className="mb-4">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  <AlertTitle>Searching…</AlertTitle>
                  <AlertDescription>
                    Apify is building this list. People appear here when the run finishes; you can leave this page.
                  </AlertDescription>
                </Alert>
              ) : null}
              {page.selectedSearch.status === "failed" ? (
                <Alert variant="destructive" className="mb-4">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Search failed</AlertTitle>
                  <AlertDescription>{page.selectedSearch.errorMessage ?? "The Apify run failed."}</AlertDescription>
                </Alert>
              ) : null}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allSelected}
                        disabled={!selectable.length}
                        aria-label="Select all"
                        onCheckedChange={(checked) =>
                          setSelected(checked ? new Set(selectable.map((prospect) => prospect._id)) : new Set())
                        }
                      />
                    </TableHead>
                    <TableHead>Person</TableHead>
                    <TableHead>Seniority</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="w-12">LinkedIn</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {prospects.map((prospect) => (
                    <TableRow key={prospect._id} className="cursor-pointer" onClick={() => setOpenProspect(prospect)}>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        {prospect.importedLeadId ? (
                          <Badge variant="secondary" className="whitespace-nowrap text-[10px]">In CRM</Badge>
                        ) : (
                          <Checkbox
                            checked={selected.has(prospect._id)}
                            aria-label={`Select ${prospect.fullName}`}
                            onCheckedChange={() => toggle(prospect._id)}
                          />
                        )}
                      </TableCell>
                      <TableCell className="min-w-48">
                        <div className="font-medium">{prospect.fullName}</div>
                        <div className="text-xs text-muted-foreground">{prospect.jobTitle}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">{prospect.seniority}</div>
                        <div className="text-xs text-muted-foreground">{prospect.departments}</div>
                      </TableCell>
                      <TableCell className="min-w-44">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Building2 className="h-3.5 w-3.5 text-muted-foreground" />{prospect.companyName ?? "-"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {[prospect.companyIndustry, prospect.companySize ? `${prospect.companySize} staff` : undefined].filter(Boolean).join(" · ")}
                        </div>
                      </TableCell>
                      <TableCell>
                        {prospect.email ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm">{prospect.email}</span>
                            {prospect.emailStatus === "verified" ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Verified" />
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {[prospect.city, prospect.country].filter(Boolean).length ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                            {[prospect.city, prospect.country].filter(Boolean).join(", ")}
                          </span>
                        ) : "-"}
                      </TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        {prospect.linkedinUrl ? (
                          <a
                            href={prospect.linkedinUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex text-[#0a66c2] hover:opacity-80"
                            aria-label={`${prospect.fullName} on LinkedIn`}
                          >
                            <Linkedin className="h-4 w-4" />
                          </a>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!prospects.length && page.prospects.status !== "LoadingFirstPage" ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                        {page.selectedSearch.status === "running" ? "Waiting for results…" : "No people in this search."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
              {page.prospects.status === "CanLoadMore" ? (
                <div className="mt-4 flex justify-center">
                  <Button variant="outline" onClick={() => page.prospects.loadMore(200)}>Load more</Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Run a paid search?</DialogTitle>
            <DialogDescription>
              This charges the company Apify account per lead found.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1 text-sm">
            <p>
              Up to <strong>{formatNumber(maxResults)}</strong> leads{" "}
              {filters.emailMode === "none" ? "without emails" : "with verified work emails"}.
            </p>
            <p>
              Maximum cost: <strong>{formatUsd(estimate)}</strong>. Apify stops the run at this amount; people without a verified email are free.
            </p>
            {page.countTotal !== null ? <p className="text-muted-foreground">{formatNumber(page.countTotal)} people match these filters.</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSearch()}>
              <Search className="mr-2 h-4 w-4" />Find leads
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProspectSheet prospect={openProspect} onClose={() => setOpenProspect(null)} />
    </AppShell>
  );
}
