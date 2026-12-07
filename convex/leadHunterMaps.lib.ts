// Lead Hunter: pure helpers for the Google Maps Scraper (Apify actor compass/crawler-google-places).
// Only imports other .lib.ts data so Node tests can load it directly. Field names, enum values and
// prices come from the actor's input schema and pricing (fetched 2026-12-07).
import { MAPS_CATEGORIES } from "./leadHunterMapsCategories.lib.ts";

export const MAPS_ACTOR_ID = "compass~crawler-google-places";

export const MIN_STAR_OPTIONS = [
  { value: "", label: "Any rating" },
  { value: "two", label: "2+ stars" },
  { value: "twoAndHalf", label: "2.5+ stars" },
  { value: "three", label: "3+ stars" },
  { value: "threeAndHalf", label: "3.5+ stars" },
  { value: "four", label: "4+ stars" },
  { value: "fourAndHalf", label: "4.5+ stars" },
] as const;

export const WEBSITE_FILTERS = [
  { value: "allPlaces", label: "All places" },
  { value: "withWebsite", label: "Has a website" },
  { value: "withoutWebsite", label: "No website" },
] as const;

export const MAPS_LANGUAGES = [
  { value: "en", label: "English" },
  { value: "af", label: "Afrikaans" },
  { value: "zu", label: "Zulu" },
  { value: "fr", label: "French" },
  { value: "pt-PT", label: "Portuguese" },
  { value: "de", label: "German" },
  { value: "es", label: "Spanish" },
  { value: "nl", label: "Dutch" },
] as const;

export const MAX_SEARCH_TERMS = 10;
export const MAX_PLACES_PER_TERM = 500;
/** One search can return at most this many places in total (terms × places per term). */
export const MAX_TOTAL_PLACES = 2000;
export const MAX_CATEGORIES = 20;

// FREE-tier prices (the highest tier), so the estimate is never below the real charge.
export const PRICE_PER_PLACE_USD = 0.004;
export const PRICE_PER_FILTER_PER_PLACE_USD = 0.001;
export const PRICE_CONTACTS_PER_PLACE_USD = 0.002;
export const PRICE_ACTOR_START_USD = 0.00005;
/** Apify rejects a run whose maxTotalChargeUsd is below the actor's minimum. */
export const MIN_CHARGE_CAP_USD = 0.5;

export type MapsSearchInput = {
  searchTerms: string[];
  location: string;
  maxPlacesPerTerm: number;
  language?: string;
  categories?: string[];
  minStars?: string;
  website?: string;
  skipClosed?: boolean;
  scrapeContacts?: boolean;
};

const categoryByKey = new Map(MAPS_CATEGORIES.map((name) => [name.toLowerCase(), name]));

