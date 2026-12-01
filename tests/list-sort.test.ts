import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_LIST_SORT,
  NAME_OPTION,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  compareSortValues,
  normalizeListSort,
  sortFromViewOptions,
  sortRecords,
  sortToViewOptions,
  type SortOption,
} from "../convex/listSort.lib.ts";

type Row = { _id: string; name?: string; createdAt: string; updatedAt: string; value?: number };

const VALUE_OPTION: SortOption = { key: "value", label: "Value", kind: "number", defaultDir: "desc" };
const OPTIONS = [RECENTLY_UPDATED_OPTION, RECENTLY_ADDED_OPTION, NAME_OPTION, VALUE_OPTION];
const ACCESSORS = {
  updatedAt: (row: Row) => row.updatedAt,
  createdAt: (row: Row) => row.createdAt,
  name: (row: Row) => row.name,
  value: (row: Row) => row.value,
};

const rows: Row[] = [
  { _id: "a", name: "beta organization", createdAt: "2026-01-03T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z", value: 50 },
  { _id: "b", name: "Alpha Organization", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-03T00:00:00.000Z" },
  { _id: "c", name: "Organization 10", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-02-02T00:00:00.000Z", value: 200 },
  { _id: "d", name: "Organization 9", createdAt: "2026-01-04T00:00:00.000Z", updatedAt: "2026-02-04T00:00:00.000Z", value: 200 },
  { _id: "e", createdAt: "2026-01-05T00:00:00.000Z", updatedAt: "2026-02-05T00:00:00.000Z", value: 10 },
];

const ids = (list: Row[]) => list.map((row) => row._id).join("");

test("sorts dates newest and oldest first", () => {
  assert.equal(ids(sortRecords(rows, { key: "createdAt", dir: "desc" }, OPTIONS, ACCESSORS)), "edacb");
  assert.equal(ids(sortRecords(rows, { key: "createdAt", dir: "asc" }, OPTIONS, ACCESSORS)), "bcade");
  assert.equal(ids(sortRecords(rows, DEFAULT_LIST_SORT, OPTIONS, ACCESSORS)), "edbca");
});

test("sorts text case-insensitively and numeric-aware, with empty names last", () => {
  assert.equal(ids(sortRecords(rows, { key: "name", dir: "asc" }, OPTIONS, ACCESSORS)), "badce");
  assert.equal(ids(sortRecords(rows, { key: "name", dir: "desc" }, OPTIONS, ACCESSORS)), "cdabe");
});

test("sorts numbers with ties broken by most recently updated and empties last", () => {
  assert.equal(ids(sortRecords(rows, { key: "value", dir: "desc" }, OPTIONS, ACCESSORS)), "dcaeb");
  assert.equal(ids(sortRecords(rows, { key: "value", dir: "asc" }, OPTIONS, ACCESSORS)), "eadcb");
});

test("does not mutate the input and keeps order for unknown keys", () => {
  const copy = [...rows];
  assert.equal(ids(sortRecords(rows, { key: "missing", dir: "asc" }, OPTIONS, ACCESSORS)), ids(copy));
  sortRecords(rows, { key: "name", dir: "asc" }, OPTIONS, ACCESSORS);
  assert.deepEqual(rows, copy);
});

test("compareSortValues keeps empty values last in both directions", () => {
  assert.equal(compareSortValues(undefined, 1, "number", "asc"), 1);
  assert.equal(compareSortValues(undefined, 1, "number", "desc"), 1);
  assert.equal(compareSortValues("", "a", "text", "asc"), 1);
  assert.equal(compareSortValues(null, undefined, "date", "desc"), 0);
});

test("normalizeListSort validates keys and directions", () => {
  assert.deepEqual(normalizeListSort({ key: "name", dir: "desc" }, OPTIONS, DEFAULT_LIST_SORT), { key: "name", dir: "desc" });
  assert.deepEqual(normalizeListSort({ key: "value", dir: "sideways" }, OPTIONS, DEFAULT_LIST_SORT), { key: "value", dir: "desc" });
  assert.deepEqual(normalizeListSort({ key: "hacked", dir: "asc" }, OPTIONS, DEFAULT_LIST_SORT), DEFAULT_LIST_SORT);
  assert.deepEqual(normalizeListSort("name", OPTIONS, DEFAULT_LIST_SORT), DEFAULT_LIST_SORT);
  assert.deepEqual(normalizeListSort(null, OPTIONS, DEFAULT_LIST_SORT), DEFAULT_LIST_SORT);
});

test("saved view options round-trip the sort and omit the default", () => {
  assert.deepEqual(sortToViewOptions(DEFAULT_LIST_SORT, DEFAULT_LIST_SORT), {});
  const options = sortToViewOptions({ key: "name", dir: "asc" }, DEFAULT_LIST_SORT);
  assert.deepEqual(options, { sortKey: "name", sortDir: "asc" });
  assert.deepEqual(sortFromViewOptions(options, OPTIONS, DEFAULT_LIST_SORT), { key: "name", dir: "asc" });
  assert.deepEqual(sortFromViewOptions({ sortKey: "bogus" }, OPTIONS, DEFAULT_LIST_SORT), DEFAULT_LIST_SORT);
  assert.deepEqual(sortFromViewOptions(undefined, OPTIONS, DEFAULT_LIST_SORT), DEFAULT_LIST_SORT);
});
