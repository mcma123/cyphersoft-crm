"use node";

import { getAuthUserId } from "@convex-dev/auth/server";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  googleIntelligenceReports,
  googleAdsErrorDetails,
  googleAdsErrorMessage,
  googleAdsProjectAccessErrorCode,
  googleAdsSearchRequest,
  googleCloudProjectNumber,
  intelligenceAuthorizationUrl,
  intelligenceOAuthRedirectUri,
  isBrandSearchTerm,
  percentChange,
  previousPeriod,
  summarizeAnalyticsSources,
  isGoogleAdsProjectAccessErrorData,
  validateGoogleReportSources,
  validateIntelligenceDateRange,
} from "./googleIntelligence.lib";
import {
  campaignNameQuery,
  leadFormSubmissionQuery,
  mapLeadFormSubmission,
  nextSyncSince,
  type LeadFormSubmission,
} from "./googleLeadForms.lib";

type Connection = Doc<"google_intelligence_connections">;
type Json = Record<string, any>;

function requireEnvAny(...names: string[]) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new ConvexError(`${names[0]} is not configured on the Convex deployment.`);
}

function clientCredentials() {
  return {
    clientId: requireEnvAny("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_ID"),
    clientSecret: requireEnvAny("GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_CALENDAR_CLIENT_SECRET"),
  };
}

function appUrl() {
  const url = new URL(requireEnvAny("LEAD_INTELLIGENCE_APP_URL", "CALENDAR_APP_URL"));
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ConvexError("LEAD_INTELLIGENCE_APP_URL must use HTTPS.");
  }
  return url;
}

function redirectUri() {
  return intelligenceOAuthRedirectUri(
    requireEnvAny(
      "LEAD_INTELLIGENCE_OAUTH_CALLBACK_ORIGIN",
      "CALENDAR_OAUTH_CALLBACK_ORIGIN",
      "CONVEX_SITE_URL",
    ),
  );
}

function encryptionKey() {
  const value = Buffer.from(
    requireEnvAny("GOOGLE_OAUTH_ENCRYPTION_KEY", "CALENDAR_OAUTH_ENCRYPTION_KEY"),
    "base64",
  );
  if (value.length !== 32) throw new ConvexError("The Google OAuth encryption key is invalid.");
  return value;
}

function encryptToken(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((part) => part.toString("base64url"))
    .join(".");
}

function decryptToken(value: string) {
  const [iv, tag, encrypted] = value.split(".");
  if (!iv || !tag || !encrypted) throw new ConvexError("Stored Google token is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function stateHash(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

async function json(response: Response, service?: "google_ads") {
  const text = await response.text();
  let body: Json = {};
  try {
    body = text ? (JSON.parse(text) as Json) : {};
  } catch {
    body = { error: { message: text.slice(0, 500) } };
  }
  if (!response.ok) {
    const fallbackMessage = String(
      body.error?.message ?? body.message ?? `Google returned HTTP ${response.status}.`,
    );
    const message =
      service === "google_ads"
        ? googleAdsErrorMessage(body, fallbackMessage, response.headers.get("request-id"))
        : fallbackMessage;
    if (service === "google_ads") {
      const details = googleAdsErrorDetails(
        body,
        fallbackMessage,
        response.headers.get("request-id"),
      );
      if (details.codes.includes("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION")) {
        const projectNumber = googleCloudProjectNumber(clientCredentials().clientId);
        throw new ConvexError({
          code: googleAdsProjectAccessErrorCode,
          message: projectNumber
            ? `Google Ads production API access is not enabled for Cloud project ${projectNumber}. An administrator must apply for Explorer access in Google Cloud, then refresh this report.`
            : "Google Ads production API access is not enabled for the OAuth Cloud project. An administrator must apply for Explorer access in Google Cloud, then refresh this report.",
          projectNumber,
          requestId: details.requestId,
        });
      }
    }
    if (
      service === "google_ads" &&
      response.status === 401 &&
      /authentication credential/i.test(message)
    ) {
      throw new ConvexError(
        "Google Ads rejected the connected account. Reconnect Lead Intelligence and choose the Google account that can access your Google Ads account. If the correct account is connected, verify this OAuth client's Cloud project has Google Ads API access in the Google Ads API Overview page.",
      );
    }
    throw new ConvexError(message.replace(/[\r\n]+/g, " ").slice(0, 500));
  }
  return body;
}

async function accessToken(ctx: ActionCtx, connection: Connection) {
  if (connection.status === "reauthorization_required") {
    throw new ConvexError("Reconnect Google to continue using Lead Intelligence.");
  }
  if (Date.parse(connection.accessTokenExpiresAt) > Date.now() + 60_000) {
    return decryptToken(connection.encryptedAccessToken);
  }
  const credentials = clientCredentials();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: decryptToken(connection.encryptedRefreshToken),
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
    }),
  });
  let payload: Json;
  try {
    payload = await json(response);
  } catch (error) {
    await ctx.runMutation(internal.googleIntelligence.markReauthorizationRequired, {
      connectionId: connection._id,
    });
    throw error;
  }
  const token = String(payload.access_token ?? "");
  if (!token) throw new ConvexError("Google did not return a refreshed access token.");
  await ctx.runMutation(internal.googleIntelligence.updateTokens, {
    connectionId: connection._id,
    encryptedAccessToken: encryptToken(token),
    accessTokenExpiresAt: new Date(Date.now() + Number(payload.expires_in ?? 3600) * 1000).toISOString(),
  });
  return token;
}

function googleHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

async function gaReport(
  token: string,
  propertyId: string,
  body: Json,
) {
  return json(
    await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}:runReport`,
      { method: "POST", headers: googleHeaders(token), body: JSON.stringify(body) },
    ),
  );
}

async function adsSearch(token: string, customerId: string, query: string) {
  return json(
    await fetch(
      `https://googleads.googleapis.com/v25/customers/${customerId}/googleAds:search`,
      {
        method: "POST",
        headers: googleHeaders(token),
        body: JSON.stringify(googleAdsSearchRequest(query)),
      },
    ),
    "google_ads",
  );
}

const dimension = (row: Json, index: number) => String(row.dimensionValues?.[index]?.value ?? "");
const metric = (row: Json, index: number) => Number(row.metricValues?.[index]?.value ?? 0);
const micros = (value: unknown) => Number(value ?? 0) / 1_000_000;

async function analyticsPayload(token: string, connection: Connection, startDate: string, endDate: string) {
  const propertyId = connection.selectedGaPropertyId!;
  const [daily, pages, channels] = await Promise.all([
    gaReport(token, propertyId, {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "date" }],
      metrics: ["totalUsers", "sessions", "screenPageViews", "keyEvents", "engagementRate"].map(
        (name) => ({ name }),
      ),
      orderBys: [{ dimension: { dimensionName: "date" } }],
    }),
    gaReport(token, propertyId, {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "pagePath" }, { name: "pageTitle" }],
      metrics: ["screenPageViews", "totalUsers", "averageSessionDuration", "keyEvents"].map(
        (name) => ({ name }),
      ),
      limit: "50",
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
    }),
    gaReport(token, propertyId, {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics: ["sessions", "totalUsers", "keyEvents"].map((name) => ({ name })),
      limit: "25",
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    }),
  ]);
  const rows = daily.rows ?? [];
  const totals = rows.reduce(
    (sum: number[], row: Json) => sum.map((value, index) => value + metric(row, index)),
    [0, 0, 0, 0, 0],
  );
  return {
    title: "Google Analytics",
    kpis: [
      { label: "Users", value: totals[0], format: "number" },
      { label: "Sessions", value: totals[1], format: "number" },
      { label: "Page views", value: totals[2], format: "number" },
      { label: "Key events", value: totals[3], format: "number" },
      { label: "Engagement rate", value: rows.length ? totals[4] / rows.length : 0, format: "percent" },
    ],
    series: rows.map((row: Json) => ({
      label: dimension(row, 0),
      users: metric(row, 0),
      sessions: metric(row, 1),
      pageViews: metric(row, 2),
    })),
    tables: [
      {
        title: "Top pages",
        columns: ["Page", "Title", "Views", "Users", "Avg. session", "Key events"],
        rows: (pages.rows ?? []).map((row: Json) => [
          dimension(row, 0), dimension(row, 1), metric(row, 0), metric(row, 1), metric(row, 2), metric(row, 3),
        ]),
      },
      {
        title: "Acquisition channels",
        columns: ["Channel", "Sessions", "Users", "Key events"],
        rows: (channels.rows ?? []).map((row: Json) => [dimension(row, 0), metric(row, 0), metric(row, 1), metric(row, 2)]),
      },
    ],
  };
}

