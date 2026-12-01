import assert from "node:assert/strict";
import test from "node:test";
import {
  contactKeepsLink,
  orderContactBulkUpdates,
  parseContactBulkUpdate,
  type NormalizedContactBulkUpdate,
} from "../convex/contactBulkUpdate.lib.ts";

test("only allowlisted contact fields and valid values are accepted", () => {
  assert.deepEqual(parseContactBulkUpdate("organization", ""), { ok: true, field: "organization", value: null });
  assert.deepEqual(parseContactBulkUpdate("organization", " org1 "), { ok: true, field: "organization", value: "org1" });
  // Contact roles and account links were removed with the Accounts table.
  assert.equal(parseContactBulkUpdate("role", "Shared stakeholder").ok, false);
  assert.equal(parseContactBulkUpdate("account", "abc").ok, false);
  assert.equal(parseContactBulkUpdate("owner", " ").ok, false);
  assert.equal(parseContactBulkUpdate("email", "x@y.z").ok, false);
});

test("department is free text up to 100 characters and empty clears it", () => {
  assert.deepEqual(parseContactBulkUpdate("department", "  Senior   Phase "), { ok: true, field: "department", value: "Senior Phase" });
  assert.deepEqual(parseContactBulkUpdate("department", " "), { ok: true, field: "department", value: "" });
  assert.equal(parseContactBulkUpdate("department", "x".repeat(101)).ok, false);
});

test("decision metadata uses the canonical option lists and empty clears", () => {
  assert.deepEqual(parseContactBulkUpdate("decisionRole", "final decision maker"), {
    ok: true,
    field: "decisionRole",
    value: "Final decision maker",
  });
  assert.equal(parseContactBulkUpdate("decisionRole", "CEO").ok, false);
  assert.deepEqual(parseContactBulkUpdate("influenceLevel", "Critical"), { ok: true, field: "influenceLevel", value: "Critical" });
  assert.equal(parseContactBulkUpdate("influenceLevel", "Huge").ok, false);
  assert.deepEqual(parseContactBulkUpdate("relationshipStrength", "warm"), { ok: true, field: "relationshipStrength", value: "Warm" });
  assert.deepEqual(parseContactBulkUpdate("preferredCommunicationMethod", "WhatsApp"), {
    ok: true,
    field: "preferredCommunicationMethod",
    value: "WhatsApp",
  });
  assert.equal(parseContactBulkUpdate("preferredCommunicationMethod", "Fax").ok, false);
  for (const field of ["decisionRole", "influenceLevel", "relationshipStrength", "preferredCommunicationMethod"]) {
    assert.deepEqual(parseContactBulkUpdate(field, ""), { ok: true, field, value: "" });
  }
});

test("contacts must keep an organization link", () => {
  assert.equal(contactKeepsLink({ organizationId: "s" }), true);
  assert.equal(contactKeepsLink({ organizationId: null }), false);
  assert.equal(contactKeepsLink({}), false);
});

test("link removals are applied after the other updates", () => {
  const updates: NormalizedContactBulkUpdate[] = [
    { field: "organization", value: null },
    { field: "department", value: "Finance" },
    { field: "owner", value: "user1" },
  ];
  assert.deepEqual(
    orderContactBulkUpdates(updates).map((update) => update.field),
    ["department", "owner", "organization"],
  );
});
