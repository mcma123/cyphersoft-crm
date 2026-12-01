import assert from "node:assert/strict";
import test from "node:test";
import { productInterestFromText } from "../convex/leadProductInterest.lib.ts";

test("lead-form descriptions name the product", () => {
  assert.equal(
    productInterestFromText(
      "Meta lead form · SYS · Cubroid Coding Blocks · Leads · submitted 05 Nov 2026, 07:25\nAd: SYS · Cubroid · AI Coding · Image 1\nWhich age group are you looking to support?: Primary organization",
    ),
    "Cubroid Coding Blocks",
  );
  assert.equal(
    productInterestFromText("Google Ads lead form · SYS - Cubroid Coding Blocks - Search · submitted 02 Nov 2026, 11:47"),
    "Cubroid Coding Blocks",
  );
  assert.equal(
    productInterestFromText(
      "Meta lead form · SYS · Customised Organization Apps · November 2026 · submitted 05 Nov 2026, 07:32\nAd: SYS | Customised Organization Apps | Lead Form\nWhat would you like your organization's app to help with?: Parent communication and engagement",
    ),
    "Customised Organization App",
  );
});

test("app-form answers and other product mentions are recognised", () => {
  assert.equal(productInterestFromText("Events and organization calendars, Parent communication and engagement"), "Customised Organization App");
  assert.equal(productInterestFromText("Forms and permission slips, Fee Management and Payments"), "Customised Organization App");
  assert.equal(productInterestFromText("Tracking teachers' CPTD points"), "Customised Organization App");
  assert.equal(productInterestFromText("Enquired with Dave about Robotics tables"), "Coding & Robotics");
  assert.equal(productInterestFromText("mTiny purchase over decades"), "Coding & Robotics");
  assert.equal(productInterestFromText("Coding Club grade 8 & 9 learners"), "Coding & Robotics");
});

test("no product named stays blank; the tag is a fallback", () => {
  assert.equal(
    productInterestFromText("State primary, Pretoria Gauteng · Mike | From SYS Leads 23 Oct 2026 sheet (Mike tab, #8). Fees: R5,000 – R15,000."),
    "",
  );
  assert.equal(productInterestFromText("", ""), "");
  assert.equal(productInterestFromText(undefined, "Cubroid"), "Cubroid Coding Blocks");
  assert.equal(productInterestFromText("", "Organization Apps"), "Customised Organization App");
  assert.equal(productInterestFromText("", "Coding & Robotics"), "Coding & Robotics");
  assert.equal(productInterestFromText("", "Campaign"), "");
  // The description wins over the tag.
  assert.equal(productInterestFromText("Cubroid Coding Blocks", "Organization Apps"), "Cubroid Coding Blocks");
});

import {
  leadHasProductInterest,
  leadProductInterests,
  normalizeProductInterests,
} from "../convex/leadProductInterest.lib.ts";
import { matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";

test("a lead's products: the list, else the legacy single value", () => {
  assert.deepEqual(leadProductInterests({}), []);
  assert.deepEqual(leadProductInterests({ productInterested: " Coding & Robotics " }), ["Coding & Robotics"]);
  assert.deepEqual(
    leadProductInterests({ productInterested: "Coding & Robotics", productsInterested: ["AI Camera", "ai  camera", "Customised App"] }),
    ["AI Camera", "Customised App"],
  );
  assert.deepEqual(leadProductInterests({ productInterested: "Coding & Robotics", productsInterested: [] }), ["Coding & Robotics"]);
});

test("manual product lists take the listed spelling and reject unlisted names", () => {
  const options = ["Cubroid Coding Blocks", "Customised Organization App", "AI Camera"];
  assert.deepEqual(normalizeProductInterests(["ai camera", "cubroid  coding blocks", "AI Camera"], options), {
    ok: true,
    value: ["AI Camera", "Cubroid Coding Blocks"],
  });
  assert.equal(normalizeProductInterests(["Customised App"], options).ok, false);
  // A product the lead already had stays valid even when it is no longer listed.
  assert.deepEqual(normalizeProductInterests(["Old Product"], options, ["Old Product"]), { ok: true, value: ["Old Product"] });
  assert.deepEqual(normalizeProductInterests(["", "  "], options), { ok: true, value: [] });
});

test("Product Interested filters match any of the lead's products", () => {
  const lead = { productInterested: "Cubroid Coding Blocks", productsInterested: ["Cubroid Coding Blocks", "Customised App"] };
  assert.equal(leadHasProductInterest(lead, "customised app"), true);
  assert.equal(leadHasProductInterest(lead, "AI Camera"), false);
  const filter = (value: string) => ({ column: "productInterested", value });
  assert.equal(matchesLeadExactFilter(lead, filter("Customised App")), true);
  assert.equal(matchesLeadExactFilter(lead, filter("cubroid coding blocks")), true);
  assert.equal(matchesLeadExactFilter(lead, filter("AI Camera")), false);
  // Legacy leads with only the single value still match.
  assert.equal(matchesLeadExactFilter({ productInterested: "Coding & Robotics" }, filter("Coding & Robotics")), true);
});