const searchTermQuery = (startDate: string, endDate: string) => `
  SELECT search_term_view.search_term, campaign.name, ad_group.name,
    metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions,
    metrics.conversions_value
  FROM search_term_view
  WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
    AND metrics.impressions > 0
  ORDER BY metrics.impressions DESC
  LIMIT 1000`;

function searchTermRows(results: Json[]) {
  return results.map((row) => ({
    term: String(row.searchTermView?.searchTerm ?? "(other search terms)"),
    campaign: String(row.campaign?.name ?? ""),
    adGroup: String(row.adGroup?.name ?? ""),
    impressions: Number(row.metrics?.impressions ?? 0),
    clicks: Number(row.metrics?.clicks ?? 0),
    cost: micros(row.metrics?.costMicros),
    conversions: Number(row.metrics?.conversions ?? 0),
    conversionValue: Number(row.metrics?.conversionsValue ?? 0),
  }));
}

async function searchTermsPayload(token: string, connection: Connection, startDate: string, endDate: string) {
  const body = await adsSearch(token, connection.selectedAdsCustomerId!, searchTermQuery(startDate, endDate));
  const rows = searchTermRows(body.results ?? []);
  return {
    title: "Paid search terms",
    kpis: [
      { label: "Search terms", value: rows.length, format: "number" },
      { label: "Impressions", value: rows.reduce((n, row) => n + row.impressions, 0), format: "number" },
      { label: "Clicks", value: rows.reduce((n, row) => n + row.clicks, 0), format: "number" },
      { label: "Spend", value: rows.reduce((n, row) => n + row.cost, 0), format: "currency" },
      { label: "Conversions", value: rows.reduce((n, row) => n + row.conversions, 0), format: "number" },
    ],
    tables: [{
      title: "Google Ads search terms",
      columns: ["Search term", "Campaign", "Ad group", "Impressions", "Clicks", "Spend", "Conversions", "Conv. value"],
      rows: rows.map((row) => [row.term, row.campaign, row.adGroup, row.impressions, row.clicks, row.cost, row.conversions, row.conversionValue]),
    }],
  };
}

async function brandPayload(token: string, connection: Connection, startDate: string, endDate: string) {
  const body = await adsSearch(token, connection.selectedAdsCustomerId!, searchTermQuery(startDate, endDate));
  const rows = searchTermRows(body.results ?? []).map((row) => ({
    ...row,
    category: isBrandSearchTerm(row.term, connection.brandTerms) ? "Brand" : "Non-brand",
  }));
  const groups = ["Brand", "Non-brand"].map((category) => {
    const matches = rows.filter((row) => row.category === category);
    return {
      category,
      impressions: matches.reduce((n, row) => n + row.impressions, 0),
      clicks: matches.reduce((n, row) => n + row.clicks, 0),
      cost: matches.reduce((n, row) => n + row.cost, 0),
      conversions: matches.reduce((n, row) => n + row.conversions, 0),
      conversionValue: matches.reduce((n, row) => n + row.conversionValue, 0),
    };
  });
  return {
    title: "Brand report",
    notice: connection.brandTerms.length
      ? `Classified using: ${connection.brandTerms.join(", ")}`
      : "No brand terms are configured; all terms are classified as non-brand.",
    kpis: groups.map((group) => ({ label: `${group.category} conversions`, value: group.conversions, format: "number" })),
    series: groups.map((group) => ({ label: group.category, clicks: group.clicks, conversions: group.conversions })),
    tables: [{
      title: "Brand vs non-brand",
      columns: ["Segment", "Impressions", "Clicks", "Spend", "Conversions", "Conv. value"],
      rows: groups.map((group) => [group.category, group.impressions, group.clicks, group.cost, group.conversions, group.conversionValue]),
    }],
  };
}

