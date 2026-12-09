import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  ExternalLink,
  Globe,
  LoaderCircle,
  Mail,
  MapPin,
  Phone,
  Search,
  Star,
  UserPlus,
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
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import {
  MAPS_LANGUAGES,
  MAX_PLACES_PER_TERM,
  MAX_SEARCH_TERMS,
  MAX_TOTAL_PLACES,
  MIN_CHARGE_CAP_USD,
  MIN_STAR_OPTIONS,
  WEBSITE_FILTERS,
  countMapsFilters,
  estimateMapsCostUsd,
  type MapsSearchInput,
} from "../../../../convex/leadHunterMaps.lib";
import { CategoryPicker } from "./category-picker";
import { formatNumber, formatUsd } from "./lead-hunter-format";
import { LeadHunterNav } from "./lead-hunter-nav";
import { StatusBadge, TagInput } from "./lead-hunter-shared";
import { useGoogleMapsScraper } from "./use-google-maps-scraper";

type Place = Doc<"lead_hunter_places">;

const ANY_RATING = "any";

const EMPTY_INPUT: MapsSearchInput = {
  searchTerms: [],
  location: "",
  maxPlacesPerTerm: 20,
  language: "en",
  categories: [],
  minStars: "",
  website: "allPlaces",
  skipClosed: false,
  scrapeContacts: false,
};

function searchSummary(input: MapsSearchInput) {
  const terms = input.searchTerms.join(", ") || "Places";
  return `${terms} in ${input.location || "?"}`;
}

function searchExtras(input: MapsSearchInput) {
  return [
    `${input.maxPlacesPerTerm} per term`,
    input.categories?.length ? `${input.categories.length} categor${input.categories.length === 1 ? "y" : "ies"}` : undefined,
    MIN_STAR_OPTIONS.find((option) => option.value === input.minStars && option.value)?.label,
    input.website && input.website !== "allPlaces" ? WEBSITE_FILTERS.find((option) => option.value === input.website)?.label : undefined,
    input.skipClosed ? "open only" : undefined,
    input.scrapeContacts ? "emails & socials" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function LinkList({ label, urls }: { label: string; urls?: string[] }) {
  if (!urls?.length) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="col-span-2 space-y-0.5 break-words">
        {urls.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" className="block text-primary hover:underline">
            {url.replace(/^https?:\/\/(www\.)?/, "")}
          </a>
        ))}
      </dd>
    </div>
  );
}

