import assert from "node:assert/strict";
import test from "node:test";
import {
  automaticProbability,
  contactProbability,
  evidenceProbability,
  reclassifiedProbability,
  type DealEvidence,
} from "../convex/forecastRules.lib.ts";

const none: DealEvidence = {
  contacted: false,
  demoCompleted: false,
  hasPendingQuote: false,
  hasApprovedQuote: false,
};
const active = (probability: number) => ({ probability, status: "On Track" });

test("evidence maps onto the 0/10/20/40/50 ladder, highest step wins", () => {
  assert.equal(evidenceProbability(none), 0);
  assert.equal(evidenceProbability({ ...none, contacted: true }), 10);
  assert.equal(evidenceProbability({ ...none, contacted: true, demoCompleted: true }), 20);
  assert.equal(evidenceProbability({ ...none, demoCompleted: true, hasPendingQuote: true }), 40);
  assert.equal(evidenceProbability({ ...none, hasPendingQuote: true, hasApprovedQuote: true }), 50);
});

test("automation moves up through every stage until 50%", () => {
  assert.equal(automaticProbability(active(0), { ...none, contacted: true }), 10);
  assert.equal(automaticProbability(active(10), { ...none, demoCompleted: true }), 20);
  assert.equal(automaticProbability(active(20), { ...none, hasPendingQuote: true }), 40);
  assert.equal(automaticProbability(active(40), { ...none, hasApprovedQuote: true }), 50);
});

test("80% customer approval, 100% won, and Closed Lost are never changed by automation", () => {
  const all = { contacted: true, demoCompleted: true, hasPendingQuote: true, hasApprovedQuote: true };
  assert.equal(automaticProbability(active(80), all), 80);
  assert.equal(automaticProbability(active(80), none, { quoteEvent: true }), 80);
  assert.equal(automaticProbability(active(100), none, { quoteEvent: true }), 100);
  assert.equal(automaticProbability({ probability: 0, status: "Closed Lost" }, all), 0);
});

test("only quote events move a quote stage down", () => {
  // Contact on a manually classified 50% deal keeps it.
  assert.equal(automaticProbability(active(50), { ...none, contacted: true }), 50);
  // Approved quote edited back to review: 50 → 40.
  assert.equal(
    automaticProbability(active(50), { ...none, hasPendingQuote: true }, { quoteEvent: true }),
    40,
  );
  // Quote archived/declined: 40 → whatever is left.
  assert.equal(
    automaticProbability(active(40), { ...none, demoCompleted: true }, { quoteEvent: true }),
    20,
  );
  // Manual 20% is not lowered by a quote event without quote evidence.
  assert.equal(automaticProbability(active(20), { ...none, contacted: true }, { quoteEvent: true }), 20);
});

test("migration: 80% becomes 50%, closed deals stay, old 20%+ counts as contacted", () => {
  assert.equal(reclassifiedProbability(active(80), none), 50);
  assert.equal(reclassifiedProbability(active(100), none), 100);
  assert.equal(reclassifiedProbability({ probability: 0, status: "Closed Lost" }, none), 0);
  assert.equal(reclassifiedProbability({ probability: 50, status: "Closed Won" }, none), 50);
  assert.equal(reclassifiedProbability(active(20), none), 10);
  assert.equal(reclassifiedProbability(active(50), none), 10);
  assert.equal(reclassifiedProbability(active(50), { ...none, hasPendingQuote: true }), 40);
  assert.equal(reclassifiedProbability(active(0), { ...none, demoCompleted: true }), 20);
  assert.equal(reclassifiedProbability(active(0), none), 0);
});

test("contact moves an uncontacted opportunity to 10% and never re-applies older evidence", () => {
  assert.equal(contactProbability({ probability: 0, status: "On Track" }), 10);
  // Already further along: unchanged.
  assert.equal(contactProbability({ probability: 20, status: "On Track" }), 20);
  assert.equal(contactProbability({ probability: 50, status: "On Track" }), 50);
  // Sticky: closed lost and customer-approved or closed won are never moved by automation.
  assert.equal(contactProbability({ probability: 0, status: "Closed Lost" }), 0);
  assert.equal(contactProbability({ probability: 80, status: "On Track" }), 80);
});
