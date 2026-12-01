import assert from "node:assert/strict";
import test from "node:test";
import {
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  sortRecords,
} from "../convex/listSort.lib.ts";
import {
  DEFAULT_LEAD_SORT,
  LEAD_SORT_OPTIONS,
  leadSortAccessors,
  normalizeLeadSort,
} from "../src/features/leads/application/lead-sort.ts";

const leads = [
  {
    _id: "a",
    name: "Zanele Dube",
    company: "Benoni Organization",
    value: 1000,
    annualRevenue: 5000,
    score: 40,
    lastActivityAt: "2026-10-01T08:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-10-01T08:00:00.000Z",
  },
  {
    _id: "b",
    name: "adam Smith",
    company: "Alberton College",
    value: 3000,
    score: 90,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-10-05T08:00:00.000Z",
  },
  {
    _id: "c",
    name: "Mpho Nkosi",
    company: "Centurion Academy",
    value: 2000,
    score: 70,
    lastActivityAt: "2026-10-10T08:00:00.000Z",
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-09-01T08:00:00.000Z",
  },
];

const ids = (key: string, dir: "asc" | "desc") =>
  sortRecords(leads, { key, dir }, LEAD_SORT_OPTIONS, leadSortAccessors).map((lead) => lead._id);

test("lead sort options start with the shared options and default to Recently updated", () => {
  assert.deepEqual(LEAD_SORT_OPTIONS[0], RECENTLY_UPDATED_OPTION);
  assert.deepEqual(LEAD_SORT_OPTIONS[1], RECENTLY_ADDED_OPTION);
  assert.deepEqual(DEFAULT_LEAD_SORT, { key: "updatedAt", dir: "desc" });
  for (const option of LEAD_SORT_OPTIONS) {
    assert.equal(typeof leadSortAccessors[option.key], "function", option.key);
  }
});

test("lead sort accessors order the stored lead documents", () => {
  assert.deepEqual(ids("updatedAt", "desc"), ["b", "a", "c"]);
  assert.deepEqual(ids("createdAt", "desc"), ["b", "c", "a"]);
  assert.deepEqual(ids("name", "asc"), ["b", "c", "a"]);
  assert.deepEqual(ids("company", "asc"), ["b", "a", "c"]);
  // Annual revenue overrides the legacy value.
  assert.deepEqual(ids("value", "desc"), ["a", "b", "c"]);
});

test("leads without activity sort last in both directions; next action date is no longer a sort", () => {
  assert.deepEqual(ids("lastActivityAt", "desc"), ["c", "a", "b"]);
  assert.deepEqual(ids("lastActivityAt", "asc"), ["a", "c", "b"]);
  assert.ok(!LEAD_SORT_OPTIONS.some((option) => option.key === "nextActionDate"));
});

test("normalizeLeadSort rejects unknown keys", () => {
  assert.deepEqual(normalizeLeadSort({ key: "value" }), { key: "value", dir: "desc" });
  // Score is no longer a sort; saved views that used it fall back to the default.
  assert.deepEqual(normalizeLeadSort({ key: "score" }), DEFAULT_LEAD_SORT);
  assert.deepEqual(normalizeLeadSort({ key: "owner", dir: "asc" }), DEFAULT_LEAD_SORT);
  assert.deepEqual(normalizeLeadSort(null), DEFAULT_LEAD_SORT);
});

test("saved views without a stored sort count their period on Recently updated, like the list", async () => {
  const { effectiveLeadSortKey } = await import("../convex/leadSort.lib.ts");
  const { periodFieldForSort } = await import("../convex/addedPeriod.lib.ts");
  assert.equal(effectiveLeadSortKey(undefined), "updatedAt");
  assert.equal(effectiveLeadSortKey({ key: "score", dir: "desc" }), "updatedAt");
  assert.equal(effectiveLeadSortKey({ key: "createdAt", dir: "desc" }), "createdAt");
  assert.equal(periodFieldForSort(effectiveLeadSortKey(undefined)), "updatedAt");
});
