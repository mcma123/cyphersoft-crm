import assert from "node:assert/strict";
import test from "node:test";
import { contactCountAfterCall } from "../convex/leadActivity.lib.ts";
import { hasLeadContactEvidence } from "../convex/leadOpportunityRules.lib.ts";

test("the first call sets the first contact date and counts one contact", () => {
  const next = contactCountAfterCall({ numberOfTimesContacted: 0, firstContactDate: "" }, 1, "2026-11-02");
  assert.deepEqual(next, { numberOfTimesContacted: 1, firstContactDate: "2026-11-02" });
  assert.equal(hasLeadContactEvidence(next), true);
});

test("later calls add up without moving the first contact date", () => {
  assert.deepEqual(contactCountAfterCall({ numberOfTimesContacted: 3, firstContactDate: "2026-10-01" }, 1, "2026-11-02"), {
    numberOfTimesContacted: 4,
    firstContactDate: "2026-10-01",
  });
});

test("a legacy lead without a count starts from zero", () => {
  assert.deepEqual(contactCountAfterCall({}, 2, "2026-11-02"), {
    numberOfTimesContacted: 2,
    firstContactDate: "2026-11-02",
  });
});
