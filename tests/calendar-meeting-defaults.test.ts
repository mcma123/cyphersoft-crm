import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultMeetingStart,
  defaultRecordedMeetingDate,
  isRecordedStartInFuture,
  localDateKey,
} from "../src/features/calendar/application/meeting-slot-defaults.ts";
import { recordedMeetingNote, recordedMeetingWallTimes } from "../convex/recordedMeetings.lib.ts";

// Local wall-clock dates, so the tests hold in any time zone.
const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min);

test("localDateKey uses the local date", () => {
  assert.equal(localDateKey(at(2026, 11, 19, 23, 50)), "2026-11-19");
  assert.equal(localDateKey(at(2026, 1, 5, 0, 5)), "2026-01-05");
});

test("a clicked future day starts at 09:00 that day", () => {
  assert.deepEqual(defaultMeetingStart("2026-11-19", at(2026, 11, 11, 14, 7)), { date: "2026-11-19", time: "09:00" });
});

test("today starts at the next 15-minute slot about an hour ahead", () => {
  const now = at(2026, 11, 11, 14, 7);
  assert.deepEqual(defaultMeetingStart("2026-11-11", now), { date: "2026-11-11", time: "15:15" });
  assert.deepEqual(defaultMeetingStart(null, now), { date: "2026-11-11", time: "15:15" });
  assert.deepEqual(defaultMeetingStart(null, at(2026, 11, 11, 14, 0)), { date: "2026-11-11", time: "15:00" });
});

test("a past day falls back to today", () => {
  assert.deepEqual(defaultMeetingStart("2026-11-01", at(2026, 11, 11, 10, 20)), { date: "2026-11-11", time: "11:30" });
});

test("late at night it rolls to tomorrow at 09:00", () => {
  assert.deepEqual(defaultMeetingStart(null, at(2026, 11, 11, 23, 30)), { date: "2026-11-12", time: "09:00" });
  assert.deepEqual(defaultMeetingStart("2026-11-30", at(2026, 11, 30, 23, 10)), { date: "2026-12-01", time: "09:00" });
});

test("a malformed date is ignored", () => {
  assert.deepEqual(defaultMeetingStart("19 Nov", at(2026, 11, 11, 8, 0)), { date: "2026-11-11", time: "09:00" });
});

test("recording a past meeting defaults to yesterday, or the clicked past day", () => {
  const now = at(2026, 11, 24, 9, 0);
  assert.equal(defaultRecordedMeetingDate(null, now), "2026-11-23");
  assert.equal(defaultRecordedMeetingDate("2026-11-20", now), "2026-11-20");
  assert.equal(defaultRecordedMeetingDate("2026-11-24", now), "2026-11-24");
  assert.equal(defaultRecordedMeetingDate("2026-11-30", now), "2026-11-23");
  assert.equal(defaultRecordedMeetingDate(null, at(2026, 12, 1, 8, 0)), "2026-11-30");
});

test("a recorded meeting cannot start in the future", () => {
  const now = at(2026, 11, 24, 14, 30);
  assert.equal(isRecordedStartInFuture("2026-11-23", "16:00", now), false);
  assert.equal(isRecordedStartInFuture("2026-11-24", "14:30", now), false);
  assert.equal(isRecordedStartInFuture("2026-11-24", "14:31", now), true);
  assert.equal(isRecordedStartInFuture("2026-11-25", "08:00", now), true);
});

test("recorded meeting wall times add the duration and roll over midnight", () => {
  assert.deepEqual(recordedMeetingWallTimes("2026-11-23", "10:00", 45), {
    startAt: "2026-11-23T10:00",
    endAt: "2026-11-23T10:45",
  });
  assert.deepEqual(recordedMeetingWallTimes("2026-11-30", "23:30", 60), {
    startAt: "2026-11-30T23:30",
    endAt: "2026-12-01T00:30",
  });
  assert.throws(() => recordedMeetingWallTimes("2026-11-23", "9:00", 30));
});

test("the recorded meeting note says when, where and what", () => {
  assert.equal(
    recordedMeetingNote({ date: "2026-11-23", time: "10:00", locationMode: "Onsite", title: "Intro", notes: " Keen on Q1 " }),
    "Meeting held 23 Nov 2026 10:00 (In person): Intro\nKeen on Q1",
  );
  assert.equal(
    recordedMeetingNote({ date: "2026-01-05", time: "14:30", locationMode: "Unspecified", title: "Catch-up" }),
    "Meeting held 5 Jan 2026 14:30: Catch-up",
  );
});
