import assert from "node:assert/strict";
import test from "node:test";
import {
  dedupeRepeatableFilters,
  distinctRegions,
  hasInvalidRepeatedFilters,
  matchesAnyRegion,
  matchesFilterGroups,
  pickedRegions,
  regionValues,
  resolveRegion,
  sameRegion,
  withRegionValues,
} from "../convex/region.lib.ts";
import { countLeadsForView } from "../convex/leadViewCounts.lib.ts";
import { normalizeRecipientFilters } from "../convex/emailRecipients.lib.ts";
import { savedViewFilterKey, validateSavedViewConfiguration } from "../convex/savedViews.lib.ts";
import { normalizeLeadViewConfiguration } from "../src/features/leads/application/lead-views.ts";
import { normalizeDealViewConfiguration } from "../src/features/deals/application/deal-views.ts";
import { normalizeContactViewConfiguration } from "../src/features/contacts/application/contact-views.ts";
import { normalizeTaskViewConfiguration } from "../src/features/tasks/application/task-views.ts";
import { normalizeDemoViewConfiguration } from "../src/features/demos/application/demo-views.ts";
import { matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";
import { countDealsForView } from "../convex/dealViewCounts.lib.ts";
import { matchesDealFilters } from "../convex/dealFilters.lib.ts";
import { EMAIL_RECIPIENT_FILTER_COLUMNS } from "../convex/emailRecipients.lib.ts";

test("a record's own region wins, else its organization's", () => {
  assert.equal(resolveRegion(" Gauteng ", "Limpopo"), "Gauteng");
  assert.equal(resolveRegion("", "Limpopo "), "Limpopo");
  assert.equal(resolveRegion(undefined, undefined), "");
});

test("region matching and options ignore case", () => {
  assert.ok(sameRegion("Gauteng", " gauteng"));
  assert.ok(!sameRegion("Gauteng", "Limpopo"));
  assert.deepEqual(distinctRegions(["Limpopo", "gauteng", "Gauteng", "", null, " Limpopo "]), ["gauteng", "Limpopo"]);
});

test("lead Region filter uses the lead's Region, else its organization's", () => {
  const filter = { column: "region", value: "gauteng" };
  assert.ok(matchesLeadExactFilter({ state: "Gauteng", organizationRegion: "Limpopo" }, filter));
  assert.ok(matchesLeadExactFilter({ state: "", organizationRegion: "Gauteng" }, filter));
  assert.ok(!matchesLeadExactFilter({ state: "Limpopo", organizationRegion: "Gauteng" }, filter));
  assert.ok(!matchesLeadExactFilter({}, filter));
});

test("deal Region filter matches the mapped region in lists and view counts", () => {
  assert.ok(matchesDealFilters({ region: "Gauteng" } as never, [{ column: "region", value: "GAUTENG" }]));
  const base = {
    name: "Deal", account: "Organization", contactName: "", contactEmail: "", stage: "Quote", status: "Open",
    value: 100, probability: 40, closeDate: "", ownerName: "Seller",
  };
  const deals = [{ ...base, region: "Gauteng" }, { ...base, region: "Limpopo" }, { ...base }];
  assert.equal(countDealsForView(deals, [{ column: "region", value: "gauteng" }], ""), 1);
});

test("Emails > Send offers Region for leads and deals", () => {
  assert.ok((EMAIL_RECIPIENT_FILTER_COLUMNS.leads as readonly string[]).includes("region"));
  assert.ok((EMAIL_RECIPIENT_FILTER_COLUMNS.deals as readonly string[]).includes("region"));
});

// Several regions in one filter: e.g. "Vaal" typed as "Vaal", "Vaal Triangle", "VAAL region".
const vaal = ["Vaal", "Vaal Triangle", "VAAL region"];

test("a record in any picked region matches; no picked region matches everything", () => {
  assert.equal(matchesAnyRegion("vaal triangle", vaal), true);
  assert.equal(matchesAnyRegion("Vaal Region ", vaal), true);
  assert.equal(matchesAnyRegion("Gauteng", vaal), false);
  assert.equal(matchesAnyRegion("Gauteng", []), true);
  assert.equal(matchesAnyRegion("Gauteng", ["  "]), true);
  assert.deepEqual(pickedRegions(" Vaal ", ["vaal", "Gauteng"]), ["Gauteng", "vaal"]);
  assert.deepEqual(pickedRegions(undefined, undefined), []);
});

test("filter groups: any value within Region, every column across fields", () => {
  const filters = [
    { column: "region", value: "Vaal" },
    { column: "region", value: "Vaal Triangle" },
    { column: "status", value: "New" },
  ];
  const record = (region: string, status: string) => (filter: { column: string; value: string }) =>
    filter.column === "region" ? sameRegion(region, filter.value) : status === filter.value;
  assert.equal(matchesFilterGroups(filters, record("Vaal Triangle", "New")), true);
  assert.equal(matchesFilterGroups(filters, record("Vaal", "Contacted")), false, "Status must still match");
  assert.equal(matchesFilterGroups(filters, record("Gauteng", "New")), false);
  assert.equal(matchesFilterGroups([], record("Gauteng", "New")), true);
  assert.deepEqual(regionValues(filters), ["Vaal", "Vaal Triangle"]);
});

test("only Region may repeat, once per value (ignoring case)", () => {
  const filters = [
    { column: "region", value: "Vaal" },
    { column: "tag", value: "A" },
    { column: "region", value: " vaal " },
    { column: "region", value: "Vaal Triangle" },
    { column: "tag", value: "B" },
  ];
  assert.deepEqual(dedupeRepeatableFilters(filters), [
    { column: "region", value: "Vaal" },
    { column: "tag", value: "A" },
    { column: "region", value: "Vaal Triangle" },
  ]);
  assert.equal(hasInvalidRepeatedFilters(filters), true);
  assert.equal(
    hasInvalidRepeatedFilters([
      { column: "region", value: "Vaal" },
      { column: "region", value: "Vaal Triangle" },
      { column: "tag", value: "A" },
    ]),
    false,
  );
  assert.equal(savedViewFilterKey({ column: "region", value: " Vaal " }), "region|vaal");
  assert.equal(savedViewFilterKey({ column: "tag", value: "A" }), "tag");
});

test("picking regions replaces every Region entry in place, keeping other filters", () => {
  const filters = [
    { column: "status", value: "New" },
    { column: "region", value: "Gauteng" },
    { column: "tag", value: "A" },
  ];
  assert.deepEqual(withRegionValues(filters, ["Vaal", "vaal", "Vaal Triangle", " "]), [
    { column: "status", value: "New" },
    { column: "region", value: "Vaal" },
    { column: "region", value: "Vaal Triangle" },
    { column: "tag", value: "A" },
  ]);
  assert.deepEqual(withRegionValues(filters, []), [
    { column: "status", value: "New" },
    { column: "tag", value: "A" },
  ]);
  assert.deepEqual(withRegionValues([{ column: "tag", value: "A" }], ["Vaal"]), [
    { column: "tag", value: "A" },
    { column: "region", value: "Vaal" },
  ]);
});

test("Emails > Send, Leads and Deals filters match any of several regions", () => {
  const sent = normalizeRecipientFilters("leads", vaal.map((value) => ({ column: "region", value })));
  assert.equal(sent.ok, true);
  assert.equal(normalizeRecipientFilters("deals", [
    { column: "region", value: "Vaal" },
    { column: "region", value: "Vaal Triangle" },
  ]).ok, true);
  assert.equal(
    normalizeRecipientFilters("leads", [
      { column: "region", value: "Vaal" },
      { column: "region", value: "vaal" },
    ]).ok,
    false,
    "the same region twice is rejected",
  );

  const leads = [
    { state: "Vaal" },
    { state: "", organizationRegion: "Vaal Triangle" },
    { state: "Gauteng" },
    { state: "vaal region" },
  ];
  const regionFilters = vaal.map((value) => ({ column: "region", value }));
  assert.equal(countLeadsForView(leads, regionFilters, ""), 3);

  const deal = { region: "Vaal Triangle", owner: "Tubs" } as never;
  assert.equal(matchesDealFilters(deal, regionFilters as never), true);
  assert.equal(
    matchesDealFilters(deal, [...regionFilters, { column: "owner", value: "Someone else" }] as never),
    false,
  );
});

test("saved views keep several regions and still drop other repeated columns", () => {
  const filters = [
    { column: "region", value: "Vaal" },
    { column: "region", value: "Vaal Triangle" },
    { column: "region", value: "vaal" },
  ];
  assert.deepEqual(regionValues(normalizeLeadViewConfiguration({ filters: filters as never }).filters), [
    "Vaal",
    "Vaal Triangle",
  ]);
  assert.deepEqual(regionValues(normalizeDealViewConfiguration({ filters: filters as never }).filters), [
    "Vaal",
    "Vaal Triangle",
  ]);
  for (const normalize of [
    normalizeContactViewConfiguration,
    normalizeTaskViewConfiguration,
    normalizeDemoViewConfiguration,
  ]) {
    assert.deepEqual(regionValues(normalize({ filters }).filters), ["Vaal", "Vaal Triangle"]);
  }
  const base = { searchText: "", displayMode: "table", visibleColumns: [], pageSize: 100, options: {} };
  assert.equal(validateSavedViewConfiguration({ ...base, filters: filters.slice(0, 2) }).ok, true);
  assert.equal(validateSavedViewConfiguration({ ...base, filters }).ok, false, "same region twice");
  assert.equal(
    validateSavedViewConfiguration({
      ...base,
      filters: [
        { column: "status", value: "Open" },
        { column: "status", value: "Done" },
      ],
    }).ok,
    false,
  );
});
