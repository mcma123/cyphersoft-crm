import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMetaAdConversions,
  mergeMetaAdSpend,
  rate,
  UNATTRIBUTED_AD_KEY,
} from "../convex/metaAdReport.lib.ts";
import { metaSubmissionAd } from "../convex/metaLeadForms.lib.ts";

const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T08:00:00.000Z`;

function fixture() {
  const leads = [
    { _id: "l1", leadOwner: "Tubs", ownerName: "Tubs", primaryOpportunityId: "d1" },
    { _id: "l2", leadOwner: "Mike", ownerName: "Mike" },
    { _id: "l3", leadOwner: "Tubs", ownerName: "Tubs" },
    { _id: "l4", ownerName: "Mike" },
    { _id: "l5", leadOwner: "", ownerName: "" },
  ];
  const deals = [
    { _id: "d1", sourceLeadId: "l1", status: "Closed Won", value: 25_000 },
    { _id: "d2", sourceLeadId: "l2", status: "On Track", value: 9_000 },
    { _id: "d4", sourceLeadId: "l4", status: "Closed Won", value: 5_000 },
  ];
  const demos = [
    { status: "Completed", completedDate: "2026-11-03", sourceLeadId: "l1" },
    { status: "Completed", completedDate: "2026-11-04", sourceDealId: "d2" },
    { status: "Scheduled", sourceLeadId: "l3" },
    { status: "Completed", completedDate: "", sourceLeadId: "l4" },
  ];
  const submissions = [
    { leadId: "l1", outcome: "created", submittedAt: at(1), adId: "A", adName: "Cubroid · Image 1", campaignName: "Cubroid" },
    { leadId: "l2", outcome: "created", submittedAt: at(2), adId: "A", adName: "Cubroid · Image 1 (renamed)", campaignName: "Cubroid" },
    { leadId: "l3", outcome: "created", submittedAt: at(2), adId: "B", adName: "Organization Apps", campaignName: "Apps" },
    { leadId: "l1", outcome: "duplicate", submittedAt: at(3), adId: "B", adName: "Organization Apps", campaignName: "Apps" },
    { leadId: "l4", outcome: "created", submittedAt: at(4), campaign: "Old campaign" },
    { leadId: "l5", outcome: "skipped", submittedAt: at(5), adId: "B" },
  ];
  return { leads, deals, demos, submissions };
}

test("leads, demos and wins per ad; repeats are not new leads", () => {
  const { rows, totals } = buildMetaAdConversions(fixture());
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const a = byKey.get("A")!;
  assert.equal(a.adName, "Cubroid · Image 1 (renamed)", "the newest name wins");
  assert.deepEqual([a.leads, a.demos, a.won, a.revenue], [2, 2, 1, 25_000]);
  const b = byKey.get("B")!;
  assert.deepEqual([b.leads, b.repeatSubmissions, b.demos, b.won], [1, 1, 0, 0], "scheduled demo is not a demo");
  const none = byKey.get(UNATTRIBUTED_AD_KEY)!;
  assert.equal(none.adName, "Old campaign");
  assert.deepEqual([none.leads, none.demos, none.won, none.revenue], [1, 0, 1, 5_000], "a demo with no completed date does not count");
  assert.deepEqual([totals.leads, totals.demos, totals.won, totals.revenue, totals.repeatSubmissions], [4, 2, 2, 30_000, 1]);
  assert.equal(rows[0].key, "A", "sorted by leads");
});

test("conversion per salesperson within an ad and in total", () => {
  const { rows, totals } = buildMetaAdConversions(fixture());
  const a = rows.find((row) => row.key === "A")!;
  assert.deepEqual(a.salespeople, [
    { name: "Mike", leads: 1, demos: 1, won: 0 },
    { name: "Tubs", leads: 1, demos: 1, won: 1 },
  ]);
  assert.deepEqual(
    totals.salespeople.map((person) => [person.name, person.leads, person.demos, person.won]),
    [["Mike", 2, 1, 1], ["Tubs", 2, 1, 1]],
  );
  assert.equal(rate(1, 2), 0.5);
  assert.equal(rate(1, 0), 0);
});

test("spend joins by ad id: cost per lead/demo/win, ROI, and ads with spend but no leads", () => {
  const conversions = buildMetaAdConversions(fixture());
  const merged = mergeMetaAdSpend(conversions, [
    { adId: "A", adName: "Cubroid", campaignName: "Cubroid", spend: 1_000 },
    { adId: "B", adName: "Organization Apps", campaignName: "Apps", spend: 500 },
    { adId: "C", adName: "Video", campaignName: "Apps", spend: 300 },
    { adId: "Z", adName: "Paused", campaignName: "Apps", spend: 0 },
  ]);
  const byKey = new Map(merged.rows.map((row) => [row.key, row]));
  const a = byKey.get("A")!;
  assert.deepEqual([a.spend, a.costPerLead, a.costPerDemo, a.costPerWin, a.roi], [1_000, 500, 500, 1_000, 25]);
  const b = byKey.get("B")!;
  assert.deepEqual([b.costPerDemo, b.costPerWin, b.roi], [null, null, 0]);
  assert.equal(byKey.get("C")?.leads, 0, "spend-only ad is listed");
  assert.equal(byKey.has("Z"), false, "zero-spend ads without leads are left out");
  assert.equal(byKey.get(UNATTRIBUTED_AD_KEY)?.spend, null, "unattributed leads have no spend");
  assert.equal(merged.totals.spend, 1_800);
  assert.equal(merged.totals.roi, 30_000 / 1_800);

  const offline = mergeMetaAdSpend(conversions, null);
  assert.ok(offline.rows.every((row) => row.spend === null && row.roi === null));
});

test("a Graph lead row's own ad wins over the representative ad", () => {
  const representative = { id: "A", name: "Ad A", campaignName: "Campaign" };
  assert.deepEqual(metaSubmissionAd({ ad_id: "B", ad_name: "Ad B", campaign_id: "9", campaign_name: "Camp B" }, representative), {
    id: "B", name: "Ad B", campaignId: "9", campaignName: "Camp B",
  });
  assert.deepEqual(metaSubmissionAd({}, representative), { id: "A", name: "Ad A", campaignId: "", campaignName: "Campaign" });
  assert.deepEqual(metaSubmissionAd({ ad_id: "B" }, representative), { id: "B", name: "", campaignId: "", campaignName: "" });
  assert.equal(metaSubmissionAd({}, null), null);
});
