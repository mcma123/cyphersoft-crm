import assert from "node:assert/strict";
import test from "node:test";
import {
  formatProbability,
  hasProbabilityFilter,
  leadProbabilityMap,
  PROBABILITY_FILTER_VALUES,
} from "../convex/leadProbability.lib.ts";
import { choosePrimaryLeadOpportunity } from "../convex/leadOpportunityRules.lib.ts";
import { countLeadsForView, matchesLeadExactFilter } from "../convex/leadViewCounts.lib.ts";

function deal(id: string, sourceLeadId: string | null, probability: number, updatedAt = "2026-10-01T00:00:00.000Z") {
  return { _id: id, sourceLeadId, probability, updatedAt, createdAt: "2026-09-01T00:00:00.000Z" };
}

test("probability filter values follow the ladder and read as stages", () => {
  assert.deepEqual(PROBABILITY_FILTER_VALUES, ["0", "10", "20", "40", "50", "80", "100"]);
  assert.equal(formatProbability("10"), "10% · Contacted");
  assert.equal(formatProbability(20), "20% · Demo given");
  assert.equal(formatProbability(40), "40% · Quote created");
  assert.equal(formatProbability(35), "35%");
  assert.equal(formatProbability(null), "—");
  assert.equal(hasProbabilityFilter([{ column: "tag" }, { column: "probability" }]), true);
  assert.equal(hasProbabilityFilter([{ column: "tag" }]), false);
});

test("a lead's probability is its primary opportunity's", () => {
  const leads = [
    { _id: "lead-primary", primaryOpportunityId: "deal-a" },
    { _id: "lead-stale", primaryOpportunityId: "deal-other-lead" },
    { _id: "lead-unlinked" },
    { _id: "lead-none" },
  ];
  const deals = [
    // The explicit primary wins even over a higher secondary deal.
    deal("deal-a", "lead-primary", 10),
    deal("deal-b", "lead-primary", 40),
    // A primary link that points at another lead's deal is ignored.
    deal("deal-other-lead", "someone-else", 50),
    deal("deal-c", "lead-stale", 20),
    // Without a primary link the best linked deal is used.
    deal("deal-d", "lead-unlinked", 10),
    deal("deal-e", "lead-unlinked", 40),
    deal("deal-standalone", null, 80),
  ];
  const map = leadProbabilityMap(leads, deals);
  assert.equal(map.get("lead-primary"), 10);
  assert.equal(map.get("lead-stale"), 20);
  assert.equal(map.get("lead-unlinked"), 40);
  assert.equal(map.has("lead-none"), false);
});

test("the fallback choice matches choosePrimaryLeadOpportunity", () => {
  const linked = [
    deal("older", "lead", 20, "2026-10-01T00:00:00.000Z"),
    deal("newer", "lead", 20, "2026-10-05T00:00:00.000Z"),
    deal("lower", "lead", 10, "2026-10-09T00:00:00.000Z"),
  ];
  const expected = choosePrimaryLeadOpportunity(linked);
  assert.equal(expected?._id, "newer");
  assert.equal(leadProbabilityMap([{ _id: "lead" }], linked).get("lead"), expected?.probability);
});

test("probability filters match leads with that opportunity probability only", () => {
  assert.equal(matchesLeadExactFilter({ probability: 10 }, { column: "probability", value: "10" }), true);
  assert.equal(matchesLeadExactFilter({ probability: 20 }, { column: "probability", value: "10" }), false);
  // No opportunity: never matches, not even 0%.
  assert.equal(matchesLeadExactFilter({}, { column: "probability", value: "0" }), false);
  const leads = [
    { _id: "a", probability: 10, tag: "Campaign" },
    { _id: "b", probability: 10, tag: "Other" },
    { _id: "c", probability: 20, tag: "Campaign" },
  ];
  assert.equal(countLeadsForView(leads, [{ column: "probability", value: "10" }], ""), 2);
  assert.equal(
    countLeadsForView(
      leads,
      [
        { column: "probability", value: "10" },
        { column: "tag", value: "Campaign" },
      ],
      "",
    ),
    1,
  );
});
