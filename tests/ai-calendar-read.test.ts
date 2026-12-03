import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_CALENDAR_DAYS,
  addDays,
  agendaLink,
  calendarOwnerName,
  calendarTypeLabel,
  calendarWindow,
  inWindow,
  splitWallTime,
} from "../convex/ai/calendarRead.lib.ts";

test("window defaults to today, swaps reversed dates and caps at 31 days", () => {
  assert.deepEqual(calendarWindow(undefined, undefined, "2026-12-03"), { from: "2026-12-03", to: "2026-12-03", truncated: false });
  assert.deepEqual(calendarWindow("2026-12-07", "2026-12-01", "2026-12-03"), { from: "2026-12-01", to: "2026-12-07", truncated: false });
  const long = calendarWindow("2026-12-01", "2027-03-01", "2026-12-03");
  assert.equal(long.to, addDays("2026-12-01", MAX_CALENDAR_DAYS - 1));
  assert.equal(long.truncated, true);
  assert.deepEqual(calendarWindow("nonsense", "also bad", "2026-12-03"), { from: "2026-12-03", to: "2026-12-03", truncated: false });
});

test("date arithmetic crosses months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("owner filter: me by default, all, or a named person", () => {
  assert.equal(calendarOwnerName(undefined, "Lerato Molefe"), "Lerato Molefe");
  assert.equal(calendarOwnerName("me", "Lerato Molefe"), "Lerato Molefe");
  assert.equal(calendarOwnerName("All", "Lerato Molefe"), undefined);
  assert.equal(calendarOwnerName("everyone", "Lerato Molefe"), undefined);
  assert.equal(calendarOwnerName("Sam Dube", "Lerato Molefe"), "Sam Dube");
});

test("window membership uses the wall-time date", () => {
  const window = { from: "2026-12-03", to: "2026-12-05" };
  assert.equal(inWindow("2026-12-03T08:00", window), true);
  assert.equal(inWindow("2026-12-05T23:59", window), true);
  assert.equal(inWindow("2026-12-06T00:00", window), false);
  assert.equal(inWindow("2026-12-02T23:59", window), false);
});

test("labels, links and time parts", () => {
  assert.equal(calendarTypeLabel("meeting"), "Meeting");
  assert.equal(calendarTypeLabel("follow_up"), "Follow-up");
  assert.equal(calendarTypeLabel("something_new"), "Event");
  assert.equal(agendaLink("task_reminder", "t1"), "/tasks?task=t1");
  assert.equal(agendaLink("demo", "d1"), "/demos?demo=d1");
  assert.equal(agendaLink("meeting", "m1"), "/calendar");
  assert.deepEqual(splitWallTime("2026-12-04T15:00"), { date: "2026-12-04", time: "15:00" });
  assert.deepEqual(splitWallTime(null), { date: "", time: "" });
});
