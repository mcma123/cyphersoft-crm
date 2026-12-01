import assert from "node:assert/strict";
import test from "node:test";
import {
  LEAD_SOURCES,
  canonicalLeadSource,
  isLeadSource,
  leadSourceOptions,
  normalizeLeadSource,
} from "../convex/leadSources.lib.ts";

test("lead sources are the fixed business list", () => {
  assert.deepEqual([...LEAD_SOURCES], [
    "Meta",
    "Google ads",
    "Website Lead",
    "Cold call",
    "Email outreach",
    "Expo/Event",
    "Internal Referral",
    "External Referral",
    "Drop-off",
    "Existing Contact",
  ]);
  assert.equal(isLeadSource("Website"), false);
});

test("manual saves accept a listed source, empty, or the unchanged legacy value", () => {
  assert.deepEqual(normalizeLeadSource(" Cold call "), { ok: true, value: "Cold call" });
  assert.deepEqual(normalizeLeadSource(""), { ok: true, value: "" });
  assert.deepEqual(normalizeLeadSource("Website", "Website"), { ok: true, value: "Website" });
  assert.equal(normalizeLeadSource("Website", "Meta").ok, false);
  assert.equal(normalizeLeadSource("Billboard").ok, false);
});

test("dropdown keeps a record's legacy source visible", () => {
  assert.deepEqual(leadSourceOptions("Meta"), [...LEAD_SOURCES]);
  assert.deepEqual(leadSourceOptions("Existing organization"), ["Existing organization", ...LEAD_SOURCES]);
  assert.deepEqual(leadSourceOptions(undefined), [...LEAD_SOURCES]);
});

test("spelling variants collapse to the one listed source", () => {
  for (const variant of ["Drop off", "Drop-Off", "drop-off", " DROP OFF ", "Dropoff"]) {
    assert.equal(canonicalLeadSource(variant), "Drop-off");
  }
  assert.equal(canonicalLeadSource("cold Call"), "Cold call");
  assert.equal(canonicalLeadSource("Website"), "Website");
  assert.equal(canonicalLeadSource(" Existing organization "), "Existing organization");
  assert.deepEqual(normalizeLeadSource("Drop off"), { ok: true, value: "Drop-off" });
});

test("retired Facebook and Instagram sources resolve to Meta", () => {
  for (const variant of ["Facebook", "facebook", "Instagram", " instagram ", "Facebook Ads", "Meta ads"]) {
    assert.equal(canonicalLeadSource(variant), "Meta");
  }
  assert.deepEqual(normalizeLeadSource("Facebook"), { ok: true, value: "Meta" });
  assert.deepEqual(normalizeLeadSource("Instagram", "Instagram"), { ok: true, value: "Meta" });
  assert.equal(isLeadSource("Facebook"), false);
  assert.equal(isLeadSource("Instagram"), false);
});