async function whenWherePayload(token: string, connection: Connection, startDate: string, endDate: string) {
  const customerId = connection.selectedAdsCustomerId!;
  const [time, locations, placements] = await Promise.all([
    adsSearch(token, customerId, `SELECT segments.day_of_week, segments.hour, segments.device, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM customer WHERE segments.date BETWEEN '${startDate}' AND '${endDate}' AND metrics.impressions > 0 ORDER BY metrics.impressions DESC LIMIT 500`),
    adsSearch(token, customerId, `SELECT user_location_view.country_criterion_id, user_location_view.targeting_location, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM user_location_view WHERE segments.date BETWEEN '${startDate}' AND '${endDate}' AND metrics.impressions > 0 ORDER BY metrics.impressions DESC LIMIT 500`),
    adsSearch(token, customerId, `SELECT group_placement_view.placement, group_placement_view.placement_type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM group_placement_view WHERE segments.date BETWEEN '${startDate}' AND '${endDate}' AND metrics.impressions > 0 ORDER BY metrics.impressions DESC LIMIT 500`).catch(() => ({ results: [] })),
  ]);
  const metricCells = (row: Json) => [Number(row.metrics?.impressions ?? 0), Number(row.metrics?.clicks ?? 0), micros(row.metrics?.costMicros), Number(row.metrics?.conversions ?? 0)];
  return {
    title: "When & where ads showed",
    notice: "Google Ads may omit low-volume rows and applies privacy thresholds.",
    kpis: [],
    tables: [
      { title: "Time and device", columns: ["Day", "Hour", "Device", "Impressions", "Clicks", "Spend", "Conversions"], rows: (time.results ?? []).map((row: Json) => [row.segments?.dayOfWeek ?? "", row.segments?.hour ?? "", row.segments?.device ?? "", ...metricCells(row)]) },
      { title: "User locations", columns: ["Country criterion", "Targeted location", "Impressions", "Clicks", "Spend", "Conversions"], rows: (locations.results ?? []).map((row: Json) => [row.userLocationView?.countryCriterionId ?? "", row.userLocationView?.targetingLocation ? "Yes" : "No", ...metricCells(row)]) },
      { title: "Placements", columns: ["Placement", "Type", "Impressions", "Clicks", "Spend", "Conversions"], rows: (placements.results ?? []).map((row: Json) => [row.groupPlacementView?.placement ?? "", row.groupPlacementView?.placementType ?? "", ...metricCells(row)]) },
    ],
  };
}

