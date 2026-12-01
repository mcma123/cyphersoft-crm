import assert from "node:assert/strict";
import test from "node:test";
import {
  addedPeriodRange,
  isActivityInRange,
  isAddedInRange,
  isRecordInPeriod,
  periodFieldForSort,
  normalizeAddedPeriod,
  shiftDateKey,
  storedAddedPeriod,
} from "../convex/addedPeriod.lib.ts";

// Africa/Johannesburg is UTC+2 with no DST: local midnight is 22:00 UTC the day before.
const johannesburgMidnight = (dateKey: string) => Date.parse(`${dateKey}T00:00:00+02:00`);

test("unknown periods mean no date filter and are stored as absent", () => {
  assert.equal(normalizeAddedPeriod("last-year"), "any");
  assert.equal(normalizeAddedPeriod(undefined), "any");
  assert.equal(storedAddedPeriod("any"), undefined);
  assert.equal(storedAddedPeriod("today"), "today");
  assert.equal(addedPeriodRange("any", "2026-10-20", johannesburgMidnight), null);
});

test("periods are whole workspace-local calendar days", () => {
  assert.deepEqual(addedPeriodRange("today", "2026-10-20", johannesburgMidnight), {
    from: "2026-10-19T22:00:00.000Z",
    fromDay: "2026-10-20",
    toDay: "2026-10-21",
  });
  assert.deepEqual(addedPeriodRange("yesterday", "2026-10-20", johannesburgMidnight), {
    from: "2026-10-18T22:00:00.000Z",
    to: "2026-10-19T22:00:00.000Z",
    fromDay: "2026-10-19",
    toDay: "2026-10-20",
  });
  // Past 7 days = today plus the six days before.
  assert.deepEqual(addedPeriodRange("7d", "2026-10-20", johannesburgMidnight), {
    from: "2026-10-13T22:00:00.000Z",
    fromDay: "2026-10-14",
    toDay: "2026-10-21",
  });
});

test("date keys shift across month and year ends", () => {
  assert.equal(shiftDateKey("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDateKey("2027-01-03", -6), "2026-12-28");
});

test("createdAt matching includes from and excludes to", () => {
  const yesterday = addedPeriodRange("yesterday", "2026-10-20", johannesburgMidnight);
  assert.equal(isAddedInRange("2026-10-18T22:00:00.000Z", yesterday), true);
  assert.equal(isAddedInRange("2026-10-19T21:59:59.999Z", yesterday), true);
  assert.equal(isAddedInRange("2026-10-19T22:00:00.000Z", yesterday), false);
  assert.equal(isAddedInRange("2026-10-18T21:59:59.999Z", yesterday), false);
  assert.equal(isAddedInRange(undefined, yesterday), false);
  assert.equal(isAddedInRange(undefined, null), true);
});

test("the period filters on the sort's date field", () => {
  assert.equal(periodFieldForSort("lastActivityAt"), "lastActivityAt");
  assert.equal(periodFieldForSort("updatedAt"), "updatedAt");
  assert.equal(periodFieldForSort("createdAt"), "createdAt");
  assert.equal(periodFieldForSort("name"), "createdAt");
  assert.equal(periodFieldForSort(undefined), "createdAt");
});

test("a lead added yesterday and contacted today is in Today for Last activity", () => {
  const today = addedPeriodRange("today", "2026-10-27", johannesburgMidnight);
  const yesterday = addedPeriodRange("yesterday", "2026-10-27", johannesburgMidnight);
  const lead = {
    createdAt: "2026-10-26T09:00:00.000Z",
    updatedAt: "2026-10-27T09:25:00.000Z",
    lastActivityAt: "2026-10-27T09:25:00.000Z",
    lastContactDate: "2026-10-27",
  };
  assert.equal(isRecordInPeriod(lead, "lastActivityAt", today), true);
  assert.equal(isRecordInPeriod(lead, "lastActivityAt", yesterday), false);
  assert.equal(isRecordInPeriod(lead, "updatedAt", today), true);
  assert.equal(isRecordInPeriod(lead, "createdAt", today), false);
  assert.equal(isRecordInPeriod(lead, "createdAt", yesterday), true);
});

test("Last activity also matches the day-only Last Contact Date", () => {
  const today = addedPeriodRange("today", "2026-10-27", johannesburgMidnight);
  const yesterday = addedPeriodRange("yesterday", "2026-10-27", johannesburgMidnight);
  const contactedOnly = { lastActivityAt: "2026-09-01T08:00:00.000Z", lastContactDate: "2026-10-27" };
  assert.equal(isActivityInRange(contactedOnly, today), true);
  assert.equal(isActivityInRange(contactedOnly, yesterday), false);
  assert.equal(isActivityInRange({ lastContactDate: "2026-10-26" }, yesterday), true);
  // Legacy free-text Last Contact values never match a period.
  assert.equal(isActivityInRange({ lastContactDate: "27 Oct, 09:30" }, today), false);
  assert.equal(isActivityInRange({}, today), false);
  assert.equal(isActivityInRange({}, null), true);
});

test("Past 90 days is today plus the 89 days before", () => {
  assert.equal(normalizeAddedPeriod("90d"), "90d");
  assert.deepEqual(addedPeriodRange("90d", "2026-11-02", johannesburgMidnight), {
    from: "2026-08-04T22:00:00.000Z",
    fromDay: "2026-08-05",
    toDay: "2026-11-03",
  });
});
