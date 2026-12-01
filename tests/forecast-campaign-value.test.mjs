import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: "export * from './convex/forecastCampaignValue.lib';", resolveDir: process.cwd() },
  bundle: true, write: false, platform: "node", format: "cjs", packages: "external",
});
const loaded = { exports: {} };
new Function("require", "module", "exports", bundle.outputFiles[0].text)(
  () => { throw new Error("unexpected require"); }, loaded, loaded.exports,
);
const { campaignOpportunityValue, groupCampaignQuotesByDeal, isCampaignVisible } = loaded.exports;

const quote = (overrides) => ({
  _id: "q1", sourceDealId: "d1", status: "Draft", totalZar: 1000, taxRatePercent: 15,
  createdAt: "2026-10-01", updatedAt: "2026-10-01", ...overrides,
});

test("value comes only from the linked quote", () => {
  assert.deepEqual(campaignOpportunityValue([]), { hasQuote: false, quoteId: null, value: 0 });
  const result = campaignOpportunityValue([quote({})]);
  assert.equal(result.hasQuote, true);
  assert.ok(result.value > 0);
});

test("a delivered or imported quote wins over a newer draft", () => {
  const sent = quote({ _id: "sent", totalZar: 5000, lastSentAt: "2026-09-01", updatedAt: "2026-09-01" });
  const draft = quote({ _id: "draft", totalZar: 9000, updatedAt: "2026-10-05" });
  assert.equal(campaignOpportunityValue([draft, sent]).quoteId, "sent");
  const imported = quote({ _id: "imp", totalZar: 7000, importSource: "legacy_pdf", createdAt: "2026-08-01" });
  assert.equal(campaignOpportunityValue([draft, imported]).quoteId, "imp");
  assert.equal(campaignOpportunityValue([draft]).quoteId, "draft");
});

test("declined, archived, and unlinked quotes are ignored", () => {
  const grouped = groupCampaignQuotesByDeal([
    quote({ _id: "a", status: "Declined" }),
    quote({ _id: "b", archivedAt: "2026-10-02" }),
    quote({ _id: "c", sourceDealId: undefined }),
    quote({ _id: "d" }),
  ]);
  assert.deepEqual(grouped.get("d1").map((item) => item._id), ["d"]);
});

test("quote-stage opportunities need a linked quote to appear", () => {
  for (const probability of [0, 10, 20]) assert.equal(isCampaignVisible(probability, false), true);
  for (const probability of [40, 50, 80, 100]) {
    assert.equal(isCampaignVisible(probability, false), false);
    assert.equal(isCampaignVisible(probability, true), true);
  }
});