async function insightsPayload(token: string, connection: Connection, startDate: string, endDate: string) {
  const previous = previousPeriod(startDate, endDate);
  const query = (from: string, to: string) => `SELECT metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${from}' AND '${to}'`;
  const [currentBody, previousBody, nativeInsights] = await Promise.all([
    adsSearch(token, connection.selectedAdsCustomerId!, query(startDate, endDate)),
    adsSearch(token, connection.selectedAdsCustomerId!, query(previous.startDate, previous.endDate)),
    adsSearch(
      token,
      connection.selectedAdsCustomerId!,
      `SELECT campaign_search_term_insight.category_label, campaign_search_term_insight.search_subcategory, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign_search_term_insight WHERE segments.date BETWEEN '${startDate}' AND '${endDate}' AND metrics.impressions > 0 ORDER BY metrics.impressions DESC LIMIT 100`,
    ).catch(() => ({ results: [] })),
  ]);
  const values = (body: Json) => {
    const row = body.results?.[0] ?? {};
    return { impressions: Number(row.metrics?.impressions ?? 0), clicks: Number(row.metrics?.clicks ?? 0), cost: micros(row.metrics?.costMicros), conversions: Number(row.metrics?.conversions ?? 0), conversionValue: Number(row.metrics?.conversionsValue ?? 0) };
  };
  const current = values(currentBody);
  const prior = values(previousBody);
  const items = [
    ["Clicks", current.clicks, prior.clicks],
    ["Conversions", current.conversions, prior.conversions],
    ["Spend", current.cost, prior.cost],
    ["Conversion value", current.conversionValue, prior.conversionValue],
  ] as const;
  return {
    title: "Insights",
    notice: "Deterministic insights compare this period with the immediately preceding period.",
    kpis: items.map(([label, value, before]) => ({ label, value, format: label.includes("Spend") || label.includes("value") ? "currency" : "number", change: percentChange(value, before) })),
    insights: items.map(([label, value, before]) => {
      const change = percentChange(value, before);
      return { title: `${label} ${change === null ? "started" : `${change >= 0 ? "increased" : "decreased"} ${Math.abs(change).toFixed(1)}%`}`, description: `${label} moved from ${before.toLocaleString()} to ${value.toLocaleString()} compared with the previous period.`, tone: change === null || change >= 0 ? "positive" : "warning", source: "Computed from Google Ads" };
    }),
    tables: (nativeInsights.results ?? []).length
      ? [
          {
            title: "Google Ads search insights",
            columns: ["Category", "Subcategory", "Impressions", "Clicks", "Conversions"],
            rows: (nativeInsights.results ?? []).map((row: Json) => [
              row.campaignSearchTermInsight?.categoryLabel ?? "",
              row.campaignSearchTermInsight?.searchSubcategory ?? "",
              Number(row.metrics?.impressions ?? 0),
              Number(row.metrics?.clicks ?? 0),
              Number(row.metrics?.conversions ?? 0),
            ]),
          },
        ]
      : [],
  };
}

async function buildReport(report: string, token: string, connection: Connection, startDate: string, endDate: string) {
  validateGoogleReportSources(report as (typeof googleIntelligenceReports)[number], {
    gaPropertyId: connection.selectedGaPropertyId,
    adsCustomerId: connection.selectedAdsCustomerId,
  });
  if (report === "analytics") return analyticsPayload(token, connection, startDate, endDate);
  if (report === "search_terms") return searchTermsPayload(token, connection, startDate, endDate);
  if (report === "brand") return brandPayload(token, connection, startDate, endDate);
  if (report === "when_where") return whenWherePayload(token, connection, startDate, endDate);
  return insightsPayload(token, connection, startDate, endDate);
}

