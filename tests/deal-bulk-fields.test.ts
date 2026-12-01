import assert from "node:assert/strict";
import test from "node:test";
import { DEAL_BULK_STATUSES, normalizeDealBulkUpdate } from "../convex/dealBulkUpdate.lib.ts";

test("only allowlisted deal fields can be bulk-updated", () => {
  for (const field of ["stage", "value", "account", "probability", ""]) {
    assert.equal(normalizeDealBulkUpdate(field, "x").ok, false, field);
  }
});

test("owner requires a user id and status must be canonical", () => {
  assert.equal(normalizeDealBulkUpdate("owner", "  ").ok, false);
  assert.deepEqual(normalizeDealBulkUpdate("owner", " user123 "), { ok: true, update: { field: "owner", value: "user123" } });
  for (const status of DEAL_BULK_STATUSES) assert.equal(normalizeDealBulkUpdate("status", status).ok, true, status);
  assert.equal(normalizeDealBulkUpdate("status", "Won").ok, false);
  assert.equal(normalizeDealBulkUpdate("status", "on track").ok, false);
});

test("dates must be valid ISO dates or empty", () => {
  for (const field of ["closeDate"]) {
    assert.deepEqual(normalizeDealBulkUpdate(field, "2026-11-30"), { ok: true, update: { field, value: "2026-11-30" } });
    assert.deepEqual(normalizeDealBulkUpdate(field, ""), { ok: true, update: { field, value: "" } });
    assert.equal(normalizeDealBulkUpdate(field, "2026-02-30").ok, false);
    assert.equal(normalizeDealBulkUpdate(field, "30/11/2026").ok, false);
  }
});

test("lead source is required and capped; loss reason passes through for server list checks", () => {
  assert.equal(normalizeDealBulkUpdate("leadSource", " ").ok, false);
  assert.equal(normalizeDealBulkUpdate("leadSource", "x".repeat(101)).ok, false);
  assert.deepEqual(normalizeDealBulkUpdate("leadSource", " Website "), { ok: true, update: { field: "leadSource", value: "Website" } });
  assert.deepEqual(normalizeDealBulkUpdate("lossReason", ""), { ok: true, update: { field: "lossReason", value: "" } });
  assert.deepEqual(normalizeDealBulkUpdate("lossReason", " Lost to competitor "), {
    ok: true,
    update: { field: "lossReason", value: "Lost to competitor" },
  });
});

test("retired next action fields can no longer be bulk-updated (next actions are Tasks)", () => {
  assert.equal(normalizeDealBulkUpdate("nextAction", "Send price list").ok, false);
  assert.equal(normalizeDealBulkUpdate("followUpDate", "2026-11-30").ok, false);
});

test("deal tags are deal-only free text that can be cleared", async () => {
  const { DEAL_LEAD_PROJECTED_FIELDS } = await import("../convex/dealBulkUpdate.lib.ts");
  assert.deepEqual(normalizeDealBulkUpdate("tag", " Campaign  A "), { ok: true, update: { field: "tag", value: "Campaign A" } });
  assert.deepEqual(normalizeDealBulkUpdate("tag", ""), { ok: true, update: { field: "tag", value: "" } });
  assert.equal(normalizeDealBulkUpdate("tag", "x".repeat(81)).ok, false);
  assert.equal((DEAL_LEAD_PROJECTED_FIELDS as readonly string[]).includes("tag"), false);
});
