import assert from "node:assert/strict";
import test from "node:test";
import {
  allDealViewColumns,
  createDefaultDealViewConfiguration,
  normalizeDealViewConfiguration,
  sameDealViewConfiguration,
} from "../src/features/deals/application/deal-views.ts";
import { countDealsForView } from "../convex/dealViewCounts.lib.ts";
import { isDealPipelineVisible } from "../convex/dealVisibility.lib.ts";
import {
  DEAL_SORT_OPTIONS,
  DEFAULT_DEAL_SORT,
  sortDeals,
} from "../src/features/deals/application/deal-sort.ts";

test("creates a blank deal view workspace with the full table layout", () => {
  const configuration = createDefaultDealViewConfiguration();

  assert.deepEqual(configuration.filters, []);
  assert.equal(configuration.searchText, "");
  assert.equal(configuration.displayMode, "table");
  assert.deepEqual(configuration.visibleColumns, allDealViewColumns);
  assert.deepEqual(configuration.sort, { key: "updatedAt", dir: "desc" });
});

test("normalizes saved deal view fields and keeps one exact filter per column", () => {
  const configuration = normalizeDealViewConfiguration({
    filters: [
      { column: "owner", value: "  Michael  " },
      { column: "owner", value: "Bucket" },
      { column: "stage", value: "Approved" },
      { column: "status", value: "" },
    ],
    searchText: "Johannesburg",
    displayMode: "kanban",
    visibleColumns: ["stage", "name", "stage"],
  });

  assert.deepEqual(configuration.filters, [
    { column: "owner", value: "Michael" },
    { column: "stage", value: "Approved" },
  ]);
  assert.deepEqual(configuration.visibleColumns, ["name", "stage"]);
  assert.equal(configuration.searchText, "Johannesburg");
  assert.equal(configuration.displayMode, "kanban");
});

test("falls back to safe deal workspace defaults", () => {
  const configuration = normalizeDealViewConfiguration({
    filters: [],
    searchText: "",
    displayMode: "unsupported" as never,
    visibleColumns: [] as never,
  });

  assert.equal(configuration.displayMode, "table");
  assert.deepEqual(configuration.visibleColumns, allDealViewColumns);
});

test("counts only pipeline-visible deals using exact filters and search", () => {
  const base = {
    contactEmail: "contact@example.com",
    closeDate: "2026-12-01",
  };
  const deals = [
    {
      ...base,
      name: "Approved organization rollout",
      account: "Benoni Christian Organization",
      contactName: "Debby Singh",
      stage: "Approved",
      status: "On Track",
      value: 80_000,
      probability: 80,
      ownerName: "Michael",
    },
    {
      ...base,
      name: "Quoted training",
      account: "Private Training College",
      contactName: "Brian Mpya",
      stage: "Quote Sent",
      status: "On Track",
      value: 50_000,
      probability: 50,
      ownerName: "Michael",
    },
    {
      ...base,
      name: "Zero-value lead opportunity",
      account: "Another Organization",
      contactName: "Debby Mokoena",
      stage: "Contacted",
      status: "On Track",
      value: 0,
      probability: 20,
      ownerName: "Bucket",
    },
  ];

  assert.equal(countDealsForView(deals, [], ""), 2);
  assert.equal(countDealsForView(deals, [], ""), deals.filter(isDealPipelineVisible).length);
  assert.equal(countDealsForView(deals, [{ column: "owner", value: "Michael" }], ""), 2);
  assert.equal(countDealsForView(deals, [{ column: "stage", value: "Approved" }], "organization"), 1);
  assert.equal(countDealsForView(deals, [], "debby"), 1);
});

test("view counts and the Deals pipeline agree on 40%+, Closed Lost history, and Closed Won", () => {
  const base = { name: "D", account: "A", contactName: "C", contactEmail: "", stage: "", closeDate: "", ownerName: "O" };
  const cases = [
    { ...base, status: "On Track", value: 0, probability: 40 },
    { ...base, status: "On Track", value: 9_000, probability: 20 },
    { ...base, status: "On Track", value: 9_000, probability: 10 },
    { ...base, status: "Closed Won", value: 0, probability: 100 },
    { ...base, status: "Closed Lost", value: 5_000, probability: 0 },
    { ...base, status: "Closed Lost", value: 0, probability: 0 },
  ];
  assert.deepEqual(cases.map(isDealPipelineVisible), [true, false, false, true, true, false]);
  for (const deal of cases) {
    assert.equal(countDealsForView([deal], [], ""), isDealPipelineVisible(deal) ? 1 : 0);
  }
});

test("persists a valid deal view sort and falls back for invalid or legacy values", () => {
  assert.deepEqual(
    normalizeDealViewConfiguration({ sort: { key: "value", dir: "asc" } }).sort,
    { key: "value", dir: "asc" },
  );
  // Missing direction takes the option default (close date: soonest first).
  assert.deepEqual(
    normalizeDealViewConfiguration({ sort: { key: "closeDate" } as never }).sort,
    { key: "closeDate", dir: "asc" },
  );
  assert.deepEqual(
    normalizeDealViewConfiguration({ sort: { key: "secretField", dir: "asc" } as never }).sort,
    DEFAULT_DEAL_SORT,
  );
  // Legacy saved views have no sort field.
  assert.deepEqual(normalizeDealViewConfiguration({ filters: [] }).sort, DEFAULT_DEAL_SORT);
  assert.ok(DEAL_SORT_OPTIONS.every((option) => option.key && option.label));
});

test("sorts deals by the selected option with empty values last", () => {
  const deals = [
    { id: "a", name: "Beta", account: "Zulu", value: 100, probability: 20, closeDate: "2026-12-01", updatedAt: "2026-10-01" },
    { id: "b", name: "alpha", account: "Alpha", value: 500, probability: 80, closeDate: "", updatedAt: "2026-10-03" },
    { id: "c", name: "Gamma", account: "Mike", value: 300, probability: 50, closeDate: "2026-11-01", updatedAt: "2026-10-02", lastActivityAt: "2026-10-05" },
  ];
  const ids = (sort: { key: string; dir: "asc" | "desc" }) => sortDeals(deals, sort).map((deal) => deal.id);

  assert.deepEqual(ids(DEFAULT_DEAL_SORT), ["b", "c", "a"]);
  assert.deepEqual(ids({ key: "name", dir: "asc" }), ["b", "a", "c"]);
  assert.deepEqual(ids({ key: "value", dir: "desc" }), ["b", "c", "a"]);
  assert.deepEqual(ids({ key: "closeDate", dir: "asc" }), ["c", "a", "b"]);
  assert.deepEqual(ids({ key: "closeDate", dir: "desc" }), ["a", "c", "b"]);
  assert.deepEqual(ids({ key: "lastActivityAt", dir: "desc" }), ["c", "b", "a"]);
});

test("a saved Deals view has unsaved changes only when its normalized configuration differs", () => {
  const stored = createDefaultDealViewConfiguration();
  assert.equal(sameDealViewConfiguration(stored, { ...stored }), true);
  assert.equal(
    sameDealViewConfiguration(stored, { ...stored, filters: [{ column: "probability", value: "40" }] }),
    false,
  );
});