export const beginOAuth = action({
  args: {},
  handler: async (ctx) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const state = `lead-intelligence.${randomBytes(32).toString("base64url")}`;
    await ctx.runMutation(internal.googleIntelligence.storeOAuthState, {
      actorUserId,
      stateHash: stateHash(state),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    return { authorizationUrl: intelligenceAuthorizationUrl({ clientId: clientCredentials().clientId, redirectUri: redirectUri(), state }) };
  },
});

export const completeOAuth = internalAction({
  args: { state: v.string(), code: v.optional(v.string()), providerError: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const state = await ctx.runMutation(internal.googleIntelligence.consumeOAuthState, { stateHash: stateHash(args.state) });
    if (!state) throw new ConvexError("The Google authorization request expired or is invalid.");
    if (args.providerError || !args.code) throw new ConvexError("Google authorization was cancelled.");
    const credentials = clientCredentials();
    const payload = await json(await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: args.code, redirect_uri: redirectUri(), client_id: credentials.clientId, client_secret: credentials.clientSecret }),
    }));
    const token = String(payload.access_token ?? "");
    const refreshToken = String(payload.refresh_token ?? "");
    if (!token || !refreshToken) throw new ConvexError("Google did not return the required offline access token.");
    const identity = await json(await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${token}` } }));
    await ctx.runMutation(internal.googleIntelligence.upsertConnection, {
      actorUserId: state.userId,
      providerAccountId: String(identity.sub ?? ""),
      providerEmail: String(identity.email ?? "").toLowerCase(),
      encryptedAccessToken: encryptToken(token),
      encryptedRefreshToken: encryptToken(refreshToken),
      accessTokenExpiresAt: new Date(Date.now() + Number(payload.expires_in ?? 3600) * 1000).toISOString(),
      scopes: String(payload.scope ?? "").split(/\s+/).filter(Boolean),
    });
    const redirect = new URL("/lead-intelligence/google-analytics", appUrl());
    redirect.searchParams.set("status", "connected");
    return { redirectUrl: redirect.toString() };
  },
});

export const discoverSources = action({
  args: {},
  handler: async (ctx) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const connection = await ctx.runQuery(internal.googleIntelligence.getConnectionForAction, { actorUserId, requireAdmin: true });
    if (!connection) throw new ConvexError("Connect Google first.");
    const token = await accessToken(ctx, connection);
    const [analytics, ads] = await Promise.all([
      json(await fetch("https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200", { headers: googleHeaders(token) })),
      json(
        await fetch("https://googleads.googleapis.com/v25/customers:listAccessibleCustomers", {
          headers: googleHeaders(token),
        }),
        "google_ads",
      ),
    ]);
    const analyticsSources = summarizeAnalyticsSources(analytics.accountSummaries ?? []);
    const customers = await Promise.all(
      (ads.resourceNames ?? []).slice(0, 50).map(async (name: string) => {
        const id = name.replace(/^customers\//, "");
        try {
          const detail = await adsSearch(
            token,
            id,
            "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1",
          );
          const customer = detail.results?.[0]?.customer ?? {};
          return {
            id,
            name: String(customer.descriptiveName ?? `Google Ads ${id}`),
            currencyCode: String(customer.currencyCode ?? ""),
            timeZone: String(customer.timeZone ?? ""),
          };
        } catch {
          return { id, name: `Google Ads ${id}`, currencyCode: "", timeZone: "" };
        }
      }),
    );
    return {
      properties: analyticsSources.properties,
      customers,
      analyticsAccountCount: analyticsSources.accountCount,
    };
  },
});

export const getReport = action({
  args: {
    report: v.union(...googleIntelligenceReports.map((item) => v.literal(item))),
    startDate: v.string(),
    endDate: v.string(),
    forceRefresh: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Json> => {
    validateIntelligenceDateRange(args.startDate, args.endDate);
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const connection = (await ctx.runQuery(internal.googleIntelligence.getConnectionForAction, { actorUserId, requireAdmin: args.forceRefresh ?? false })) as Connection | null;
    if (!connection) throw new ConvexError("Lead Intelligence has not been connected.");
    if (args.forceRefresh) {
      await ctx.runMutation(internal.googleIntelligence.recordForceRefresh, {
        actorUserId,
        reportKey: args.report,
      });
    }
    const cacheKey: string = createHash("sha256").update(JSON.stringify([args.report, args.startDate, args.endDate, connection.selectedGaPropertyId, connection.selectedAdsCustomerId, connection.brandTerms])).digest("base64url");
    const now = new Date().toISOString();
    const cached = (await ctx.runQuery(internal.googleIntelligence.getCache, { cacheKey })) as Doc<"google_intelligence_cache"> | null;
    if (!args.forceRefresh && cached?.payload && cached.expiresAt > now) return { ...cached.payload, generatedAt: cached.generatedAt, stale: false };
    const claimed = await ctx.runMutation(internal.googleIntelligence.claimCacheRefresh, { cacheKey, reportKey: args.report, now });
    if (!claimed && cached?.payload) return { ...cached.payload, generatedAt: cached.generatedAt, stale: cached.expiresAt <= now };
    try {
      const token = await accessToken(ctx, connection);
      const payload = await buildReport(args.report, token, connection, args.startDate, args.endDate);
      const generatedAt = new Date().toISOString();
      await ctx.runMutation(internal.googleIntelligence.storeCache, { cacheKey, reportKey: args.report, payload, generatedAt });
      return { ...payload, generatedAt, stale: false };
    } catch (error) {
      if (error instanceof ConvexError && isGoogleAdsProjectAccessErrorData(error.data)) {
        throw error;
      }
      if (cached?.payload && cached.staleUntil > now) return { ...cached.payload, generatedAt: cached.generatedAt, stale: true, warning: "Google is temporarily unavailable. Showing the latest cached report." };
      throw error;
    }
  },
});

// Google Ads lead forms → bucket Leads (googleLeadForms.ts). Runs every 10 minutes from crons.ts.
type LeadFormSyncResult =
  | { ran: false; reason: string }
  | { ran: true; fetched: number; created: number; duplicates: number; skipped: number; since: string; sample?: LeadFormSubmission[] };

async function runLeadFormSync(ctx: ActionCtx, dryRun: boolean): Promise<LeadFormSyncResult> {
  const context = await ctx.runQuery(internal.googleLeadForms.getSyncContext, {});
  if (!context.ready) return { ran: false, reason: context.reason };
  const connection = context.connection as Connection;
  const since = nextSyncSince(context.latestSubmittedAt, new Date());
  try {
    const token = await accessToken(ctx, connection);
    const rows: Json[] = (await adsSearch(token, context.customerId, leadFormSubmissionQuery(since))).results ?? [];
    const campaigns = [...new Set(rows.map((row) => String(row.leadFormSubmissionData?.campaign ?? "")).filter(Boolean))];
    const campaignNames = new Map<string, string>();
    if (campaigns.length) {
      const named: Json[] = (await adsSearch(token, context.customerId, campaignNameQuery(campaigns))).results ?? [];
      for (const row of named) campaignNames.set(String(row.campaign?.resourceName ?? ""), String(row.campaign?.name ?? ""));
    }
    const submissions = rows
      .map((row) => mapLeadFormSubmission(row, campaignNames, connection.adsTimeZone || "Africa/Johannesburg"))
      .filter((item): item is LeadFormSubmission => item !== null);
    if (dryRun) {
      return { ran: true, fetched: submissions.length, created: 0, duplicates: 0, skipped: 0, since, sample: submissions.slice(0, 5) };
    }
    const totals = { created: 0, duplicates: 0, skipped: 0 };
    for (let index = 0; index < submissions.length; index += 100) {
      const batch = await ctx.runMutation(internal.googleLeadForms.ingestSubmissions, {
        submissions: submissions.slice(index, index + 100),
      });
      totals.created += batch.created;
      totals.duplicates += batch.duplicates;
      totals.skipped += batch.skipped;
    }
    await ctx.runMutation(internal.googleLeadForms.recordSyncResult, { connectionId: connection._id });
    if (totals.created || totals.duplicates) console.log(`Google lead form sync: ${JSON.stringify(totals)} since ${since}.`);
    return { ran: true, fetched: submissions.length, ...totals, since };
  } catch (error) {
    const message = error instanceof ConvexError
      ? typeof error.data === "string" ? error.data : String(error.data?.message ?? error.message)
      : error instanceof Error ? error.message : String(error);
    console.error(`Google lead form sync failed: ${message}`);
    if (!dryRun) await ctx.runMutation(internal.googleLeadForms.recordSyncResult, { connectionId: connection._id, error: message });
    throw error;
  }
}

export const syncLeadForms = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<LeadFormSyncResult> => runLeadFormSync(ctx, args.dryRun ?? false),
});

/** Administrator "Sync now" from Lead Intelligence settings. */
export const syncLeadFormsNow = action({
  args: {},
  handler: async (ctx): Promise<LeadFormSyncResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    await ctx.runQuery(internal.googleIntelligence.getConnectionForAction, { actorUserId, requireAdmin: true });
    return runLeadFormSync(ctx, false);
  },
});
