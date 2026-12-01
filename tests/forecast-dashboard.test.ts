import assert from "node:assert/strict";
import test from "node:test";
import {
  dateKeyFromIso,
  isUntouchedLead,
  paginateRecords,
  preferredLeadSource,
  reconcileForecastDemoCount,
  resolveEmailHealth,
  subtractDays,
} from "../convex/forecastDashboard.lib.ts";
import {
  buildForecastEmailAudience,
  strongestHistoricalForecastEmailSuppression,
} from "../convex/forecastEmailSuppression.ts";
import {
  isForecastImportedLeadOpportunity,
  paginateForecastOpportunities,
} from "../convex/forecastOpportunity.lib.ts";
import {
  approvedQuoteTotalsByDeal,
  isRawPipelineContributor,
  summarizeCampaignPipeline,
  countActiveForecastOpportunities,
} from "../convex/forecastPipeline.lib.ts";
import {
  forecastChartCategoryLabel,
  forecastChartTooltipLabel,
  formatForecastChartCategory,
} from "../src/features/forecast/domain/forecast.ts";

test("lead buckets use workspace dates and strict untouched semantics", () => {
  assert.equal(dateKeyFromIso("2026-09-10T22:30:00.000Z", "Africa/Johannesburg"), "2026-09-11");
  assert.equal(subtractDays("2026-01-03", 6), "2025-12-28");
  assert.equal(isUntouchedLead({}), true);
  assert.equal(isUntouchedLead({ numberOfTimesContacted: 1 }), false);
  assert.equal(isUntouchedLead({ firstContactDate: "2026-09-01" }), false);
  assert.equal(isUntouchedLead({ lastContactDate: "2026-09-01" }), false);
});

test("lead source uses canonical and fallback values", () => {
  assert.equal(preferredLeadSource({ leadSource: "Referral", source: "Legacy" }), "Referral");
  assert.equal(preferredLeadSource({ source: "Website" }), "Website");
  assert.equal(preferredLeadSource({ source: "  " }), "Unknown");
});

test("forecast demos include lead activity when no demo record was created", () => {
  assert.equal(reconcileForecastDemoCount(0, 1), 1);
  assert.equal(reconcileForecastDemoCount(3, 1), 3);
  assert.equal(reconcileForecastDemoCount(1, 3), 3);
  assert.equal(reconcileForecastDemoCount(-1, Number.NaN), 0);
});

test("email health uses deterministic severity precedence", () => {
  assert.equal(resolveEmailHealth("", []).key, "missing_email");
  assert.equal(resolveEmailHealth("a@example.com", []).key, "no_activity");
  assert.equal(resolveEmailHealth("a@example.com", [{ status: "delivered" }]).key, "healthy");
  assert.equal(
    resolveEmailHealth("a@example.com", [{ status: "failed" }, { status: "bounced" }]).key,
    "bounced",
  );
  assert.equal(
    resolveEmailHealth("a@example.com", [{ status: "delivered" }], { reason: "complained" }).key,
    "complained",
  );
});

test("dashboard detail cursors return fixed pages", () => {
  const records = Array.from({ length: 65 }, (_, index) => index);
  const first = paginateRecords(records, undefined);
  const second = paginateRecords(records, first.continueCursor ?? undefined);
  const third = paginateRecords(records, second.continueCursor ?? undefined);
  assert.equal(first.records.length, 30);
  assert.equal(second.records.length, 30);
  assert.equal(third.records.length, 5);
  assert.equal(third.isDone, true);
});

test("forecast bar charts expose readable category labels", () => {
  assert.equal(forecastChartCategoryLabel("deals_stage_status"), "Stage");
  assert.equal(forecastChartCategoryLabel("leads_by_source"), "Lead source");
  assert.equal(forecastChartCategoryLabel("unknown_widget"), "Category");
  assert.equal(formatForecastChartCategory("pipeline_probability", "0%"), "0% · Uncontacted");
  assert.equal(formatForecastChartCategory("deals_stage_status", "80"), "80% · Customer approved");
  assert.equal(formatForecastChartCategory("pipeline_probability", "40%"), "40% · Quote created");
  assert.equal(formatForecastChartCategory("deals_stage_status", "Contacted"), "Contacted");
  assert.equal(formatForecastChartCategory("quote_status", "  Sent  "), "Sent");
  assert.equal(formatForecastChartCategory("quote_status", "  "), "Unknown");
  assert.equal(
    forecastChartTooltipLabel("lead_buckets", 1, "Today's leads"),
    "Lead group: Today's leads",
  );
  assert.equal(forecastChartTooltipLabel("deals_stage_status", 0, "Contacted"), "Stage: Contacted");
});

test("Campaigns opportunities load in fixed 30-record pages", () => {
  const records = Array.from({ length: 61 }, (_, index) => index);
  const first = paginateForecastOpportunities(records, null);
  const second = paginateForecastOpportunities(records, first.continueCursor);
  const third = paginateForecastOpportunities(records, second.continueCursor);
  assert.equal(first.opportunities.length, 30);
  assert.equal(second.opportunities.length, 30);
  assert.deepEqual(third.opportunities, [60]);
  assert.equal(third.isDone, true);
});