function PlaceSheet({ place, onClose }: { place: Place | null; onClose: () => void }) {
  const rows: [string, string | number | undefined][] = place
    ? [
        ["Category", place.categories?.join(", ") ?? place.categoryName],
        ["Address", place.address],
        ["Phone", place.phone],
        [
          "Rating",
          place.rating !== undefined
            ? `${place.rating} ★${place.reviewsCount !== undefined ? ` (${formatNumber(place.reviewsCount)} reviews)` : ""}`
            : undefined,
        ],
        ["Status", place.permanentlyClosed ? "Permanently closed" : place.temporarilyClosed ? "Temporarily closed" : undefined],
      ]
    : [];
  return (
    <Sheet open={place !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {place ? (
          <>
            <SheetHeader>
              <SheetTitle>{place.title}</SheetTitle>
              <SheetDescription>{[place.categoryName, place.city].filter(Boolean).join(" · ")}</SheetDescription>
            </SheetHeader>
            <div className="mt-4 flex flex-wrap gap-2">
              {place.mapsUrl ? (
                <Button asChild size="sm" variant="outline">
                  <a href={place.mapsUrl} target="_blank" rel="noreferrer">
                    <MapPin className="mr-2 h-4 w-4" />Google Maps
                  </a>
                </Button>
              ) : null}
              {place.website ? (
                <Button asChild size="sm" variant="outline">
                  <a href={place.website} target="_blank" rel="noreferrer">
                    <Globe className="mr-2 h-4 w-4" />Website
                  </a>
                </Button>
              ) : null}
              {place.phone ? (
                <Button asChild size="sm" variant="outline">
                  <a href={`tel:${place.phone.replace(/[^\d+]/g, "")}`}>
                    <Phone className="mr-2 h-4 w-4" />Call
                  </a>
                </Button>
              ) : null}
              {place.importedLeadId ? <Badge variant="secondary">In CRM</Badge> : null}
            </div>
            <dl className="mt-6 space-y-2 text-sm">
              {rows.filter(([, value]) => value !== undefined && value !== "").map(([label, value]) => (
                <div key={label} className="grid grid-cols-3 gap-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="col-span-2 break-words">{value}</dd>
                </div>
              ))}
              {place.emails?.length ? (
                <div className="grid grid-cols-3 gap-2">
                  <dt className="text-muted-foreground">Emails</dt>
                  <dd className="col-span-2 space-y-0.5 break-words">
                    {place.emails.map((email) => (
                      <a key={email} href={`mailto:${email}`} className="block text-primary hover:underline">{email}</a>
                    ))}
                  </dd>
                </div>
              ) : null}
              <LinkList label="Facebook" urls={place.facebooks} />
              <LinkList label="Instagram" urls={place.instagrams} />
              <LinkList label="LinkedIn" urls={place.linkedIns} />
              <LinkList label="X / Twitter" urls={place.twitters} />
              <LinkList label="YouTube" urls={place.youtubes} />
              <LinkList label="TikTok" urls={place.tiktoks} />
            </dl>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function GoogleMapsScraperPage() {
  const page = useGoogleMapsScraper();
  const [input, setInput] = useState<MapsSearchInput>(EMPTY_INPUT);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [selected, setSelected] = useState<Set<Id<"lead_hunter_places">>>(new Set());
  const [openPlace, setOpenPlace] = useState<Place | null>(null);

  const update = (patch: Partial<MapsSearchInput>) => setInput((current) => ({ ...current, ...patch }));

  const totalPlaces = Math.max(1, input.searchTerms.length) * input.maxPlacesPerTerm;
  const estimate = estimateMapsCostUsd(input);
  const filterCount = countMapsFilters(input);
  const tooMany = input.searchTerms.length * input.maxPlacesPerTerm > MAX_TOTAL_PLACES;
  const canRun = input.searchTerms.length > 0 && input.location.trim().length > 0 && !tooMany;

  const places = page.places.results;
  const selectable = useMemo(() => places.filter((place) => !place.importedLeadId), [places]);
  const allSelected = selectable.length > 0 && selectable.every((place) => selected.has(place._id));

  if (!page.canView && !page.sessionLoading) return <NoAccess moduleName="Lead Hunter" />;

  const toggle = (id: Id<"lead_hunter_places">) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runSearch = async () => {
    setConfirmOpen(false);
    const started = await page.start(input);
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
            <MapPin className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Lead Hunter</h1>
              <Badge variant="secondary">Google Maps Scraper</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Find local businesses on Google Maps by type and area, with phone numbers, websites, ratings and, optionally, emails and social profiles.
            </p>
          </div>
        </div>

        <LeadHunterNav active="maps" />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card>
            <CardHeader>
              <CardTitle>What businesses are you looking for?</CardTitle>
              <CardDescription>
                Type a search term and press Enter. Use one location per search; a whole country or province works too.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <TagInput
                  label="Search terms"
                  placeholder="e.g. dentist, private school"
                  values={input.searchTerms}
                  onChange={(searchTerms) => update({ searchTerms })}
                  hint={`What you would type into Google Maps. Up to ${MAX_SEARCH_TERMS}.`}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="gm-location">Location</Label>
                  <Input
                    id="gm-location"
                    placeholder="e.g. Cape Town, South Africa"
                    value={input.location}
                    onChange={(event) => update({ location: event.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">City + country works best.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="gm-max">Places per search term</Label>
                  <Input
                    id="gm-max"
                    type="number"
                    min={1}
                    max={MAX_PLACES_PER_TERM}
                    value={input.maxPlacesPerTerm}
                    onChange={(event) =>
                      update({ maxPlacesPerTerm: Math.min(MAX_PLACES_PER_TERM, Math.max(1, Number(event.target.value) || 1)) })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Language</Label>
                  <Select value={input.language ?? "en"} onValueChange={(language) => update({ language })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MAPS_LANGUAGES.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <CategoryPicker values={input.categories ?? []} onChange={(categories) => update({ categories })} />

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Minimum rating</Label>
                  <Select
                    value={input.minStars || ANY_RATING}
                    onValueChange={(value) => update({ minStars: value === ANY_RATING ? "" : value })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MIN_STAR_OPTIONS.map((option) => (
                        <SelectItem key={option.value || ANY_RATING} value={option.value || ANY_RATING}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Website</Label>
                  <Select value={input.website ?? "allPlaces"} onValueChange={(website) => update({ website })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {WEBSITE_FILTERS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-3 rounded-md border p-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label htmlFor="gm-skip-closed">Skip closed places</Label>
                    <p className="text-xs text-muted-foreground">Leave out businesses marked closed on Google.</p>
                  </div>
                  <Switch id="gm-skip-closed" checked={input.skipClosed === true} onCheckedChange={(skipClosed) => update({ skipClosed })} />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label htmlFor="gm-contacts">Find emails &amp; social profiles</Label>
                    <p className="text-xs text-muted-foreground">Visits each business's website for emails, Facebook, Instagram, LinkedIn. +$0.002 per place.</p>
                  </div>
                  <Switch id="gm-contacts" checked={input.scrapeContacts === true} onCheckedChange={(scrapeContacts) => update({ scrapeContacts })} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button disabled={!canRun || !page.canSearch || page.starting} onClick={() => setConfirmOpen(true)} data-assistant-target="lead-hunter-maps-find">
                  {page.starting ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                  Find businesses
                </Button>
                <Button variant="ghost" onClick={() => setInput(EMPTY_INPUT)}>Reset</Button>
                <span className="ml-auto text-xs text-muted-foreground">
                  Up to {formatNumber(totalPlaces)} places · max {formatUsd(estimate)}
                  {filterCount ? ` · ${filterCount} paid filter${filterCount === 1 ? "" : "s"}` : ""}
                </span>
              </div>
              {tooMany ? (
                <p className="text-xs text-destructive">
                  One search can return at most {formatNumber(MAX_TOTAL_PLACES)} places. Lower the places per term or use fewer terms.
                </p>
              ) : !canRun ? (
                <p className="text-xs text-muted-foreground">Add at least one search term and a location.</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Searches</CardTitle>
              <CardDescription>Recent Google Maps runs. Pick one to see its businesses.</CardDescription>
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
                      <p className="mt-0.5 text-xs text-muted-foreground">{searchExtras(search.input)}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>{formatNumber(search.resultCount)} places</span>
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
                <CardTitle>Businesses</CardTitle>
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
                  <AlertTitle>Searching Google Maps…</AlertTitle>
                  <AlertDescription>
                    Apify is collecting businesses. They appear here when the run finishes; you can leave this page.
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
                        onCheckedChange={(checked) => setSelected(checked ? new Set(selectable.map((place) => place._id)) : new Set())}
                      />
                    </TableHead>
                    <TableHead>Business</TableHead>
                    <TableHead>Rating</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Website</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead className="w-12">Map</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {places.map((place) => (
                    <TableRow key={place._id} className="cursor-pointer" onClick={() => setOpenPlace(place)}>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        {place.importedLeadId ? (
                          <Badge variant="secondary" className="whitespace-nowrap text-[10px]">In CRM</Badge>
                        ) : (
                          <Checkbox
                            checked={selected.has(place._id)}
                            aria-label={`Select ${place.title}`}
                            onCheckedChange={() => toggle(place._id)}
                          />
                        )}
                      </TableCell>
                      <TableCell className="min-w-52">
                        <div className="font-medium">{place.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {place.categoryName}
                          {place.permanentlyClosed ? " · Closed" : place.temporarilyClosed ? " · Temporarily closed" : ""}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {place.rating !== undefined ? (
                          <span className="inline-flex items-center gap-1">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {place.rating}
                            {place.reviewsCount !== undefined ? (
                              <span className="text-xs text-muted-foreground">({formatNumber(place.reviewsCount)})</span>
                            ) : null}
                          </span>
                        ) : "-"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{place.phone ?? "-"}</TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()} className="max-w-48 text-sm">
                        {place.website ? (
                          <a href={place.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 truncate text-primary hover:underline">
                            <Globe className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{hostOf(place.website)}</span>
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {place.emails?.length ? (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                            {place.emails[0]}
                            {place.emails.length > 1 ? <span className="text-xs text-muted-foreground">+{place.emails.length - 1}</span> : null}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{[place.city, place.state].filter(Boolean).join(", ") || "-"}</TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        {place.mapsUrl ? (
                          <a
                            href={place.mapsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex text-muted-foreground hover:text-foreground"
                            aria-label={`${place.title} on Google Maps`}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!places.length && page.places.status !== "LoadingFirstPage" ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                        {page.selectedSearch.status === "running" ? "Waiting for results…" : "No businesses in this search."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
              {page.places.status === "CanLoadMore" ? (
                <div className="mt-4 flex justify-center">
                  <Button variant="outline" onClick={() => page.places.loadMore(200)}>Load more</Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Run a paid Google Maps search?</DialogTitle>
            <DialogDescription>This charges the company Apify account per place found.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1 text-sm">
            <p>
              <strong>{input.searchTerms.join(", ")}</strong> in <strong>{input.location}</strong>: up to{" "}
              <strong>{formatNumber(totalPlaces)}</strong> places
              {input.scrapeContacts ? ", with emails and social profiles" : ""}.
            </p>
            <p>
              Most this can cost: <strong>{formatUsd(estimate)}</strong> (you pay only for places actually found).
            </p>
            <p className="text-muted-foreground">
              Apify stops the run at {formatUsd(Math.max(MIN_CHARGE_CAP_USD, estimate))}
              {estimate < MIN_CHARGE_CAP_USD ? " (its minimum spend limit)" : ""}.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSearch()}>
              <Search className="mr-2 h-4 w-4" />Find businesses
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PlaceSheet place={openPlace} onClose={() => setOpenPlace(null)} />
    </AppShell>
  );
}