function cleanList(values: readonly string[] | undefined) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values ?? []) {
    const value = raw.trim();
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
  }
  return out;
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number) {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Only category names the actor accepts, in its exact spelling. */
export function resolveMapsCategories(values: readonly string[] | undefined) {
  const out: string[] = [];
  for (const value of cleanList(values)) {
    const match = categoryByKey.get(value.toLowerCase());
    if (match && !out.includes(match)) out.push(match);
  }
  return out.slice(0, MAX_CATEGORIES);
}

/** The cleaned input we store and price; extras off unless explicitly on. */
export function normalizeMapsInput(input: MapsSearchInput): MapsSearchInput {
  const language = MAPS_LANGUAGES.some((option) => option.value === input.language) ? input.language : "en";
  const minStars = MIN_STAR_OPTIONS.some((option) => option.value === input.minStars) ? input.minStars : "";
  const website = WEBSITE_FILTERS.some((option) => option.value === input.website) ? input.website : "allPlaces";
  return {
    searchTerms: cleanList(input.searchTerms).map((term) => term.slice(0, 200)).slice(0, MAX_SEARCH_TERMS),
    location: input.location.trim().slice(0, 300),
    maxPlacesPerTerm: clampInt(input.maxPlacesPerTerm, 1, MAX_PLACES_PER_TERM, 20),
    language,
    categories: resolveMapsCategories(input.categories),
    minStars,
    website,
    skipClosed: input.skipClosed === true,
    scrapeContacts: input.scrapeContacts === true,
  };
}

/** A readable reason the search can't run, or null. */
export function mapsInputError(input: MapsSearchInput): string | null {
  const clean = normalizeMapsInput(input);
  if (clean.searchTerms.length === 0) return "Add at least one search term (e.g. \"dentist\").";
  if (!clean.location) return "Add a location (e.g. \"Cape Town, South Africa\").";
  if (cleanList(input.searchTerms).length > MAX_SEARCH_TERMS) {
    return `Use at most ${MAX_SEARCH_TERMS} search terms per search.`;
  }
  const unknown = cleanList(input.categories).filter((value) => !categoryByKey.has(value.toLowerCase()));
  if (unknown.length) return `Unknown Google Maps categor${unknown.length === 1 ? "y" : "ies"}: ${unknown.join(", ")}. Pick from the list.`;
  if (clean.searchTerms.length * clean.maxPlacesPerTerm > MAX_TOTAL_PLACES) {
    return `One search can return at most ${MAX_TOTAL_PLACES} places. Lower the places per term or use fewer terms.`;
  }
  return null;
}

/** Filters the actor charges extra for, per place. */
export function countMapsFilters(input: MapsSearchInput) {
  const clean = normalizeMapsInput(input);
  return (
    (clean.categories?.length ? 1 : 0) +
    (clean.minStars ? 1 : 0) +
    (clean.website !== "allPlaces" ? 1 : 0) +
    (clean.skipClosed ? 1 : 0)
  );
}

/** Most the search can cost if every term returns the full number of places. */
export function estimateMapsCostUsd(input: MapsSearchInput) {
  const clean = normalizeMapsInput(input);
  const places = Math.max(1, clean.searchTerms.length) * clean.maxPlacesPerTerm;
  const perPlace =
    PRICE_PER_PLACE_USD +
    PRICE_PER_FILTER_PER_PLACE_USD * countMapsFilters(clean) +
    (clean.scrapeContacts ? PRICE_CONTACTS_PER_PLACE_USD : 0);
  return Math.round((places * perPlace + PRICE_ACTOR_START_USD) * 10000) / 10000;
}

/** The spend cap sent to Apify: the estimate, but never below the actor's minimum. */
export function mapsChargeCapUsd(estimateUsd: number) {
  return Math.max(MIN_CHARGE_CAP_USD, estimateUsd);
}

/** Actor input. Every paid extra this page doesn't offer is switched off explicitly. */
export function buildMapsActorInput(input: MapsSearchInput) {
  const clean = normalizeMapsInput(input);
  return {
    searchStringsArray: clean.searchTerms,
    locationQuery: clean.location,
    maxCrawledPlacesPerSearch: clean.maxPlacesPerTerm,
    language: clean.language ?? "en",
    ...(clean.categories?.length ? { categoryFilterWords: clean.categories } : {}),
    searchMatching: "all",
    placeMinimumStars: clean.minStars ?? "",
    website: clean.website ?? "allPlaces",
    skipClosedPlaces: clean.skipClosed === true,
    scrapeContacts: clean.scrapeContacts === true,
    scrapePlaceDetailPage: false,
    scrapeTableReservationProvider: false,
    scrapeOrderOnline: false,
    includeWebResults: false,
    scrapeDirectories: false,
    maxQuestions: 0,
    scrapeSocialMediaProfiles: { facebooks: false, instagrams: false, youtubes: false, tiktoks: false, twitters: false },
    maximumLeadsEnrichmentRecords: 0,
    verifyLeadsEnrichmentEmails: false,
    maxReviews: 0,
    maxImages: 0,
    scrapeImageAuthors: false,
    scrapeReviewsPersonalData: false,
    enableCompetitorAnalysis: false,
  };
}

export type MapsPlace = {
  placeId?: string;
  title: string;
  categoryName?: string;
  categories?: string[];
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  countryCode?: string;
  phone?: string;
  website?: string;
  rating?: number;
  reviewsCount?: number;
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  permanentlyClosed?: boolean;
  temporarilyClosed?: boolean;
  emails?: string[];
  facebooks?: string[];
  instagrams?: string[];
  linkedIns?: string[];
  twitters?: string[];
  youtubes?: string[];
  tiktoks?: string[];
};

function text(value: unknown, max = 500): string | undefined {
  if (value === null || value === undefined || typeof value === "object") return undefined;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function bool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/** Strings, or `{ value }` objects, from a list; trimmed, deduped, at most 20. */
function stringList(value: unknown, max = 1000): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  for (const entry of value) {
    const raw = typeof entry === "object" && entry !== null ? (entry as { value?: unknown }).value : entry;
    const item = text(raw, max);
    if (item && !out.includes(item)) out.push(item);
  }
  return out.length ? out.slice(0, 20) : undefined;
}

function urlList(value: unknown) {
  return stringList(value)?.filter((item) => /^https?:\/\//i.test(item));
}

function url(value: unknown) {
  const raw = text(value, 1000);
  return raw && /^https?:\/\//i.test(raw) ? raw : undefined;
}

/** Maps one dataset item to a place; returns null for rows without a business name. */
export function mapApifyPlace(item: unknown): MapsPlace | null {
  if (!item || typeof item !== "object") return null;
  const row = item as Record<string, unknown>;
  const title = text(row.title, 300);
  if (!title) return null;
  const location = row.location && typeof row.location === "object" ? (row.location as Record<string, unknown>) : {};
  const emails = stringList(row.emails, 320)
    ?.map((email) => email.toLowerCase())
    .filter((email) => email.includes("@"));
  const place: MapsPlace = {
    placeId: text(row.placeId, 200),
    title,
    categoryName: text(row.categoryName, 200),
    categories: stringList(row.categories, 200),
    address: text(row.address, 500),
    city: text(row.city, 200),
    state: text(row.state, 200),
    postalCode: text(row.postalCode, 50),
    countryCode: text(row.countryCode, 10),
    phone: text(row.phone, 50) ?? text(row.phoneUnformatted, 50),
    website: url(row.website),
    rating: num(row.totalScore),
    reviewsCount: num(row.reviewsCount),
    mapsUrl: url(row.url),
    lat: num(location.lat),
    lng: num(location.lng),
    permanentlyClosed: bool(row.permanentlyClosed),
    temporarilyClosed: bool(row.temporarilyClosed),
    emails: emails?.length ? emails : undefined,
    facebooks: urlList(row.facebooks),
    instagrams: urlList(row.instagrams),
    linkedIns: urlList(row.linkedIns),
    twitters: urlList(row.twitters),
    youtubes: urlList(row.youtubes),
    tiktoks: urlList(row.tiktoks),
  };
  for (const key of Object.keys(place) as (keyof MapsPlace)[]) {
    if (place[key] === undefined) delete place[key];
  }
  return place;
}

/** Description text for a CRM lead created from a place. */
export function placeLeadDescription(place: MapsPlace) {
  const socials = [
    ...(place.facebooks ?? []),
    ...(place.instagrams ?? []),
    ...(place.linkedIns ?? []),
    ...(place.twitters ?? []),
    ...(place.youtubes ?? []),
    ...(place.tiktoks ?? []),
  ];
  const lines = [
    "Found with Lead Hunter (Google Maps Scraper).",
    place.categoryName ? `Category: ${place.categoryName}` : "",
    place.address ? `Address: ${place.address}` : "",
    place.website ? `Website: ${place.website}` : "",
    place.rating !== undefined
      ? `Google rating: ${place.rating}${place.reviewsCount !== undefined ? ` (${place.reviewsCount} reviews)` : ""}`
      : "",
    place.emails && place.emails.length > 1 ? `Other emails: ${place.emails.slice(1).join(", ")}` : "",
    socials.length ? `Social: ${socials.join(", ")}` : "",
    place.mapsUrl ? `Google Maps: ${place.mapsUrl}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}
