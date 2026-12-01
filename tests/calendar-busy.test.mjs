import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

// The busy rule imports other .lib files, so bundle it like tests/quote-email.test.mjs.
const bundle = await build({
  stdin: {
    contents: `export { availableSlots } from './convex/bookingSlots.lib';
      export { busyItemsForUser, calendarInstant } from './convex/calendarBusy.lib';
      export { teamBlockEmail, teamBlockSourceRef } from './convex/teamBlock.lib';`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  createRequire(import.meta.url), loaded, loaded.exports,
);
const { availableSlots, busyItemsForUser, calendarInstant, teamBlockEmail, teamBlockSourceRef } = loaded.exports;

const TZ = "Africa/Johannesburg";
const base = { cancelled: false, sourceType: "meeting" };

test("busy time: personal blocks, team blocks, meetings and demos the person is on", () => {
  const items = busyItemsForUser({
    userId: "nthabiseng",
    timeZone: TZ,
    events: [
      { ...base, id: "personal", title: "Busy – Dentist", sourceType: "blocked_time", blockScope: "personal", ownerUserId: "nthabiseng", createdByUserId: "nthabiseng", startAt: "2026-11-16T08:00:00.000Z", endAt: "2026-11-16T09:00:00.000Z" },
      { ...base, id: "team", title: "Busy – Staff training", sourceType: "blocked_time", blockScope: "team", ownerUserId: "barry", createdByUserId: "barry", startAt: "2026-11-16T10:00:00.000Z", endAt: "2026-11-16T12:00:00.000Z" },
      { ...base, id: "someone-else", title: "Barry's dentist", sourceType: "blocked_time", blockScope: "personal", ownerUserId: "barry", createdByUserId: "barry", startAt: "2026-11-16T13:00:00.000Z", endAt: "2026-11-16T14:00:00.000Z" },
      { ...base, id: "zoom", title: "Zoom with supplier", attendeeUserIds: ["nthabiseng"], createdByUserId: "michael", startAt: "2026-11-17T07:00:00.000Z", durationMinutes: 30 },
      { ...base, id: "manual", title: "Manual meeting", createdByUserId: "nthabiseng", startAt: "2026-11-17T14:00", endAt: "2026-11-17T15:00" },
      { ...base, id: "cancelled", title: "Cancelled", cancelled: true, createdByUserId: "nthabiseng", startAt: "2026-11-17T08:00:00.000Z" },
    ],
    demos: [
      { id: "d1", title: "Eastern Hills demo", status: "Scheduled", scheduledAt: "2026-11-18T08:00:00.000Z", salespersonUserId: "nthabiseng" },
      { id: "d2", title: "Cancelled demo", status: "Cancelled", scheduledAt: "2026-11-18T10:00:00.000Z", salespersonUserId: "nthabiseng" },
      { id: "d3", title: "Barry's demo", status: "Scheduled", scheduledAt: "2026-11-18T12:00:00.000Z", salespersonUserId: "barry", attendeeUserIds: ["nthabiseng"] },
    ],
  });
  assert.deepEqual(items.map((item) => item.id), ["personal", "team", "zoom", "manual", "demo:d1", "demo:d3"]);
  const manual = items.find((item) => item.id === "manual");
  // Local wall time 14:00 in Johannesburg is 12:00 UTC.
  assert.equal(new Date(manual.start).toISOString(), "2026-11-17T12:00:00.000Z");
  assert.equal(items.find((item) => item.id === "zoom").end - items.find((item) => item.id === "zoom").start, 30 * 60_000);
});

test("a demo's meeting counts once, and not after the demo moved", () => {
  const items = busyItemsForUser({
    userId: "tubs",
    timeZone: TZ,
    events: [
      { ...base, id: "meet-new", title: "Demo meeting", sourceType: "demo", demoId: "d1", createdByUserId: "tubs", startAt: "2026-11-13T08:00:00.000Z", durationMinutes: 60 },
      { ...base, id: "meet-old", title: "Old demo meeting", sourceType: "demo", demoId: "d1", createdByUserId: "tubs", startAt: "2026-11-10T09:00:00.000Z", durationMinutes: 60 },
    ],
    demos: [{ id: "d1", title: "Demo", status: "Rescheduled", scheduledAt: "2026-11-13T08:00:00.000Z", salespersonUserId: "tubs", calendarEventId: "meet-new" }],
  });
  assert.deepEqual(items.map((item) => item.id), ["meet-new"]);
});

test("booking links don't offer blocked time", () => {
  const rules = {
    // Monday 08:00–12:00 only.
    weekHours: [{ day: 1, startMinutes: 8 * 60, endMinutes: 12 * 60 }],
    meetingMinutes: 30,
    minNoticeMinutes: 0,
    horizonDays: 14,
    bufferMinutes: 0,
    maxPerDay: 4,
  };
  const now = Date.parse("2026-11-15T00:00:00.000Z");
  const monday = (slots) =>
    slots.filter((slot) => slot.date === "2026-11-16").map((slot) => slot.time);
  const free = monday(availableSlots(rules, [], now, TZ));
  const blocked = monday(
    availableSlots(
      rules,
      [{ start: calendarInstant("2026-11-16T09:00", TZ), end: calendarInstant("2026-11-16T11:00", TZ) }],
      now,
      TZ,
    ),
  );
  assert.ok(free.includes("09:30") && free.includes("10:30"));
  assert.ok(!blocked.some((time) => time >= "09:00" && time < "11:00"), blocked.join(","));
  assert.ok(blocked.includes("08:00") && blocked.includes("11:00"));
});

test("team block email says who blocked what, and the free-again version", () => {
  const blocked = teamBlockEmail({
    kind: "blocked",
    recipientName: "Barry Berkowitz",
    blockedByName: "Nthabiseng",
    title: "Staff training",
    when: "Monday, 16 November 2026, 12:00–14:00",
    zone: "Africa/Johannesburg",
    joinUrl: "https://meet.google.com/abc",
    calendarAttached: true,
  });
  assert.equal(blocked.subject, "Team time blocked: Staff training, Monday, 16 November 2026, 12:00–14:00");
  assert.match(blocked.text, /^Hi Barry,/);
  assert.match(blocked.text, /Nthabiseng blocked out .* for the whole team: Staff training/);
  assert.match(blocked.text, /Join the meeting: https:\/\/meet\.google\.com\/abc/);
  const removed = teamBlockEmail({ kind: "removed", recipientName: "", blockedByName: "Nthabiseng", title: "Staff training", when: "Monday", zone: "Africa/Johannesburg" });
  assert.match(removed.subject, /^Team time freed/);
  assert.match(removed.text, /free again/);
  assert.equal(teamBlockSourceRef("e1", "blocked", "u1"), "team_block:e1:blocked:u1");
});
