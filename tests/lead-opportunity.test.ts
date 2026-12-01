import assert from "node:assert/strict";
import test from "node:test";
import {
  choosePrimaryLeadOpportunity,
  hasLeadContactEvidence,
} from "../convex/leadOpportunityRules.lib.ts";
import {
  bulkOpportunityClassifications,
  classifyLeadOpportunitiesInBatches,
} from "../src/features/leads/application/bulk-opportunity-classification.ts";

test("contact evidence recognizes durable contact fields", () => {
  assert.equal(hasLeadContactEvidence({}), false);
  assert.equal(hasLeadContactEvidence({ numberOfTimesContacted: 1 }), true);
  assert.equal(hasLeadContactEvidence({ firstContactDate: "2026-09-25" }), true);
  // Last Contact Date is set only by real contact, so it is contact evidence.
  assert.equal(hasLeadContactEvidence({ lastContactDate: "2026-09-25" }), true);
  assert.equal(hasLeadContactEvidence({ lastContactDate: "  " }), false);
});

test("primary opportunity uses highest probability then most recent update", () => {
  const selected = choosePrimaryLeadOpportunity([
    { probability: 20 as const, updatedAt: "2026-09-25T09:00:00.000Z", createdAt: "2026-09-01" },
    { probability: 80 as const, updatedAt: "2026-09-24T09:00:00.000Z", createdAt: "2026-09-02" },
    { probability: 80 as const, updatedAt: "2026-09-25T09:00:00.000Z", createdAt: "2026-09-03" },
  ]);
  assert.equal(selected?.createdAt, "2026-09-03");
});

test("primary opportunity selection is empty-safe", () => {
  assert.equal(choosePrimaryLeadOpportunity([]), null);
});

test("bulk classification exposes only the requested opportunity stages", () => {
  // 0% (Uncontacted) undoes a contact or demo when a lead backs out; 80% (Proforma invoice) is
  // never chosen by hand.
  assert.deepEqual(
    bulkOpportunityClassifications.map((classification) => classification.value),
    [0, 10, 20, 40, 50],
  );
});

test("bulk classification deduplicates and batches large selections", async () => {
  const leadIds = Array.from({ length: 205 }, (_, index) => `lead-${index}`);
  leadIds.push("lead-0");
  const batches: string[][] = [];

  const result = await classifyLeadOpportunitiesInBatches(
    leadIds,
    50,
    async (batchLeadIds, probability) => {
      assert.equal(probability, 50);
      batches.push(batchLeadIds);
      return { changed: batchLeadIds.length - 1, unchanged: 1 };
    },
  );

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [100, 100, 5],
  );
  assert.deepEqual(result, { changed: 202, unchanged: 3 });
});
