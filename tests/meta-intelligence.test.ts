import assert from "node:assert/strict";
import test from "node:test";
import {
  isMetaApiAccessBlocked,
  metaActionValue,
  metaApiAccessBlockedMessage,
  metaAuthorizationUrl,
  metaOAuthRedirectUri,
  metaPercentChange,
  metaPreviousPeriod,
  validateMetaDateRange,
} from "../convex/metaIntelligence.lib.ts";

test("builds a Meta authorization URL with read-only advertising access", () => {
  const url = new URL(metaAuthorizationUrl({ appId: "app", redirectUri: "https://api.example.com/meta-oauth/callback", state: "state" }));
  assert.equal(url.origin, "https://www.facebook.com");
  assert.equal(url.searchParams.get("client_id"), "app");
  assert.equal(url.searchParams.get("scope"), "ads_read,leads_retrieval,pages_show_list,pages_read_engagement,pages_manage_ads");
  assert.equal(url.searchParams.get("state"), "state");
});

test("uses a dedicated HTTPS Meta callback", () => {
  assert.equal(metaOAuthRedirectUri("https://convex.example.com"), "https://convex.example.com/meta-oauth/callback");
  assert.throws(() => metaOAuthRedirectUri("http://example.com"));
});

test("extracts paid post engagement without combining unrelated actions", () => {
  const actions = [
    { action_type: "link_click", value: "12" },
    { action_type: "post_engagement", value: "34" },
  ];
  assert.equal(metaActionValue(actions, "post_engagement"), 34);
  assert.equal(metaActionValue(actions, "video_view"), 0);
});

test("calculates the preceding equal-length Meta reporting period", () => {
  assert.deepEqual(metaPreviousPeriod("2026-09-01", "2026-09-30"), {
    startDate: "2026-08-02",
    endDate: "2026-08-31",
  });
});

test("limits Meta reports to 366 inclusive days", () => {
  assert.doesNotThrow(() => validateMetaDateRange("2025-09-26", "2026-09-25"));
  assert.throws(() => validateMetaDateRange("2025-09-24", "2026-09-25"));
});

test("handles percentage changes from a zero baseline", () => {
  assert.equal(metaPercentChange(0, 0), 0);
  assert.equal(metaPercentChange(10, 0), null);
  assert.equal(metaPercentChange(15, 10), 50);
});

test("recognizes Meta's app-level API access block", () => {
  assert.equal(isMetaApiAccessBlocked({ code: 200, message: "API access blocked." }), true);
  assert.equal(isMetaApiAccessBlocked({ code: 190, message: "Invalid token" }), false);
  assert.match(metaApiAccessBlockedMessage("trace-123"), /Meta reference: trace-123/);
});
