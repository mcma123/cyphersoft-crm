import assert from "node:assert/strict";
import test from "node:test";
import {
  LEAD_BULK_PROBABILITIES,
  LEAD_BULK_ORGANIZATION_TYPES,
  LEAD_BULK_UPDATE_FIELDS,
  LEAD_BULK_UPDATE_LABELS,
  MAX_LEAD_BULK_NOTE_LENGTH,
  isValidLeadContactEmail,
  normalizeLeadBulkUpdate,
} from "../convex/leadBulkUpdate.lib.ts";
import { LOSS_REASONS, normalizeLossReason } from "../convex/lossReasons.lib.ts";
import { organizationTypes } from "../convex/organizationManagementValidators.ts";
import { uniqueBulkFieldUpdates } from "../convex/bulkUpdate.lib.ts";

test("only allowlisted lead fields can be bulk updated", () => {
  assert.equal(normalizeLeadBulkUpdate("email", "x@y.z").ok, false);
  assert.equal(normalizeLeadBulkUpdate("company", "A").ok, false);
  assert.deepEqual(normalizeLeadBulkUpdate("status", "Qualified"), { ok: true, field: "status", value: "Qualified" });
  assert.equal(normalizeLeadBulkUpdate("status", "Hot").ok, false);
  assert.equal(normalizeLeadBulkUpdate("owner", " ").ok, false);
  assert.deepEqual(normalizeLeadBulkUpdate("source", " Referral "), { ok: true, field: "source", value: "Referral" });
});

test("clearable fields accept empty values and validate the rest", () => {
  // Next actions are Tasks now, so their fields are no longer bulk-updatable.
  assert.equal(normalizeLeadBulkUpdate("nextAction", "Call").ok, false);
  assert.equal(normalizeLeadBulkUpdate("nextActionDate", "2026-10-20").ok, false);
  assert.deepEqual(normalizeLeadBulkUpdate("organization", ""), { ok: true, field: "organization", value: null });
  assert.deepEqual(normalizeLeadBulkUpdate("terms", "Fourth term"), { ok: true, field: "terms", value: "Fourth term" });
  assert.equal(normalizeLeadBulkUpdate("terms", "Four Term").ok, false);
});

test("new descriptive fields: loss reason, rating, industry, organization type, state", () => {
  // Loss reason text is trimmed/bounded here; list membership is enforced by the mutation.
  assert.deepEqual(normalizeLeadBulkUpdate("lossReason", ` ${LOSS_REASONS[1]} `), {
    ok: true,
    field: "lossReason",
    value: LOSS_REASONS[1],
  });
  assert.deepEqual(normalizeLeadBulkUpdate("lossReason", ""), { ok: true, field: "lossReason", value: null });
  assert.equal(normalizeLeadBulkUpdate("lossReason", "x".repeat(201)).ok, false);
  assert.equal(normalizeLossReason("Too expensive").ok, false);
  assert.equal(normalizeLossReason("").ok, true);

  for (const field of ["rating", "industry", "state"]) {
    assert.deepEqual(normalizeLeadBulkUpdate(field, "  "), { ok: true, field, value: null });
    assert.deepEqual(normalizeLeadBulkUpdate(field, " Gauteng "), { ok: true, field, value: "Gauteng" });
    assert.equal(normalizeLeadBulkUpdate(field, "x".repeat(101)).ok, false);
  }

  assert.deepEqual(normalizeLeadBulkUpdate("organizationType", "High Organization"), { ok: true, field: "organizationType", value: "High Organization" });
  assert.deepEqual(normalizeLeadBulkUpdate("organizationType", ""), { ok: true, field: "organizationType", value: null });
  assert.equal(normalizeLeadBulkUpdate("organizationType", "University").ok, false);
});

test("lead organization types mirror the organization management list and every field has a label", () => {
  assert.deepEqual([...LEAD_BULK_ORGANIZATION_TYPES], [...organizationTypes]);
  for (const field of LEAD_BULK_UPDATE_FIELDS) assert.ok(LEAD_BULK_UPDATE_LABELS[field]);
});

test("multi-field lead updates must name each field once", () => {
  assert.equal(
    uniqueBulkFieldUpdates([
      { field: "rating", value: "Hot" },
      { field: "state", value: "Gauteng" },
    ]).error,
    null,
  );
  assert.ok(
    uniqueBulkFieldUpdates([
      { field: "rating", value: "Hot" },
      { field: "rating", value: "Cold" },
    ]).error,
  );
});

test("replacement contact emails are optional but must be valid", () => {
  assert.equal(isValidLeadContactEmail(""), true);
  assert.equal(isValidLeadContactEmail("new.head@organization.co.za"), true);
  assert.equal(isValidLeadContactEmail("not-an-email"), false);
});

test("lead tags are free text, trimmed, clearable, and capped", () => {
  assert.ok((LEAD_BULK_UPDATE_FIELDS as readonly string[]).includes("tag"));
  assert.deepEqual(normalizeLeadBulkUpdate("tag", "  Campaign   A "), { ok: true, field: "tag", value: "Campaign A" });
  assert.deepEqual(normalizeLeadBulkUpdate("tag", "  "), { ok: true, field: "tag", value: null });
  assert.equal(normalizeLeadBulkUpdate("tag", "x".repeat(81)).ok, false);
});

test("probability takes only the Forecast ladder steps, including 0% to undo contact", () => {
  // Same steps as forecastProbabilities in convex/forecastShared.ts.
  assert.deepEqual([...LEAD_BULK_PROBABILITIES], ["0", "10", "20", "40", "50"]);
  for (const value of LEAD_BULK_PROBABILITIES) {
    assert.deepEqual(normalizeLeadBulkUpdate("probability", value), { ok: true, field: "probability", value });
  }
  assert.deepEqual(normalizeLeadBulkUpdate("probability", " 50 "), { ok: true, field: "probability", value: "50" });
  for (const value of ["30", "abc", "", "-10", "110"]) {
    assert.equal(normalizeLeadBulkUpdate("probability", value).ok, false, value);
  }
  assert.equal(LEAD_BULK_UPDATE_LABELS.probability, "Probability");
});

test("note is a bulk field that keeps line breaks and needs text", () => {
  assert.ok((LEAD_BULK_UPDATE_FIELDS as readonly string[]).includes("note"));
  assert.equal(LEAD_BULK_UPDATE_LABELS.note, "Note");
  assert.deepEqual(normalizeLeadBulkUpdate("note", "  District meeting\nSame product  "), {
    ok: true,
    field: "note",
    value: "District meeting\nSame product",
  });
  assert.equal(normalizeLeadBulkUpdate("note", "   ").ok, false);
  assert.equal(normalizeLeadBulkUpdate("note", "x".repeat(MAX_LEAD_BULK_NOTE_LENGTH)).ok, true);
  assert.equal(normalizeLeadBulkUpdate("note", "x".repeat(MAX_LEAD_BULK_NOTE_LENGTH + 1)).ok, false);
});
