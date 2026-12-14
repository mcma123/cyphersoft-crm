import assert from "node:assert/strict";
import test from "node:test";
import {
  allLeadViewColumns,
  createDefaultLeadViewConfiguration,
  normalizeLeadViewConfiguration,
} from "../src/features/leads/application/lead-views.ts";
import { countLeadsForView, matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";

test("creates a blank lead view workspace with the full table layout", () => {
  const configuration = createDefaultLeadViewConfiguration();

  assert.deepEqual(configuration.filters, []);
  assert.equal(configuration.searchText, "");
  assert.equal(configuration.displayMode, "table");
  assert.deepEqual(configuration.visibleColumns, allLeadViewColumns);
  assert.equal(configuration.pageSize, 100);
});

test("normalizes saved lead view fields and keeps one exact filter per column", () => {
  const configuration = normalizeLeadViewConfiguration({
    filters: [
      { column: "leadOwner", value: "  Bucket  " },
      { column: "leadOwner", value: "Michael" },
      { column: "company", value: "Cyphersoft" },
      { column: "rating", value: "" },
    ],
    searchText: "Johannesburg",
    displayMode: "kanban",
    visibleColumns: ["company", "leadOwner", "company"],
    pageSize: 50,
  });

  assert.deepEqual(configuration.filters, [
    { column: "leadOwner", value: "Bucket" },
    { column: "company", value: "Cyphersoft" },
  ]);
  assert.deepEqual(configuration.visibleColumns, ["leadOwner", "company"]);
  assert.equal(configuration.searchText, "Johannesburg");
  assert.equal(configuration.displayMode, "kanban");
  assert.equal(configuration.pageSize, 50);
});

test("saved lead views preserve blank filters and keep notes out of table columns", () => {
  const configuration = normalizeLeadViewConfiguration({
    filters: [
      { column: "email", value: "", operator: "isBlank" },
      { column: "notes", value: "", operator: "isBlank" },
    ],
    visibleColumns: ["email", "phone"],
  });
  assert.deepEqual(configuration.filters, [
    { column: "email", value: "", operator: "isBlank" },
    { column: "notes", value: "", operator: "isBlank" },
  ]);
  assert.deepEqual(configuration.visibleColumns, ["phone", "email"]);
  assert.deepEqual(normalizeLeadViewConfiguration({
    filters: [{ column: "notes", value: "text" }],
  }).filters, []);
});

test("blank matching treats whitespace and missing values as blank but not zero", () => {
  const blank = (column: string) => ({ column, value: "", operator: "isBlank" as const });
  const lead = { email: "  ", phone: "", mobile: undefined, notes: [], numberOfTimesContacted: 0 };
  for (const column of ["email", "phone", "mobile", "notes"]) {
    assert.equal(matchesLeadExactFilter(lead, blank(column)), true);
  }
  assert.equal(matchesLeadExactFilter(lead, blank("numberOfTimesContacted")), false);
  assert.equal(matchesLeadExactFilter({ ...lead, notes: [{ text: "A note" }] }, blank("notes")), false);
  assert.equal(matchesLeadExactFilter({ ...lead, email: "a@example.com" }, blank("email")), false);
  assert.equal(countLeadsForView([lead, { ...lead, email: "a@example.com" }], [blank("email"), blank("notes")], ""), 1);
});

test("falls back to safe workspace defaults for unsupported layout values", () => {
  const configuration = normalizeLeadViewConfiguration({
    filters: [],
    searchText: "",
    displayMode: "unsupported" as never,
    visibleColumns: [] as never,
    pageSize: 75 as never,
  });

  assert.equal(configuration.displayMode, "table");
  assert.deepEqual(configuration.visibleColumns, allLeadViewColumns);
  assert.equal(configuration.pageSize, 100);
});

test("separate tab configurations do not mutate one another", () => {
  const first = createDefaultLeadViewConfiguration();
  const second = normalizeLeadViewConfiguration({ ...first, searchText: "Michael" });

  assert.equal(first.searchText, "");
  assert.equal(second.searchText, "Michael");
  assert.notEqual(first, second);
});

test("counts leads using each view's exact filters and search", () => {
  const leads = [
    {
      leadOwner: "Michael",
      firstName: "Debby",
      lastName: "Singh",
      company: "Benoni Christian Organization",
      score: 80,
    },
    {
      ownerName: "Michael",
      firstName: "Brian",
      lastName: "Mpya",
      company: "Private Training College",
      score: 50,
    },
    {
      leadOwner: "Bucket",
      firstName: "Debby",
      lastName: "Mokoena",
      company: "Another Organization",
      score: 80,
    },
  ];

  assert.equal(countLeadsForView(leads, [], ""), 3);
  assert.equal(countLeadsForView(leads, [{ column: "leadOwner", value: "Michael" }], ""), 2);
  assert.equal(countLeadsForView(leads, [{ column: "leadOwner", value: "Michael" }], "debby"), 1);
  assert.equal(countLeadsForView(leads, [{ column: "rating", value: "80" }], ""), 2);
});

test("lead views default to Recently updated and keep a valid persisted sort", () => {
  assert.deepEqual(createDefaultLeadViewConfiguration().sort, { key: "updatedAt", dir: "desc" });
  assert.deepEqual(normalizeLeadViewConfiguration({}).sort, { key: "updatedAt", dir: "desc" });
  assert.deepEqual(
    normalizeLeadViewConfiguration({ sort: { key: "company", dir: "desc" } }).sort,
    { key: "company", dir: "desc" },
  );
});

test("lead views drop invalid sorts to the default and repair invalid directions", () => {
  assert.deepEqual(
    normalizeLeadViewConfiguration({ sort: { key: "bogus", dir: "asc" } }).sort,
    { key: "updatedAt", dir: "desc" },
  );
  assert.deepEqual(
    normalizeLeadViewConfiguration({ sort: "company" as never }).sort,
    { key: "updatedAt", dir: "desc" },
  );
  assert.deepEqual(
    normalizeLeadViewConfiguration({ sort: { key: "name", dir: "sideways" } as never }).sort,
    { key: "name", dir: "asc" },
  );
});

test("Lead Received shows the date and time in South African time and is not a filter", async () => {
  const { formatLeadReceived, leadFilterableColumns } = await import(
    "../src/features/leads/application/filter-leads.ts"
  );
  const { firstSubmittedAt } = await import("../convex/leadReceived.lib.ts");

  assert.equal(formatLeadReceived("2026-10-26T08:12:33.000Z"), "26 Oct 2026, 10:12");
  assert.equal(formatLeadReceived(""), "-");
  assert.equal(formatLeadReceived("not a date"), "-");
  assert.ok(allLeadViewColumns.includes("receivedAt"));
  assert.ok(!leadFilterableColumns.some((column) => column.key === "receivedAt"));

  assert.equal(
    firstSubmittedAt([
      { submittedAt: "2026-10-01T09:00:00.000Z", outcome: "duplicate" },
      { submittedAt: "2026-10-05T09:00:00.000Z", outcome: "created" },
    ]),
    "2026-10-05T09:00:00.000Z",
  );
  assert.equal(firstSubmittedAt([]), undefined);
});
