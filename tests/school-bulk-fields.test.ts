import assert from "node:assert/strict";
import test from "node:test";
import {
  isSchoolBulkUpdateField,
  normalizeSchoolBulkUpdate,
  SCHOOL_BULK_UPDATE_FIELDS,
} from "../convex/schoolBulkUpdate.lib.ts";
import { combineBulkOutcomes, BulkOutcomes, uniqueBulkFieldUpdates } from "../convex/bulkUpdate.lib.ts";

const options = {
  statuses: ["Prospect", "Engaged", "Active customer", "At risk", "Lost"],
  types: ["Primary", "High School", "Combined", "Private", "Public", "International"],
  terms: ["Third term", "Fourth term"],
};

test("only the allowlisted school fields can be bulk updated", () => {
  assert.deepEqual([...SCHOOL_BULK_UPDATE_FIELDS], ["owner", "status", "region", "type", "terms", "city", "nextFollowUpAt"]);
  assert.equal(isSchoolBulkUpdateField("owner"), true);
  assert.equal(isSchoolBulkUpdateField("nextFollowUpAt"), true);
  assert.equal(isSchoolBulkUpdateField("name"), false);
  assert.equal(normalizeSchoolBulkUpdate("name", "X", options).ok, false);
});

test("statuses canonicalize, regions trim, and empty required values are rejected", () => {
  assert.deepEqual(normalizeSchoolBulkUpdate("status", " active CUSTOMER ", options), {
    ok: true,
    field: "status",
    value: "Active customer",
  });
  assert.equal(normalizeSchoolBulkUpdate("status", "Closed", options).ok, false);
  assert.deepEqual(normalizeSchoolBulkUpdate("region", "  Gauteng   North ", options), {
    ok: true,
    field: "region",
    value: "Gauteng North",
  });
  assert.equal(normalizeSchoolBulkUpdate("region", "x".repeat(101), options).ok, false);
  assert.equal(normalizeSchoolBulkUpdate("region", " ", options).ok, false);
  assert.equal(normalizeSchoolBulkUpdate("owner", "   ", options).ok, false);
});

test("type is a required canonical school type", () => {
  assert.deepEqual(normalizeSchoolBulkUpdate("type", "high school", options), { ok: true, field: "type", value: "High School" });
  assert.equal(normalizeSchoolBulkUpdate("type", "University", options).ok, false);
  assert.equal(normalizeSchoolBulkUpdate("type", "", options).ok, false);
});

test("terms, city, and next follow-up date accept empty to clear", () => {
  assert.deepEqual(normalizeSchoolBulkUpdate("terms", "fourth TERM", options), { ok: true, field: "terms", value: "Fourth term" });
  assert.deepEqual(normalizeSchoolBulkUpdate("terms", "", options), { ok: true, field: "terms", value: "" });
  assert.equal(normalizeSchoolBulkUpdate("terms", "First term", options).ok, false);
  assert.deepEqual(normalizeSchoolBulkUpdate("city", "  Cape   Town ", options), { ok: true, field: "city", value: "Cape Town" });
  assert.deepEqual(normalizeSchoolBulkUpdate("city", " ", options), { ok: true, field: "city", value: "" });
  assert.equal(normalizeSchoolBulkUpdate("city", "x".repeat(101), options).ok, false);
  assert.deepEqual(normalizeSchoolBulkUpdate("nextFollowUpAt", "2026-11-03", options), {
    ok: true,
    field: "nextFollowUpAt",
    value: "2026-11-03",
  });
  assert.deepEqual(normalizeSchoolBulkUpdate("nextFollowUpAt", "", options), { ok: true, field: "nextFollowUpAt", value: "" });
  assert.equal(normalizeSchoolBulkUpdate("nextFollowUpAt", "2026-02-30", options).ok, false);
  assert.equal(normalizeSchoolBulkUpdate("nextFollowUpAt", "03/11/2026", options).ok, false);
});

test("several school fields combine into one outcome per school", () => {
  assert.equal(uniqueBulkFieldUpdates([{ field: "city", value: "A" }, { field: "city", value: "B" }]).error !== null, true);
  const status = new BulkOutcomes();
  status.mark("s1", "unchanged");
  status.mark("s2", "skipped");
  const city = new BulkOutcomes();
  city.mark("s1", "changed");
  city.mark("s2", "skipped");
  assert.deepEqual(combineBulkOutcomes(["s1", "s2"], [status, city]), { changed: 1, unchanged: 0, skipped: 1 });
});
