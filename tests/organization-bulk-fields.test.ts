import assert from "node:assert/strict";
import test from "node:test";
import {
  isOrganizationBulkUpdateField,
  normalizeOrganizationBulkUpdate,
  ORGANIZATION_BULK_UPDATE_FIELDS,
} from "../convex/organizationBulkUpdate.lib.ts";
import { combineBulkOutcomes, BulkOutcomes, uniqueBulkFieldUpdates } from "../convex/bulkUpdate.lib.ts";

const options = {
  statuses: ["Prospect", "Engaged", "Active customer", "At risk", "Lost"],
  types: ["Private company", "Public company", "Sole proprietor", "Partnership", "Non-profit", "Government", "Other"],
};

test("only the allowlisted organization fields can be bulk updated", () => {
  assert.deepEqual([...ORGANIZATION_BULK_UPDATE_FIELDS], ["owner", "status", "region", "type", "city", "nextFollowUpAt"]);
  assert.equal(isOrganizationBulkUpdateField("owner"), true);
  assert.equal(isOrganizationBulkUpdateField("nextFollowUpAt"), true);
  assert.equal(isOrganizationBulkUpdateField("name"), false);
  assert.equal(normalizeOrganizationBulkUpdate("name", "X", options).ok, false);
});

test("statuses canonicalize, regions trim, and empty required values are rejected", () => {
  assert.deepEqual(normalizeOrganizationBulkUpdate("status", " active CUSTOMER ", options), {
    ok: true,
    field: "status",
    value: "Active customer",
  });
  assert.equal(normalizeOrganizationBulkUpdate("status", "Closed", options).ok, false);
  assert.deepEqual(normalizeOrganizationBulkUpdate("region", "  Gauteng   North ", options), {
    ok: true,
    field: "region",
    value: "Gauteng North",
  });
  assert.equal(normalizeOrganizationBulkUpdate("region", "x".repeat(101), options).ok, false);
  assert.equal(normalizeOrganizationBulkUpdate("region", " ", options).ok, false);
  assert.equal(normalizeOrganizationBulkUpdate("owner", "   ", options).ok, false);
});

test("type is a required canonical organization type", () => {
  assert.deepEqual(normalizeOrganizationBulkUpdate("type", "non-PROFIT", options), { ok: true, field: "type", value: "Non-profit" });
  assert.equal(normalizeOrganizationBulkUpdate("type", "University", options).ok, false);
  assert.equal(normalizeOrganizationBulkUpdate("type", "", options).ok, false);
});

test("city and next follow-up date accept empty to clear", () => {
  assert.equal(isOrganizationBulkUpdateField("terms"), false);
  assert.deepEqual(normalizeOrganizationBulkUpdate("city", "  Cape   Town ", options), { ok: true, field: "city", value: "Cape Town" });
  assert.deepEqual(normalizeOrganizationBulkUpdate("city", " ", options), { ok: true, field: "city", value: "" });
  assert.equal(normalizeOrganizationBulkUpdate("city", "x".repeat(101), options).ok, false);
  assert.deepEqual(normalizeOrganizationBulkUpdate("nextFollowUpAt", "2026-11-03", options), {
    ok: true,
    field: "nextFollowUpAt",
    value: "2026-11-03",
  });
  assert.deepEqual(normalizeOrganizationBulkUpdate("nextFollowUpAt", "", options), { ok: true, field: "nextFollowUpAt", value: "" });
  assert.equal(normalizeOrganizationBulkUpdate("nextFollowUpAt", "2026-02-30", options).ok, false);
  assert.equal(normalizeOrganizationBulkUpdate("nextFollowUpAt", "03/11/2026", options).ok, false);
});

test("several organization fields combine into one outcome per organization", () => {
  assert.equal(uniqueBulkFieldUpdates([{ field: "city", value: "A" }, { field: "city", value: "B" }]).error !== null, true);
  const status = new BulkOutcomes();
  status.mark("s1", "unchanged");
  status.mark("s2", "skipped");
  const city = new BulkOutcomes();
  city.mark("s1", "changed");
  city.mark("s2", "skipped");
  assert.deepEqual(combineBulkOutcomes(["s1", "s2"], [status, city]), { changed: 1, unchanged: 0, skipped: 1 });
});
