import assert from "node:assert/strict";
import test from "node:test";
import {
  googleAdsErrorDetails,
  googleAdsErrorMessage,
  googleAdsProjectAccessErrorCode,
  googleAdsSearchRequest,
  googleCloudProjectNumber,
  intelligenceAuthorizationUrl,
  intelligenceOAuthRedirectUri,
  isGoogleIntelligenceReady,
  isGoogleAdsProjectAccessErrorData,
  isBrandSearchTerm,
  normalizeBrandTerms,
  percentChange,
  previousPeriod,
  summarizeAnalyticsSources,
  validateGoogleReportSources,
  validateIntelligenceDateRange,
} from "../convex/googleIntelligence.lib.ts";
import {
  googleAdsApiOverviewUrl,
  normalizeGoogleIntelligenceError,
} from "../src/features/lead-intelligence/domain/google-intelligence-error.ts";
import { ConvexError } from "convex/values";

test("builds Google Ads search requests without the unsupported page size", () => {
  assert.deepEqual(googleAdsSearchRequest("SELECT customer.id FROM customer LIMIT 1"), {
    query: "SELECT customer.id FROM customer LIMIT 1",
  });
  assert.equal("pageSize" in googleAdsSearchRequest("SELECT customer.id FROM customer"), false);
});

test("surfaces detailed Google Ads failures with their request ID", () => {
  assert.equal(
    googleAdsErrorMessage(
      {
        error: {
          message: "Request contains an invalid argument.",
          details: [
            {
              errors: [
                {
                  errorCode: { requestError: "PAGE_SIZE_NOT_SUPPORTED" },
                  message: "Setting the page size is not supported.",
                },
              ],
              requestId: "google-request-123",
            },
          ],
        },
      },
      "Google returned HTTP 400.",
    ),
    "PAGE_SIZE_NOT_SUPPORTED: Setting the page size is not supported. (Google Ads request ID: google-request-123)",
  );
});

test("falls back to the top-level Google Ads error and response request ID", () => {
  assert.equal(
    googleAdsErrorMessage(
      { error: { message: "Request contains an invalid argument." } },
      "Google returned HTTP 400.",
      "header-request-456",
    ),
    "Request contains an invalid argument. (Google Ads request ID: header-request-456)",
  );
});

test("normalizes multiline Google Ads query errors", () => {
  assert.equal(
    googleAdsErrorMessage(
      {
        error: {
          details: [
            {
              errors: [
                {
                  errorCode: { queryError: "UNRECOGNIZED_FIELD" },
                  message: "Unrecognized field in query.\nCheck the GAQL selection.",
                },
              ],
            },
          ],
        },
      },
      "Google returned HTTP 400.",
    ),
    "UNRECOGNIZED_FIELD: Unrecognized field in query. Check the GAQL selection.",
  );
});

test("classifies production Cloud project access failures", () => {
  const details = googleAdsErrorDetails(
    {
      error: {
        details: [
          {
            errors: [
              {
                errorCode: {
                  authorizationError: "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION",
                },
                message: "The Google Cloud project is only approved for use with test accounts.",
              },
            ],
            requestId: "production-access-request",
          },
        ],
      },
    },
    "Google returned HTTP 403.",
  );

  assert.equal(details.code, "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION");
  assert.deepEqual(details.codes, ["CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"]);
  assert.equal(details.requestId, "production-access-request");
  assert.equal(
    googleCloudProjectNumber("451421917432-client.apps.googleusercontent.com"),
    "451421917432",
  );
});

test("normalizes structured production access errors for the UI", () => {
  const error = normalizeGoogleIntelligenceError(
    new ConvexError({
      code: "google_ads_project_access_required",
      message: "Explorer access is required.",
      projectNumber: "451421917432",
      requestId: "google-request-123",
    }),
  );

  assert.deepEqual(error, {
    code: "google_ads_project_access_required",
    message: "Explorer access is required.",
    projectNumber: "451421917432",
    requestId: "google-request-123",
  });
  assert.equal(
    googleAdsApiOverviewUrl(error.projectNumber),
    "https://console.cloud.google.com/google/ads-apis/overview?project=451421917432",
  );
  assert.equal(isGoogleAdsProjectAccessErrorData({ code: googleAdsProjectAccessErrorCode }), true);
  assert.equal(isGoogleAdsProjectAccessErrorData({ code: "temporary_provider_error" }), false);
});

test("normalizes and de-duplicates brand terms", () => {
  assert.deepEqual(normalizeBrandTerms([" Cyphersoft CRM ", "cyphersoft crm", "CS, Cyphersoft"]), [
    "cyphersoft crm",
    "cs",
    "cyphersoft",
  ]);
});

test("classifies whole brand words and phrases without partial matches", () => {
  assert.equal(isBrandSearchTerm("Cyphersoft CRM pricing", ["cyphersoft crm"]), true);
  assert.equal(isBrandSearchTerm("best CYPHERSOFT CRM alternative", ["cyphersoft crm"]), true);
  assert.equal(isBrandSearchTerm("cyphersoftcrm pricing", ["cyphersoft"]), false);
});

test("calculates the immediately preceding equal-length period", () => {
  assert.deepEqual(previousPeriod("2026-09-01", "2026-09-30"), {
    startDate: "2026-08-02",
    endDate: "2026-08-31",
  });
});

test("enforces the 366-day maximum inclusive date range", () => {
  assert.doesNotThrow(() => validateIntelligenceDateRange("2025-09-26", "2026-09-25"));
  assert.throws(() => validateIntelligenceDateRange("2025-09-24", "2026-09-25"));
});

test("builds Google consent URL with Analytics and Ads scopes", () => {
  const url = new URL(
    intelligenceAuthorizationUrl({
      clientId: "client",
      redirectUri: "https://example.com/callback",
      state: "state",
    }),
  );
  const scope = url.searchParams.get("scope") ?? "";
  assert.match(scope, /analytics\.readonly/);
  assert.match(scope, /auth\/adwords/);
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "select_account consent");
});

test("reuses the registered Google Calendar callback transport", () => {
  assert.equal(
    intelligenceOAuthRedirectUri("https://convex.example.com"),
    "https://convex.example.com/calendar-oauth/google/callback",
  );
});

test("handles percentage changes from zero safely", () => {
  assert.equal(percentChange(0, 0), 0);
  assert.equal(percentChange(10, 0), null);
  assert.equal(percentChange(15, 10), 50);
});

test("summarizes discoverable GA4 properties and reports empty account access", () => {
  assert.deepEqual(summarizeAnalyticsSources([]), { accountCount: 0, properties: [] });
  assert.deepEqual(
    summarizeAnalyticsSources([
      {
        propertySummaries: [
          { property: "properties/123", displayName: "Cyphersoft" },
          { property: "", displayName: "Invalid" },
        ],
      },
    ]),
    {
      accountCount: 1,
      properties: [{ id: "123", name: "Cyphersoft" }],
    },
  );
});

test("allows Google Ads-only configuration and gates only Analytics reports", () => {
  assert.equal(isGoogleIntelligenceReady("connected", "3783680054"), true);
  assert.equal(isGoogleIntelligenceReady("connected", undefined), false);
  assert.doesNotThrow(() =>
    validateGoogleReportSources("insights", { adsCustomerId: "3783680054" }),
  );
  assert.throws(
    () => validateGoogleReportSources("analytics", { adsCustomerId: "3783680054" }),
    /Connect a GA4 property/,
  );
});
