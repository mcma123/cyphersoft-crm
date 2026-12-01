import assert from "node:assert/strict";
import test from "node:test";
import {
  DROPDOWN_FIELDS,
  DROPDOWN_FIELD_DEFS,
  canonicalOption,
  isLockedOption,
  normalizeListedOption,
  normalizeOptionName,
  optionKey,
  optionsWithLegacy,
} from "../convex/dropdownOptions.lib.ts";
import { LEAD_SOURCES, canonicalLeadSource, normalizeLeadSource } from "../convex/leadSources.lib.ts";
import { LOSS_REASONS, normalizeLossReason } from "../convex/lossReasons.lib.ts";

const OPTIONS = ["Campaign", "Expo 2026"];
const ERROR = "Choose a tag from the list.";

test("every managed field has a registry entry and the defaults match today's lists", () => {
  for (const field of DROPDOWN_FIELDS) assert.equal(DROPDOWN_FIELD_DEFS[field].key, field);
  assert.deepEqual([...DROPDOWN_FIELD_DEFS.leadSource.defaults], [...LEAD_SOURCES]);
  assert.deepEqual([...DROPDOWN_FIELD_DEFS.lossReason.defaults], [...LOSS_REASONS]);
});

test("option names and keys ignore case and spacing", () => {
  assert.equal(normalizeOptionName("  Campaign   A "), "Campaign A");
  assert.equal(normalizeOptionName("   "), undefined);
  assert.equal(optionKey("  Campaign   A "), "campaign a");
  assert.equal(canonicalOption(" campaign ", OPTIONS), "Campaign");
  assert.equal(canonicalOption("Billboard", OPTIONS), "Billboard");
});

test("manual saves accept a listed option, blank, or the unchanged legacy value", () => {
  assert.deepEqual(normalizeListedOption("CAMPAIGN", OPTIONS, undefined, ERROR), { ok: true, value: "Campaign" });
  assert.deepEqual(normalizeListedOption("", OPTIONS, undefined, ERROR), { ok: true, value: undefined });
  assert.deepEqual(normalizeListedOption("campaign a", OPTIONS, "Campaign A", ERROR), { ok: true, value: "Campaign A" });
  assert.deepEqual(normalizeListedOption("Billboard", OPTIONS, undefined, ERROR), { ok: false, error: ERROR });
  assert.equal(normalizeListedOption("Billboard", OPTIONS, "Campaign A", ERROR).ok, false);
});

test("dropdowns keep a record's legacy value visible", () => {
  assert.deepEqual(optionsWithLegacy(OPTIONS, "campaign"), OPTIONS);
  assert.deepEqual(optionsWithLegacy(OPTIONS, "Old tag"), ["Old tag", ...OPTIONS]);
  assert.deepEqual(optionsWithLegacy(OPTIONS, undefined), OPTIONS);
});

test("system-written options are locked", () => {
  assert.equal(isLockedOption("leadSource", "google ADS"), true);
  assert.equal(isLockedOption("leadSource", "meta"), true);
  assert.equal(isLockedOption("leadSource", "Cold call"), false);
  assert.equal(isLockedOption("tag", "Campaign"), false);
});

test("lead source and loss reason rules follow the managed list", () => {
  const sources = ["Meta Ads", "Google ads", "Billboard"];
  assert.deepEqual(normalizeLeadSource("billboard", undefined, sources), { ok: true, value: "Billboard" });
  assert.equal(normalizeLeadSource("Cold call", undefined, sources).ok, false);
  // The Meta alias only applies while Meta is listed.
  assert.equal(canonicalLeadSource("Facebook", sources), "Facebook");
  assert.equal(canonicalLeadSource("Facebook", ["Meta"]), "Meta");
  assert.deepEqual(normalizeLossReason("Too expensive", undefined, ["Too expensive"]), { ok: true, value: "Too expensive" });
  assert.equal(normalizeLossReason("Budget constraints", undefined, ["Too expensive"]).ok, false);
});
