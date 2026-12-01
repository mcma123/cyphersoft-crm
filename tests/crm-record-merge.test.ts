import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMergePatch,
  mergeUniqueNotes,
  normalizeMergePhone,
  normalizeMergeWebsite,
  sharedMergeSignals,
} from "../convex/recordMerge.lib.ts";

test("merge preview recognizes normalized identity signals", () => {
  const records = [
    {
      id: "one",
      email: " Person@Example.com ",
      phone: "+27 82 555 0100",
      website: "https://www.example.com/path",
    },
    { id: "two", email: "person@example.com", phone: "0825550100", website: "example.com" },
  ];
  const signals = sharedMergeSignals(records, [
    { field: "email", label: "Email" },
    { field: "phone", label: "Phone", normalize: normalizeMergePhone },
    { field: "website", label: "Website", normalize: normalizeMergeWebsite },
  ]);
  assert.deepEqual(
    signals.map((signal) => signal.field),
    ["email", "website"],
  );
});

test("merge patch accepts only selected records and allowlisted fields", () => {
  const records = [
    { id: "one", name: "Master", email: "" },
    { id: "two", name: "Duplicate", email: "person@example.com" },
  ];
  assert.deepEqual(
    buildMergePatch(records, "one", [{ field: "email", sourceId: "two" }], ["name", "email"]),
    { name: "Master", email: "person@example.com" },
  );
  assert.throws(() => buildMergePatch(records, "missing", [], ["name"]), /master record/i);
  assert.throws(
    () => buildMergePatch(records, "one", [{ field: "createdAt", sourceId: "two" }], ["name"]),
    /invalid field/i,
  );
  assert.throws(
    () => buildMergePatch(records, "one", [{ field: "name", sourceId: "outside" }], ["name"]),
    /selected record/i,
  );
});

test("merge patch enforces the two-to-three record boundary", () => {
  assert.throws(() => buildMergePatch([{ id: "one" }], "one", [], []), /two or three/i);
  assert.throws(
    () =>
      buildMergePatch(
        [1, 2, 3, 4].map((id) => ({ id: String(id) })),
        "1",
        [],
        [],
      ),
    /two or three/i,
  );
});

test("lead notes are combined, deduplicated, and ordered", () => {
  const older = { date: "2026-01-01", text: "First" };
  const newer = { createdAt: "2026-02-01T10:00:00.000Z", date: "2026-02-01", text: "Second" };
  assert.deepEqual(mergeUniqueNotes([[newer, older], [older]]), [older, newer]);
});
