import assert from "node:assert/strict";
import test from "node:test";
import {
  leadHasProductInterest,
  leadProductInterests,
  normalizeProductInterests,
  productInterestFromText,
} from "../convex/leadProductInterest.lib.ts";
import { matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";

const options = ["Payroll Suite", "Payroll Suite Pro", "Cloud Backup", "Onboarding Workshop"];

test("lead-form descriptions name a configured product", () => {
  assert.equal(
    productInterestFromText(
      "Meta lead form · Acme · Cloud Backup · Leads · submitted 05 Nov 2026, 07:25\nAd: Cloud backup for SMEs",
      "",
      options,
    ),
    "Cloud Backup",
  );
  assert.equal(
    productInterestFromText("Google Ads lead form · Acme - onboarding  WORKSHOP - Search", null, options),
    "Onboarding Workshop",
  );
});

test("the longest matching product name wins", () => {
  assert.equal(productInterestFromText("Asked for a Payroll Suite Pro quote", "", options), "Payroll Suite Pro");
  assert.equal(productInterestFromText("Asked about the payroll suite", "", options), "Payroll Suite");
});

test("the description is read before the tag, and nothing matches without options", () => {
  assert.equal(productInterestFromText("Cloud Backup please", "Payroll Suite", options), "Cloud Backup");
  assert.equal(productInterestFromText(undefined, "Payroll Suite", options), "Payroll Suite");
  assert.equal(productInterestFromText("", "Campaign", options), "");
  assert.equal(productInterestFromText("", "", options), "");
  assert.equal(productInterestFromText("Cloud Backup", "", []), "");
});

test("a lead's products: the list, else the legacy single value", () => {
  assert.deepEqual(leadProductInterests({}), []);
  assert.deepEqual(leadProductInterests({ productInterested: " Cloud Backup " }), ["Cloud Backup"]);
  assert.deepEqual(
    leadProductInterests({ productInterested: "Cloud Backup", productsInterested: ["Payroll Suite", "payroll  suite", "Support Plan"] }),
    ["Payroll Suite", "Support Plan"],
  );
  assert.deepEqual(leadProductInterests({ productInterested: "Cloud Backup", productsInterested: [] }), ["Cloud Backup"]);
});

test("manual product lists take the listed spelling and reject unlisted names", () => {
  assert.deepEqual(normalizeProductInterests(["cloud backup", "payroll  suite", "Cloud Backup"], options), {
    ok: true,
    value: ["Cloud Backup", "Payroll Suite"],
  });
  assert.equal(normalizeProductInterests(["Support Plan"], options).ok, false);
  // A product the lead already had stays valid even when it is no longer listed.
  assert.deepEqual(normalizeProductInterests(["Old Product"], options, ["Old Product"]), { ok: true, value: ["Old Product"] });
  assert.deepEqual(normalizeProductInterests(["", "  "], options), { ok: true, value: [] });
});

test("Product Interested filters match any of the lead's products", () => {
  const lead = { productInterested: "Payroll Suite", productsInterested: ["Payroll Suite", "Support Plan"] };
  assert.equal(leadHasProductInterest(lead, "support plan"), true);
  assert.equal(leadHasProductInterest(lead, "Cloud Backup"), false);
  const filter = (value: string) => ({ column: "productInterested", value });
  assert.equal(matchesLeadExactFilter(lead, filter("Support Plan")), true);
  assert.equal(matchesLeadExactFilter(lead, filter("payroll suite")), true);
  assert.equal(matchesLeadExactFilter(lead, filter("Cloud Backup")), false);
  // Legacy leads with only the single value still match.
  assert.equal(matchesLeadExactFilter({ productInterested: "Cloud Backup" }, filter("Cloud Backup")), true);
});
