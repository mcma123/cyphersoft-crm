import assert from "node:assert/strict";
import test from "node:test";
import {
  CUSTOMER_APPROVAL,
  updateDealClassificationsInBatches,
} from "../src/features/deals/application/bulk-update-deals.ts";
import {
  DEAL_CLASSIFICATIONS,
  classificationForStage,
  canDropDealOnStage,
  classificationForStatus,
  dealKanbanColumn,
  normalizeDealStage,
} from "../src/features/deals/domain/deal.ts";
import { isDealPipelineVisible } from "../convex/dealVisibility.lib.ts";

test("deal classifications expose the canonical stage and probability pairs", () => {
  assert.deepEqual(
    DEAL_CLASSIFICATIONS.map(({ stage, probability }) => ({ stage, probability })),
    [
      { stage: "Quote Pending Approval", probability: 40 },
      { stage: "Quote Sent", probability: 50 },
      { stage: "Approved", probability: 80 },
      { stage: "Closed Won", probability: 100 },
    ],
  );
});

test("legacy stages normalize into the canonical pipeline", () => {
  assert.equal(normalizeDealStage("Qualification"), "Contacted");
  assert.equal(normalizeDealStage("Proposal"), "Quote Sent");
  // 80% (customer approved) is manual only, so legacy late stages land on quote approved.
  assert.equal(normalizeDealStage("Negotiation"), "Quote Sent");
  assert.equal(normalizeDealStage("Closing"), "Quote Sent");
});

test("stage changes update probability and reopen closed deals", () => {
  assert.deepEqual(classificationForStage("Approved", "Closed Lost"), {
    stage: "Approved",
    status: "On Track",
    probability: 80,
  });
  assert.deepEqual(classificationForStage("Closed Won", "At Risk"), {
    stage: "Closed Won",
    status: "Closed Won",
    probability: 100,
  });
});

test("Closed Lost remains the Contacted zero-percent exception", () => {
  assert.deepEqual(classificationForStatus("Closed Lost", "Approved"), {
    stage: "Contacted",
    status: "Closed Lost",
    probability: 0,
  });
});

test("reopening a lost or won deal returns it to the first deal stage (40%)", () => {
  assert.deepEqual(classificationForStatus("On Track", "Contacted"), {
    stage: "Quote Pending Approval",
    status: "On Track",
    probability: 40,
  });
  assert.deepEqual(classificationForStatus("At Risk", "Closed Won"), {
    stage: "Quote Pending Approval",
    status: "At Risk",
    probability: 40,
  });
  assert.equal(classificationForStatus("Blocked", "Quote Sent").stage, "Quote Sent");
});

test("Kanban groups lost deals in their own column and only deal stages accept drops", () => {
  assert.equal(dealKanbanColumn({ stage: "Contacted", status: "Closed Lost" }), "Closed Lost");
  assert.equal(dealKanbanColumn({ stage: "Quote Sent", status: "On Track" }), "Quote Sent");
  assert.equal(canDropDealOnStage({ stage: "Contacted", status: "Closed Lost" }, "Quote Sent"), true);
  assert.equal(canDropDealOnStage({ stage: "Quote Sent", status: "On Track" }, "Closed Lost"), false);
  assert.equal(canDropDealOnStage({ stage: "Quote Sent", status: "On Track" }, "Contacted"), false);
});

test("Deals pipeline shows only quote-stage deals and preserves monetary loss history", () => {
  // A deal starts when a quote is created (40%); earlier stages stay in Leads/Campaigns.
  assert.equal(isDealPipelineVisible({ value: 1_000, probability: 20, status: "On Track" }), false);
  assert.equal(isDealPipelineVisible({ value: 1_000, probability: 0, status: "On Track" }), false);
  assert.equal(isDealPipelineVisible({ value: 0, probability: 40, status: "On Track" }), true);
  assert.equal(isDealPipelineVisible({ value: 1_000, probability: 50, status: "On Track" }), true);
  assert.equal(
    isDealPipelineVisible({ value: 1_000, probability: 0, status: "Closed Lost" }),
    true,
  );
});

test("bulk deal updates deduplicate and batch selections by 100", async () => {
  const dealIds = Array.from({ length: 205 }, (_, index) => `deal-${index}`);
  dealIds.push("deal-0");
  const batches: string[][] = [];

  const result = await updateDealClassificationsInBatches(
    dealIds,
    80,
    async (batchDealIds, probability) => {
      assert.equal(probability, 80);
      batches.push(batchDealIds);
      return { changed: batchDealIds.length - 1, unchanged: 1 };
    },
  );

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [100, 100, 5],
  );
  assert.deepEqual(result, { changed: 202, unchanged: 3, skipped: 0 });
});

test("customer approval is the manual 50% to 80% step and reports skipped deals", async () => {
  assert.deepEqual(CUSTOMER_APPROVAL, { from: 50, to: 80 });
  const result = await updateDealClassificationsInBatches(
    ["deal-a", "deal-b", "deal-c"],
    CUSTOMER_APPROVAL.to,
    async (batchDealIds) => ({ changed: batchDealIds.length - 1, unchanged: 0, skipped: 1 }),
  );
  assert.deepEqual(result, { changed: 2, unchanged: 0, skipped: 1 });
});
