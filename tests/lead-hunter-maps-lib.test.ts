import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_PLACES_PER_TERM,
  buildMapsActorInput,
  countMapsFilters,
  estimateMapsCostUsd,
  mapApifyPlace,
  mapsChargeCapUsd,
  mapsInputError,
  placeLeadDescription,
} from "../convex/leadHunterMaps.lib.ts";

test("buildMapsActorInput cleans terms, clamps places, keeps only known categories and turns paid extras off", () => {
  const input = buildMapsActorInput({
    searchTerms: [" dentist ", "Dentist", "", "orthodontist"],
    location: "  Cape Town, South Africa ",
    maxPlacesPerTerm: 99999,
    language: "xx",
    categories: ["Dentist", "not-a-real-category"],
    minStars: "four",
    website: "bogus",
    scrapeContacts: true,
  });
  assert.deepEqual(input.searchStringsArray, ["dentist", "orthodontist"]);
  assert.equal(input.locationQuery, "Cape Town, South Africa");
  assert.equal(input.maxCrawledPlacesPerSearch, MAX_PLACES_PER_TERM);
  assert.equal(input.language, "en");
  assert.deepEqual(input.categoryFilterWords, ["dentist"]);
  assert.equal(input.placeMinimumStars, "four");
  assert.equal(input.website, "allPlaces");
  assert.equal(input.scrapeContacts, true);
  assert.equal(input.maxReviews, 0);
  assert.equal(input.maxImages, 0);
  assert.equal(input.maximumLeadsEnrichmentRecords, 0);
  assert.equal(input.enableCompetitorAnalysis, false);
  assert.equal(input.scrapePlaceDetailPage, false);
  assert.deepEqual(Object.values(input.scrapeSocialMediaProfiles), [false, false, false, false, false]);
});

test("buildMapsActorInput omits categoryFilterWords when none are chosen", () => {
  const input = buildMapsActorInput({ searchTerms: ["school"], location: "Durban", maxPlacesPerTerm: 10 });
  assert.equal("categoryFilterWords" in input, false);
});

test("mapsInputError explains what is missing or too large", () => {
  assert.match(mapsInputError({ searchTerms: [], location: "Durban", maxPlacesPerTerm: 10 }) ?? "", /search term/);
  assert.match(mapsInputError({ searchTerms: ["school"], location: " ", maxPlacesPerTerm: 10 }) ?? "", /location/);
  assert.match(
    mapsInputError({ searchTerms: ["a", "b", "c", "d", "e"], location: "SA", maxPlacesPerTerm: 500 }) ?? "",
    /at most 2000 places/,
  );
  assert.match(
    mapsInputError({ searchTerms: ["a"], location: "SA", maxPlacesPerTerm: 5, categories: ["nope"] }) ?? "",
    /Unknown Google Maps category: nope/,
  );
  assert.equal(mapsInputError({ searchTerms: ["school"], location: "Durban", maxPlacesPerTerm: 10 }), null);
});

test("countMapsFilters and estimateMapsCostUsd follow the actor's pricing", () => {
  const base = { searchTerms: ["dentist", "school"], location: "SA", maxPlacesPerTerm: 100 };
  assert.equal(countMapsFilters(base), 0);
  // 200 places x $0.004 + start fee
  assert.equal(estimateMapsCostUsd(base), 0.8001);
  const withExtras = { ...base, categories: ["dentist"], minStars: "four", website: "withWebsite", skipClosed: true, scrapeContacts: true };
  assert.equal(countMapsFilters(withExtras), 4);
  // 200 x (0.004 + 4 x 0.001 + 0.002) = 2.00
  assert.equal(estimateMapsCostUsd(withExtras), 2.0001);
});

test("mapsChargeCapUsd never goes below Apify's $0.50 minimum", () => {
  assert.equal(mapsChargeCapUsd(0.02), 0.5);
  assert.equal(mapsChargeCapUsd(3.25), 3.25);
});

test("mapApifyPlace maps the actor's output, with emails as strings or {value} objects", () => {
  const place = mapApifyPlace({
    title: "Kim's Island",
    categoryName: "Chinese restaurant",
    categories: ["Chinese restaurant", "Delivery Restaurant"],
    address: "175 Main St, Staten Island, NY 10307",
    city: "Staten Island",
    state: "New York",
    postalCode: "10307",
    countryCode: "US",
    website: "http://kimsislandsi.com/",
    phone: "(718) 356-5168",
    phoneUnformatted: "+17183565168",
    location: { lat: 40.5107736, lng: -74.2482624 },
    totalScore: 4.5,
    reviewsCount: 91,
    placeId: "ChIJJQz5EZzKw4kRCZ95UajbyGw",
    url: "https://www.google.com/maps/place/x",
    permanentlyClosed: false,
    temporarilyClosed: false,
    emails: ["Info@Kims.com", { value: "sales@kims.com", type: "generic" }, "not-an-email"],
    facebooks: ["https://www.facebook.com/kims", "javascript:alert(1)"],
    instagrams: [],
    rank: null,
  });
  assert.ok(place);
  assert.equal(place.title, "Kim's Island");
  assert.equal(place.phone, "(718) 356-5168");
  assert.equal(place.rating, 4.5);
  assert.equal(place.reviewsCount, 91);
  assert.equal(place.lat, 40.5107736);
  assert.equal(place.mapsUrl, "https://www.google.com/maps/place/x");
  assert.deepEqual(place.emails, ["info@kims.com", "sales@kims.com"]);
  assert.deepEqual(place.facebooks, ["https://www.facebook.com/kims"]);
  assert.equal("instagrams" in place, false);
  assert.match(placeLeadDescription(place), /Google rating: 4.5 \(91 reviews\)/);
  assert.match(placeLeadDescription(place), /Other emails: sales@kims.com/);
});

test("mapApifyPlace skips rows without a business name", () => {
  assert.equal(mapApifyPlace({ title: "  " }), null);
  assert.equal(mapApifyPlace(null), null);
});
