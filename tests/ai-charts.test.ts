import assert from "node:assert/strict";
import test from "node:test";
import { dueDateBuckets, groupForChart } from "../convex/ai/charts.lib.ts";

test("groups count and sum per label, largest first", () => {
  const deals = [
    { stage: "Quote", value: 100 },
    { stage: "Negotiation", value: 50 },
    { stage: "Quote", value: 25 },
    { stage: " ", value: 5 },
  ];
  assert.deepEqual(groupForChart(deals, (deal) => deal.stage, { secondaryOf: (deal) => deal.value }), [
    { label: "Quote", value: 2, secondary: 125 },
    { label: "Negotiation", value: 1, secondary: 50 },
    { label: "Unknown", value: 1, secondary: 5 },
  ]);
});

test("long tails fold into Other", () => {
  const records = ["a", "a", "a", "b", "b", "c", "d", "e"].map((label) => ({ label }));
  const points = groupForChart(records, (record) => record.label, { limit: 3 });
  assert.deepEqual(points, [
    { label: "a", value: 3 },
    { label: "b", value: 2 },
    { label: "Other", value: 3 },
  ]);
});

test("due-date buckets cover the next 7 days and ignore dates outside", () => {
  const points = dueDateBuckets(["2026-12-03", "2026-12-03", "2026-12-09", "2026-12-10", "2026-12-01"], "2026-12-03");
  assert.equal(points.length, 7);
  assert.deepEqual(points[0], { label: "Thu 3", value: 2 });
  assert.deepEqual(points[6], { label: "Wed 9", value: 1 });
  assert.equal(points.reduce((sum, point) => sum + point.value, 0), 3);
});
