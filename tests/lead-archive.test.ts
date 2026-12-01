import assert from "node:assert/strict";
import test from "node:test";
import { countLeadsForView } from "../convex/leadViewCounts.lib.ts";

test("saved-view counts exclude archived leads", () => {
  const leads = [
    { company: "Sunrise Primary", leadStatus: "New" },
    { company: "Sunrise High", leadStatus: "New", archivedAt: "2026-10-08T10:00:00.000Z" },
    { company: "Hill College", leadStatus: "Contacted" },
  ];
  assert.equal(countLeadsForView(leads, [], ""), 2);
  assert.equal(countLeadsForView(leads, [{ column: "leadStatus", value: "New" }], ""), 1);
  assert.equal(countLeadsForView(leads, [], "sunrise"), 1);
});
