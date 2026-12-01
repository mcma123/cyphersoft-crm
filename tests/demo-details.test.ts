import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_DIRECT_STATUSES,
  DEMO_NOTES_MAX_LENGTH,
  normalizeDemoNotes,
  validateDemoDirectStatus,
} from "../convex/demoDetails.lib.ts";
import { DEMO_BULK_STATUSES } from "../convex/demoBulkUpdate.lib.ts";
import {
  DEMO_DIRECT_STATUSES as DOMAIN_DIRECT_STATUSES,
  DEMO_EDITABLE_STATUSES,
  canMoveDemoDirectly,
} from "../src/features/demos/domain/demo.ts";

test("demo notes are trimmed, may be cleared, and are length-limited", () => {
  assert.deepEqual(normalizeDemoNotes("  Asked about pricing  "), { ok: true, value: "Asked about pricing" });
  assert.deepEqual(normalizeDemoNotes("   "), { ok: true, value: "" });
  assert.equal(normalizeDemoNotes("x".repeat(DEMO_NOTES_MAX_LENGTH)).ok, true);
  assert.equal(normalizeDemoNotes("x".repeat(DEMO_NOTES_MAX_LENGTH + 1)).ok, false);
});

test("direct demo status changes allow only Cancelled and No-show", () => {
  for (const status of DEMO_DIRECT_STATUSES) assert.equal(validateDemoDirectStatus(status).ok, true, status);
  for (const status of ["Completed", "Scheduled", "Rescheduled", "Bogus", ""]) {
    assert.equal(validateDemoDirectStatus(status).ok, false, status);
  }
});

test("frontend and backend direct-status lists stay aligned", () => {
  assert.deepEqual([...DOMAIN_DIRECT_STATUSES], [...DEMO_DIRECT_STATUSES]);
  assert.deepEqual([...DEMO_DIRECT_STATUSES], [...DEMO_BULK_STATUSES]);
  assert.equal((DEMO_EDITABLE_STATUSES as readonly string[]).includes("Scheduled"), false);
});

test("board drag only moves demos to a different direct status", () => {
  assert.equal(canMoveDemoDirectly("Scheduled", "Cancelled"), true);
  assert.equal(canMoveDemoDirectly("Rescheduled", "No-show"), true);
  assert.equal(canMoveDemoDirectly("Cancelled", "Cancelled"), false);
  assert.equal(canMoveDemoDirectly("Scheduled", "Completed"), false);
  assert.equal(canMoveDemoDirectly("Cancelled", "Rescheduled"), false);
  assert.equal(canMoveDemoDirectly("Cancelled", "Scheduled"), false);
});

import { demoLeadContact } from "../convex/demoDetails.lib.ts";

test("a demo's lead details come from its lead (archived included), else its deal's contact", () => {
  const lead = {
    _id: "lead-1", firstName: "Thandi", lastName: "Mokoena", contactName: "", company: "Greenside Primary",
    title: "Principal", email: "thandi@greenside.example", phone: "011 555 0101", mobile: "082 123 4567",
    ownerName: "Seller", status: "Contacted", leadStatus: "Attempted to Contact", archivedAt: "2026-10-01T00:00:00.000Z",
  };
  const deal = { name: "Greenside deal", account: "Greenside Primary", contactName: "Sipho", contactEmail: "sipho@x.example", ownerName: "Seller" };
  assert.deepEqual(demoLeadContact(lead, deal), {
    leadId: "lead-1", name: "Thandi Mokoena", company: "Greenside Primary", title: "Principal",
    email: "thandi@greenside.example", phone: "011 555 0101", mobile: "082 123 4567", ownerName: "Seller",
    status: "Attempted to Contact", archived: true,
  });
  const fromDeal = demoLeadContact(null, deal);
  assert.equal(fromDeal?.leadId, null);
  assert.equal(fromDeal?.name, "Sipho");
  assert.equal(fromDeal?.email, "sipho@x.example");
  assert.equal(demoLeadContact(null, null), null);
});
