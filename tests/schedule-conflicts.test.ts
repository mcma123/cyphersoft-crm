import assert from "node:assert/strict";
import test from "node:test";
import { itemEnd, overlappingItems } from "../convex/scheduleConflicts.lib.ts";

const at = (time: string) => Date.parse(`2026-11-13T${time}:00.000Z`);
const hour = 60 * 60_000;

test("a demo or meeting already in the new slot is a clash; back-to-back is not", () => {
  const items = [
    { id: "demo:a", title: "Laerskool demo", start: at("08:00"), end: at("09:00") },
    { id: "evt-b", title: "Team meeting", start: at("08:30"), end: at("08:45") },
    { id: "demo:c", title: "Earlier demo", start: at("07:00"), end: at("08:00") },
    { id: "demo:d", title: "Later demo", start: at("09:00"), end: at("10:00") },
    { id: "evt-e", title: "Long workshop", start: at("06:00"), end: at("08:15") },
  ];
  const clashes = overlappingItems({ start: at("08:00"), end: at("08:00") + hour }, items);
  assert.deepEqual(clashes.map((item) => item.id), ["evt-e", "demo:a", "evt-b"]);
});

test("the demo being moved and its own meeting are not clashes", () => {
  const items = [
    { id: "demo:self", title: "This demo", start: at("08:00"), end: at("09:00") },
    { id: "evt-self", title: "This demo's meeting", start: at("08:00"), end: at("09:00") },
  ];
  assert.deepEqual(
    overlappingItems({ start: at("08:00"), end: at("09:00") }, items, new Set(["demo:self", "evt-self"])),
    [],
  );
});

test("item length: stored end, else its duration, else 60 minutes", () => {
  assert.equal(itemEnd(at("08:00"), at("08:30")), at("08:30"));
  assert.equal(itemEnd(at("08:00"), Number.NaN, 45), at("08:45"));
  assert.equal(itemEnd(at("08:00"), at("07:00"), null), at("09:00"));
  assert.equal(itemEnd(at("08:00")), at("09:00"));
});