test("Campaigns pipeline uses full 50% and 80% approved values without probability multiplication", () => {
  const approvedQuotes = approvedQuoteTotalsByDeal([
    {
      _id: "older-approved",
      sourceDealId: "approved-with-quote",
      status: "Draft",
      reviewStatus: "approved",
      revision: 1,
      approvedRevision: 1,
      updatedAt: "2026-09-20T08:00:00.000Z",
      totalZar: 700,
      taxRatePercent: 15,
    },
    {
      _id: "current-approved",
      sourceDealId: "approved-with-quote",
      status: "Draft",
      reviewStatus: "approved",
      revision: 2,
      approvedRevision: 2,
      updatedAt: "2026-09-21T08:00:00.000Z",
      totalZar: 900,
      taxRatePercent: 15,
      shippingZar: 100,
      adjustments: [{ id: "discount", label: "Discount", kind: "discount", amountZar: 100 }],
    },
    {
      _id: "newer-draft",
      sourceDealId: "approved-with-quote",
      status: "Draft",
      reviewStatus: "draft",
      revision: 3,
      updatedAt: "2026-09-22T08:00:00.000Z",
      totalZar: 5_000,
    },
  ]);

  assert.equal(approvedQuotes.get("approved-with-quote"), 1_135);
  assert.deepEqual(
    summarizeCampaignPipeline(
      [
        { id: "uncontacted", probability: 0, value: 100 },
        { id: "contacted", probability: 20, value: 200 },
        { id: "quote-sent", probability: 50, value: 300 },
        { id: "approved-with-quote", probability: 80, value: 400 },
        { id: "approved-fallback", probability: 80, value: 500 },
        { id: "won", probability: 100, value: 600 },
      ],
      approvedQuotes,
    ),
    {
      rawValue: 2_100,
      // 50% quote-sent (300, no approved quote → deal value) + 80% approved (1_135) + 80% fallback (500).
      weightedValue: 1_935,
    },
  );
});

test("Raw Pipeline report includes only positive non-lost contributors", () => {
  assert.equal(isRawPipelineContributor({ value: 10, status: "On Track" }), true);
  assert.equal(isRawPipelineContributor({ value: 0, status: "On Track" }), false);
  assert.equal(isRawPipelineContributor({ value: 10, status: "Closed Lost" }), false);
});

test("remove-all targets only active Lead opportunities imported through Forecast", () => {
  const importedIds = new Set(["forecast-lead", "closed-lead"]);
  assert.equal(
    isForecastImportedLeadOpportunity(
      { id: "forecast-lead", status: "On Track", sourceLeadId: "lead-1" },
      importedIds,
    ),
    true,
  );
  assert.equal(
    isForecastImportedLeadOpportunity(
      { id: "converted-lead", status: "On Track", sourceLeadId: "lead-2" },
      importedIds,
    ),
    false,
  );
  assert.equal(
    isForecastImportedLeadOpportunity(
      { id: "closed-lead", status: "Closed Lost", sourceLeadId: "lead-3" },
      importedIds,
    ),
    false,
  );
});

test("campaign audience deduplicates normalized active-opportunity recipients", () => {
  const suppressions = new Map([
    ["optout@example.com", { reason: "unsubscribed" as const, updatedAt: "2026-09-10" }],
    ["bounce@example.com", { reason: "bounced" as const, updatedAt: "2026-09-09" }],
    ["spam@example.com", { reason: "complained" as const, updatedAt: "2026-09-08" }],
  ]);
  const audience = buildForecastEmailAudience(
    [
      { contactEmail: " Person@Example.com ", contactName: "Person One", account: "Zulu" },
      { contactEmail: "person@example.com", contactName: "", account: "Alpha" },
      { contactEmail: "optout@example.com", contactName: "Opted Out", account: "Beta" },
      { contactEmail: "bounce@example.com", contactName: "Bounced", account: "Gamma" },
      { contactEmail: "spam@example.com", contactName: "Complaint", account: "Delta" },
      { contactEmail: "not-an-email", contactName: "Invalid", account: "Epsilon" },
    ],
    suppressions,
  );

  assert.equal(audience.eligibleCount, 1);
  assert.equal(audience.unsubscribedCount, 1);
  assert.equal(audience.eligible[0]?.email, "person@example.com");
  assert.deepEqual(audience.eligible[0]?.accounts, ["Alpha", "Zulu"]);
  assert.equal(audience.unsubscribed[0]?.statusDate, "2026-09-10");
});

test("historical delivery suppression preserves complaint precedence for resubscription", () => {
  const suppression = strongestHistoricalForecastEmailSuppression([
    {
      _id: "activity-bounce",
      status: "bounced",
      updatedAt: "2026-09-10",
      providerEmailId: "provider-bounce",
    },
    {
      _id: "activity-complaint",
      status: "complained",
      updatedAt: "2026-09-09",
      providerEmailId: "provider-complaint",
    },
  ] as never);

  assert.equal(suppression?.reason, "complained");
  assert.equal(suppression?.providerEmailId, "provider-complaint");
});

test("active opportunities count the 0-80% buckets and exclude closed won", () => {
  const items = [0, 20, 50, 80, 100, 100, 50].map((probability) => ({ probability }));
  assert.equal(countActiveForecastOpportunities(items), 5);
  assert.equal(countActiveForecastOpportunities([{ probability: 100 }]), 0);
});
