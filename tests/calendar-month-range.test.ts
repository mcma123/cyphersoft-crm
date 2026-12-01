import assert from "node:assert/strict";
import test from "node:test";

import {
  dayRange,
  monthRange,
  shiftFocus,
  viewRange,
  weekDays,
  weekRange,
} from "../src/features/calendar/application/month-range.ts";

// Run under TZ=Africa/Johannesburg (UTC+2) and UTC: the ranges must not depend on the time zone.
const zone = process.env.TZ ?? "system";

test(`month range keeps the month's last day (TZ=${zone})`, () => {
  assert.deepEqual(monthRange(new Date(2026, 10, 1)), { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(monthRange(new Date(2026, 10, 30, 10, 0)), { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(monthRange(new Date(2026, 11, 1)), { start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual(monthRange(new Date(2028, 1, 1)), { start: "2028-02-01", end: "2028-02-29" });
  assert.deepEqual(monthRange(new Date(2027, 0, 15)), { start: "2027-01-01", end: "2027-01-31" });
});

test(`week range runs Monday to Sunday, across month ends (TZ=${zone})`, () => {
  // Mon 30 Nov 2026 to Sun 6 Dec 2026.
  assert.deepEqual(weekRange(new Date(2026, 10, 30)), { start: "2026-11-30", end: "2026-12-06" });
  assert.deepEqual(weekRange(new Date(2026, 11, 6, 23, 30)), { start: "2026-11-30", end: "2026-12-06" });
  // Thu 26 Nov 2026 is in the week of Mon 23 Nov.
  assert.deepEqual(weekRange(new Date(2026, 10, 26)), { start: "2026-11-23", end: "2026-11-29" });
  assert.deepEqual(weekDays(new Date(2026, 10, 30)), [
    "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
  ]);
});

test(`day range and view ranges (TZ=${zone})`, () => {
  assert.deepEqual(dayRange(new Date(2026, 10, 30, 23, 59)), { start: "2026-11-30", end: "2026-11-30" });
  assert.deepEqual(viewRange("day", "2026-11-30"), { start: "2026-11-30", end: "2026-11-30" });
  assert.deepEqual(viewRange("week", "2026-11-30"), { start: "2026-11-30", end: "2026-12-06" });
  assert.deepEqual(viewRange("month", "2026-11-30"), { start: "2026-11-01", end: "2026-11-30" });
});

test(`arrows move by a month, week or day (TZ=${zone})`, () => {
  assert.equal(shiftFocus("day", "2026-11-30", 1), "2026-12-01");
  assert.equal(shiftFocus("day", "2026-12-01", -1), "2026-11-30");
  assert.equal(shiftFocus("week", "2026-11-30", 1), "2026-12-07");
  assert.equal(shiftFocus("month", "2027-01-31", 1), "2027-02-01");
  assert.equal(shiftFocus("month", "2026-01-15", -1), "2025-12-01");
});
