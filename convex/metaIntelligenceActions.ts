"use node";

import { getAuthUserId } from "@convex-dev/auth/server";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import {
  isMetaApiAccessBlocked,
  metaActionValue,
  metaApiAccessBlockedMessage,
  metaAuthorizationUrl,
  metaOAuthRedirectUri,
  metaPercentChange,
  metaPreviousPeriod,
  validateMetaDateRange,
} from "./metaIntelligence.lib";
import type { LeadFormSubmission } from "./googleLeadForms.lib";
import {
  mapMetaLead,
  META_LEAD_AD_STATUSES,
  metaLeadFiltering,
  nextMetaSyncSince,
  type MetaAdInfo,
} from "./metaLeadForms.lib";

type Connection = Doc<"meta_intelligence_connections">;
type Json = Record<string, any>;

function requireEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new ConvexError(`${name} is not configured on the Convex deployment.`);
  return value;
}

function graphVersion() {
  return process.env.META_GRAPH_API_VERSION?.trim() || "v26.0";
}

function appUrl() {
  const url = new URL(process.env.META_ADS_APP_URL?.trim() || requireEnv("LEAD_INTELLIGENCE_APP_URL"));
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ConvexError("META_ADS_APP_URL must use HTTPS.");
  }
  return url;
}

function redirectUri() {
  return metaOAuthRedirectUri(
    process.env.META_ADS_OAUTH_CALLBACK_ORIGIN?.trim() ||
      process.env.LEAD_INTELLIGENCE_OAUTH_CALLBACK_ORIGIN?.trim() ||
      requireEnv("CALENDAR_OAUTH_CALLBACK_ORIGIN"),
  );
}

function encryptionKey() {
  const value = Buffer.from(requireEnv("META_ADS_TOKEN_ENCRYPTION_KEY"), "base64");
  if (value.length !== 32) throw new ConvexError("The Meta Ads token encryption key is invalid.");
  return value;
}

function encryptToken(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(value: string) {
  const [iv, tag, encrypted] = value.split(".");
  if (!iv || !tag || !encrypted) throw new ConvexError("Stored Meta Ads token is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

function stateHash(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

async function parseJson(response: Response) {
  const text = await response.text();
  let body: Json = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { error: { message: text.slice(0, 500) } };
  }
  if (!response.ok || body.error) {
    const message = String(body.error?.error_user_msg ?? body.error?.message ?? `Meta returned HTTP ${response.status}.`);
    const error = new ConvexError(message.replace(/[\r\n]+/g, " ").slice(0, 500)) as ConvexError<string> & {
      metaCode?: number;
      metaSubcode?: number;
      metaTraceId?: string;
      metaTransient?: boolean;
    };
    error.metaCode = Number(body.error?.code ?? 0);
    error.metaSubcode = Number(body.error?.error_subcode ?? 0);
    error.metaTraceId = body.error?.fbtrace_id ? String(body.error.fbtrace_id) : undefined;
    error.metaTransient = Boolean(body.error?.is_transient);
    throw error;
  }
  return body;
}

function metaErrorDetails(error: unknown) {
  const value = error as {
    data?: unknown;
    message?: string;
    metaCode?: number;
    metaSubcode?: number;
    metaTraceId?: string;
    metaTransient?: boolean;
  };
  return {
    code: value.metaCode,
    subcode: value.metaSubcode,
    traceId: value.metaTraceId,
    transient: value.metaTransient,
    message: typeof value.data === "string" ? value.data : value.message,
  };
}

function accessBlockedError(error: unknown) {
  return new ConvexError(metaApiAccessBlockedMessage(metaErrorDetails(error).traceId));
}

async function accessToken(ctx: ActionCtx, connection: Connection) {
  if (connection.status === "reauthorization_required" || Date.parse(connection.accessTokenExpiresAt) <= Date.now() + 60_000) {
    if (connection.status !== "reauthorization_required") {
      await ctx.runMutation(internal.metaIntelligence.markReauthorizationRequired, {
        connectionId: connection._id,
      });
    }
    throw new ConvexError("Reconnect Meta to continue using Meta Ads Intelligence.");
  }
  return decryptToken(connection.encryptedAccessToken);
}

async function graphRequest(pathOrUrl: string, token: string, params: Record<string, string> = {}) {
  const url = pathOrUrl.startsWith("https://")
    ? new URL(pathOrUrl)
    : new URL(`https://graph.facebook.com/${graphVersion()}/${pathOrUrl.replace(/^\//, "")}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set("appsecret_proof", createHmac("sha256", requireEnv("META_ADS_APP_SECRET")).update(token).digest("hex"));
  return parseJson(await fetch(url, { headers: { Authorization: `Bearer ${token}` } }));
}

async function graphRows(path: string, token: string, params: Record<string, string>, maxPages = 10) {
  const rows: Json[] = [];
  let page: Json | null = await graphRequest(path, token, params);
  let pages = 0;
  while (page && pages < maxPages) {
    rows.push(...(Array.isArray(page.data) ? page.data : []));
    const next: string | undefined = page.paging?.next;
    page = next ? await graphRequest(next, token) : null;
    pages += 1;
  }
  return rows;
}

async function safeRows(path: string, token: string, params: Record<string, string>) {
  try {
    return await graphRows(path, token, params);
  } catch {
    return [];
  }
}

function timeRange(startDate: string, endDate: string) {
  return JSON.stringify({ since: startDate, until: endDate });
}

function metrics(row: Json = {}) {
  return {
    impressions: Number(row.impressions ?? 0),
    reach: Number(row.reach ?? 0),
    spend: Number(row.spend ?? 0),
    clicks: Number(row.clicks ?? 0),
    engagements: metaActionValue(row.actions, "post_engagement"),
    ctr: Number(row.ctr ?? 0),
    cpc: Number(row.cpc ?? 0),
    cpm: Number(row.cpm ?? 0),
    frequency: Number(row.frequency ?? 0),
  };
}

const insightFields = "impressions,reach,spend,clicks,ctr,cpc,cpm,frequency,actions";

async function buildDashboard(token: string, connection: Connection, startDate: string, endDate: string) {
  const accountId = `act_${connection.selectedAdAccountId}`;
  const previous = metaPreviousPeriod(startDate, endDate);
  const base = { fields: insightFields, level: "account" };
  const adFields = [
    "id",
    "name",
    "effective_status",
    "created_time",
    "campaign{id,name}",
    `insights.time_range(${timeRange(startDate, endDate)}){${insightFields}}`,
  ].join(",");
  const [currentRows, previousRows, dailyRows, ads, audienceRows, placementRows, countryRows, regionRows] = await Promise.all([
    graphRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), limit: "10" }, 1),
    graphRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(previous.startDate, previous.endDate), limit: "10" }, 1),
    graphRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), time_increment: "1", limit: "500" }),
    graphRows(`${accountId}/ads`, token, { fields: adFields, limit: "100" }),
    safeRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), breakdowns: "age,gender", limit: "500" }),
    safeRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), breakdowns: "publisher_platform,platform_position", limit: "500" }),
    safeRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), breakdowns: "country", limit: "500" }),
    safeRows(`${accountId}/insights`, token, { ...base, time_range: timeRange(startDate, endDate), breakdowns: "region", limit: "500" }),
  ]);
  const current = metrics(currentRows[0]);
  const prior = metrics(previousRows[0]);
  const kpis = [
    ["Views", current.impressions, prior.impressions, "number"],
    ["Viewers", current.reach, prior.reach, "number"],
    ["Money spent", current.spend, prior.spend, "currency"],
    ["Post engagements", current.engagements, prior.engagements, "number"],
    ["Clicks", current.clicks, prior.clicks, "number"],
    ["CTR", current.ctr / 100, prior.ctr / 100, "percent"],
  ] as const;
  const recentAds = ads
    .sort((a, b) => String(b.created_time ?? "").localeCompare(String(a.created_time ?? "")))
    .slice(0, 10)
    .map((ad) => {
      const insight = metrics(ad.insights?.data?.[0]);
      return {
        id: String(ad.id ?? ""),
        name: String(ad.name ?? "Unnamed ad"),
        campaign: String(ad.campaign?.name ?? "—"),
        status: String(ad.effective_status ?? "UNKNOWN").replaceAll("_", " "),
        createdAt: String(ad.created_time ?? ""),
        ...insight,
      };
    });
  return {
    generatedAt: new Date().toISOString(),
    stale: false,
    notice: "Meta reports aggregate advertising activity. Individual viewer identities are not available.",
    kpis: kpis.map(([label, value, before, format]) => ({ label, value, format, change: metaPercentChange(value, before) })),
    series: dailyRows.map((row) => ({ label: String(row.date_start ?? ""), ...metrics(row) })),
    recentAds,
    audience: audienceRows.map((row) => ({ label: `${row.age ?? "Unknown"} · ${row.gender ?? "Unknown"}`, ...metrics(row) })),
    placements: placementRows.map((row) => ({ label: `${row.publisher_platform ?? "Unknown"} · ${row.platform_position ?? "Unknown"}`.replaceAll("_", " "), ...metrics(row) })),
    countries: countryRows.map((row) => ({ label: String(row.country ?? "Unknown"), ...metrics(row) })),
    regions: regionRows.map((row) => ({ label: String(row.region ?? "Unknown"), ...metrics(row) })),
  };
}

export const beginOAuth = action({
  args: {},
  handler: async (ctx) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const state = `meta-intelligence.${randomBytes(32).toString("base64url")}`;
    await ctx.runMutation(internal.metaIntelligence.storeOAuthState, {
      actorUserId,
      stateHash: stateHash(state),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    return {
      authorizationUrl: metaAuthorizationUrl({
        appId: requireEnv("META_ADS_APP_ID"),
        redirectUri: redirectUri(),
        state,
        graphVersion: graphVersion(),
      }),
    };
  },
});

export const completeOAuth = internalAction({
  args: { state: v.string(), code: v.optional(v.string()), providerError: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const state = await ctx.runMutation(internal.metaIntelligence.consumeOAuthState, { stateHash: stateHash(args.state) });
    if (!state) throw new ConvexError("The Meta authorization request expired or is invalid.");
    if (args.providerError || !args.code) throw new ConvexError("Meta authorization was cancelled.");
    const appId = requireEnv("META_ADS_APP_ID");
    const appSecret = requireEnv("META_ADS_APP_SECRET");
    const short = await parseJson(await fetch(`https://graph.facebook.com/${graphVersion()}/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: appSecret, redirect_uri: redirectUri(), code: args.code })}`));
    const shortToken = String(short.access_token ?? "");
    if (!shortToken) throw new ConvexError("Meta did not return an access token.");
    const long = await parseJson(await fetch(`https://graph.facebook.com/${graphVersion()}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: shortToken })}`));
    const token = String(long.access_token ?? shortToken);
    const debug = await parseJson(await fetch(`https://graph.facebook.com/${graphVersion()}/debug_token?${new URLSearchParams({ input_token: token, access_token: `${appId}|${appSecret}` })}`));
    const identity = await graphRequest("me", token, { fields: "id,name" });
    const expiresAtSeconds = Number(debug.data?.expires_at ?? 0);
    await ctx.runMutation(internal.metaIntelligence.upsertConnection, {
      actorUserId: state.userId,
      providerAccountId: String(identity.id ?? ""),
      providerDisplayName: String(identity.name ?? "Meta account"),
      encryptedAccessToken: encryptToken(token),
      accessTokenExpiresAt: expiresAtSeconds > 0 ? new Date(expiresAtSeconds * 1000).toISOString() : new Date(Date.now() + Number(long.expires_in ?? 5_184_000) * 1000).toISOString(),
      scopes: Array.isArray(debug.data?.scopes) ? debug.data.scopes.map(String) : ["ads_read"],
    });
    const redirect = new URL("/lead-intelligence/meta-ads", appUrl());
    redirect.searchParams.set("status", "connected");
    return { redirectUrl: redirect.toString() };
  },
});

export const discoverAdAccounts = action({
  args: {},
  handler: async (ctx) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const connection = await ctx.runQuery(internal.metaIntelligence.getConnectionForAction, { actorUserId, requireAdmin: true });
    if (!connection) throw new ConvexError("Connect Meta first.");
    const token = await accessToken(ctx, connection);
    let rows;
    try {
      rows = await graphRows("me/adaccounts", token, { fields: "id,account_id,name,business_name,currency,timezone_name,account_status", limit: "100" });
    } catch (error) {
      if (isMetaApiAccessBlocked(metaErrorDetails(error))) {
        await ctx.runMutation(internal.metaIntelligence.markAccessBlocked, {
          connectionId: connection._id,
        });
        throw accessBlockedError(error);
      }
      throw error;
    }
    return {
      accounts: rows.map((row) => ({
        id: String(row.account_id ?? row.id ?? "").replace(/^act_/, ""),
        name: String(row.name ?? row.business_name ?? "Meta ad account"),
        businessName: String(row.business_name ?? ""),
        currencyCode: String(row.currency ?? ""),
        timeZone: String(row.timezone_name ?? ""),
        active: Number(row.account_status ?? 1) === 1,
      })),
    };
  },
});

export const getDashboard = action({
  args: { startDate: v.string(), endDate: v.string(), forceRefresh: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<Json> => {
    validateMetaDateRange(args.startDate, args.endDate);
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const connection = (await ctx.runQuery(internal.metaIntelligence.getConnectionForAction, { actorUserId, requireAdmin: args.forceRefresh ?? false })) as Connection | null;
    if (!connection?.selectedAdAccountId) throw new ConvexError("An administrator must connect Meta and select an ad account.");
    if (args.forceRefresh) await ctx.runMutation(internal.metaIntelligence.recordForceRefresh, { actorUserId });
    const cacheKey = createHash("sha256").update(JSON.stringify([args.startDate, args.endDate, connection.selectedAdAccountId])).digest("base64url");
    const now = new Date().toISOString();
    const cached = (await ctx.runQuery(internal.metaIntelligence.getCache, { cacheKey })) as Doc<"meta_intelligence_cache"> | null;
    if (!args.forceRefresh && cached?.payload && cached.expiresAt > now) return { ...cached.payload, generatedAt: cached.generatedAt, stale: false };
    const claimed = await ctx.runMutation(internal.metaIntelligence.claimCacheRefresh, { cacheKey, now });
    if (!claimed && cached?.payload) return { ...cached.payload, generatedAt: cached.generatedAt, stale: cached.expiresAt <= now };
    try {
      const payload = await buildDashboard(await accessToken(ctx, connection), connection, args.startDate, args.endDate);
      await ctx.runMutation(internal.metaIntelligence.storeCache, { cacheKey, payload, generatedAt: payload.generatedAt });
      return payload;
    } catch (error) {
      const details = metaErrorDetails(error);
      if (isMetaApiAccessBlocked(details)) {
        await ctx.runMutation(internal.metaIntelligence.markAccessBlocked, {
          connectionId: connection._id,
        });
        throw accessBlockedError(error);
      }
      if (details.code === 190) {
        await ctx.runMutation(internal.metaIntelligence.markReauthorizationRequired, { connectionId: connection._id });
      }
      if (cached?.payload && cached.staleUntil > now) return { ...cached.payload, generatedAt: cached.generatedAt, stale: true, warning: "Meta is temporarily unavailable. Showing the latest cached report." };
      throw error;
    }
  },
});

// Meta lead ad forms → bucket Leads (metaLeadForms.ts). Runs every 10 minutes from crons.ts.
type MetaLeadFormSyncResult =
  | { ran: false; reason: string }
  | { ran: true; ads: number; fetched: number; created: number; duplicates: number; skipped: number; since: string; sample?: LeadFormSubmission[] };

const LEAD_FETCH_CONCURRENCY = 5;

const LEAD_FIELDS = "id,created_time,ad_id,ad_name,campaign_id,campaign_name,form_id,field_data";

async function fetchAdLeads(token: string, ads: MetaAdInfo[], sinceUnix: number, timeZone: string) {
  const submissions: LeadFormSubmission[] = [];
  const seen = new Set<string>();
  // Each lead form these ads use, with an ad to name its campaign by.
  const forms = new Map<string, MetaAdInfo>();
  const failures: unknown[] = [];
  const add = (row: Json, ad: MetaAdInfo) => {
    const mapped = mapMetaLead(row, ad, timeZone);
    if (mapped && !seen.has(mapped.submissionId)) {
      seen.add(mapped.submissionId);
      submissions.push(mapped);
    }
  };
  for (let index = 0; index < ads.length; index += LEAD_FETCH_CONCURRENCY) {
    const batch = ads.slice(index, index + LEAD_FETCH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map((ad) =>
        graphRows(`${ad.id}/leads`, token, { fields: LEAD_FIELDS, filtering: metaLeadFiltering(sinceUnix), limit: "100" }, 20),
      ),
    );
    results.forEach((result, position) => {
      if (result.status === "rejected") {
        failures.push(result.reason);
        return;
      }
      for (const row of result.value) {
        add(row, batch[position]);
        const formId = String(row.form_id ?? "");
        if (formId && !forms.has(formId)) forms.set(formId, batch[position]);
      }
    });
  }
  // One ad failing (e.g. a deleted form) should not stop the rest; every ad failing means no access.
  if (failures.length && failures.length === ads.length) throw failures[0];
  if (failures.length) console.warn(`Meta lead form sync: ${failures.length} of ${ads.length} ads could not be read.`);

  // Meta does not tie every lead to an ad (e.g. a submission on the form itself), and /{ad}/leads
  // never returns those. Reading each form's leads picks them up; the ad ones are already seen.
  let formFailures = 0;
  for (const [formId, ad] of forms) {
    try {
      const rows = await graphRows(`${formId}/leads`, token, { fields: LEAD_FIELDS, filtering: metaLeadFiltering(sinceUnix), limit: "100" }, 20);
      for (const row of rows) add(row, ad);
    } catch {
      formFailures += 1;
    }
  }
  if (formFailures) console.warn(`Meta lead form sync: ${formFailures} of ${forms.size} lead forms could not be read.`);
  return submissions;
}

async function runMetaLeadFormSync(ctx: ActionCtx, dryRun: boolean): Promise<MetaLeadFormSyncResult> {
  const context = await ctx.runQuery(internal.metaLeadForms.getSyncContext, {});
  if (!context.ready) return { ran: false, reason: context.reason };
  const connection = context.connection as Connection;
  const sinceUnix = nextMetaSyncSince(context.latestSubmittedAt, new Date());
  const since = new Date(sinceUnix * 1000).toISOString();
  try {
    const token = await accessToken(ctx, connection);
    const adRows = await graphRows(`act_${context.adAccountId}/ads`, token, {
      fields: "id,name,campaign{name}",
      effective_status: JSON.stringify(META_LEAD_AD_STATUSES),
      limit: "100",
    });
    const ads: MetaAdInfo[] = adRows
      .map((row) => ({ id: String(row.id ?? ""), name: String(row.name ?? ""), campaignName: String(row.campaign?.name ?? "") }))
      .filter((ad) => ad.id);
    const submissions = ads.length ? await fetchAdLeads(token, ads, sinceUnix, connection.timeZone || "Africa/Johannesburg") : [];
    if (dryRun) {
      return { ran: true, ads: ads.length, fetched: submissions.length, created: 0, duplicates: 0, skipped: 0, since, sample: submissions.slice(0, 5) };
    }
    const totals = { created: 0, duplicates: 0, skipped: 0 };
    for (let index = 0; index < submissions.length; index += 100) {
      const batch = await ctx.runMutation(internal.metaLeadForms.ingestSubmissions, {
        submissions: submissions.slice(index, index + 100),
      });
      totals.created += batch.created;
      totals.duplicates += batch.duplicates;
      totals.skipped += batch.skipped;
    }
    await ctx.runMutation(internal.metaLeadForms.recordSyncResult, { connectionId: connection._id });
    if (totals.created || totals.duplicates) console.log(`Meta lead form sync: ${JSON.stringify(totals)} since ${since}.`);
    return { ran: true, ads: ads.length, fetched: submissions.length, ...totals, since };
  } catch (error) {
    const details = metaErrorDetails(error);
    if (isMetaApiAccessBlocked(details)) {
      await ctx.runMutation(internal.metaIntelligence.markAccessBlocked, { connectionId: connection._id });
    } else if (details.code === 190) {
      await ctx.runMutation(internal.metaIntelligence.markReauthorizationRequired, { connectionId: connection._id });
    }
    const message = details.message || String(error);
    console.error(`Meta lead form sync failed: ${message}`);
    if (!dryRun) await ctx.runMutation(internal.metaLeadForms.recordSyncResult, { connectionId: connection._id, error: message });
    throw error;
  }
}

export const syncMetaLeadForms = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<MetaLeadFormSyncResult> => runMetaLeadFormSync(ctx, args.dryRun ?? false),
});

/** Administrator "Sync now" from the Meta Ads Intelligence page. */
export const syncMetaLeadFormsNow = action({
  args: {},
  handler: async (ctx): Promise<MetaLeadFormSyncResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    await ctx.runQuery(internal.metaIntelligence.getConnectionForAction, { actorUserId, requireAdmin: true });
    return runMetaLeadFormSync(ctx, false);
  },
});

// ---- Reports > Meta ads ROI ---------------------------------------------------------------------

/**
 * Spend per ad for the period (admins only), joined with CRM conversions on the Reports page
 * (metaAdReport.lib.ts mergeMetaAdSpend). Cached like the Meta dashboard.
 */
export const getAdSpend = action({
  args: { startDate: v.string(), endDate: v.string() },
  handler: async (ctx, args): Promise<Json> => {
    validateMetaDateRange(args.startDate, args.endDate);
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("You must be signed in.");
    const connection = (await ctx.runQuery(internal.metaIntelligence.getConnectionForAction, {
      actorUserId,
      requireAdmin: true,
    })) as Connection | null;
    if (!connection?.selectedAdAccountId) throw new ConvexError("An administrator must connect Meta and select an ad account.");
    const cacheKey = createHash("sha256")
      .update(JSON.stringify(["adSpend", args.startDate, args.endDate, connection.selectedAdAccountId]))
      .digest("base64url");
    const now = new Date().toISOString();
    const cached = (await ctx.runQuery(internal.metaIntelligence.getCache, { cacheKey })) as Doc<"meta_intelligence_cache"> | null;
    if (cached?.payload && cached.expiresAt > now) return { ...cached.payload, generatedAt: cached.generatedAt, stale: false };
    const claimed = await ctx.runMutation(internal.metaIntelligence.claimCacheRefresh, { cacheKey, now });
    if (!claimed && cached?.payload) return { ...cached.payload, generatedAt: cached.generatedAt, stale: cached.expiresAt <= now };
    try {
      const token = await accessToken(ctx, connection);
      const rows = await graphRows(`act_${connection.selectedAdAccountId}/insights`, token, {
        level: "ad",
        fields: "ad_id,ad_name,campaign_name,spend",
        time_range: timeRange(args.startDate, args.endDate),
        limit: "500",
      });
      const payload = {
        generatedAt: new Date().toISOString(),
        stale: false,
        currency: connection.currencyCode || "ZAR",
        rows: rows
          .map((row) => ({
            adId: String(row.ad_id ?? ""),
            adName: String(row.ad_name ?? ""),
            campaignName: String(row.campaign_name ?? ""),
            spend: Number(row.spend ?? 0) || 0,
          }))
          .filter((row) => row.adId),
      };
      await ctx.runMutation(internal.metaIntelligence.storeCache, { cacheKey, payload, generatedAt: payload.generatedAt });
      return payload;
    } catch (error) {
      const details = metaErrorDetails(error);
      if (isMetaApiAccessBlocked(details)) {
        await ctx.runMutation(internal.metaIntelligence.markAccessBlocked, { connectionId: connection._id });
        throw accessBlockedError(error);
      }
      if (details.code === 190) {
        await ctx.runMutation(internal.metaIntelligence.markReauthorizationRequired, { connectionId: connection._id });
      }
      if (cached?.payload && cached.staleUntil > now) {
        return { ...cached.payload, generatedAt: cached.generatedAt, stale: true, warning: "Meta is temporarily unavailable. Showing the latest saved spend." };
      }
      throw error;
    }
  },
});

/**
 * One-off: fills the exact ad on Meta lead-form submissions recorded before ads were stored
 * (meta_lead_form_submissions.adId), by reading each Meta lead's ad_id/ad_name/campaign.
 *
 *   npx convex run metaIntelligenceActions:backfillSubmissionAds '{"dryRun":true}'
 *   npx convex run metaIntelligenceActions:backfillSubmissionAds '{"dryRun":false}'
 */
export const backfillSubmissionAds = internalAction({
  args: { dryRun: v.boolean() },
  handler: async (ctx, args): Promise<Json> => {
    const context = await ctx.runQuery(internal.metaLeadForms.getSyncContext, {});
    const connection = context.ready ? (context.connection as Connection) : null;
    if (!connection) throw new ConvexError("Meta is not connected.");
    const token = await accessToken(ctx, connection);
    const pending: Array<{ _id: Doc<"meta_lead_form_submissions">["_id"]; submissionId: string }> = await ctx.runQuery(
      internal.metaLeadForms.listSubmissionsWithoutAd,
      {},
    );
    const totals: { pending: number; found: number; noAd: number; failed: number; ads: Record<string, number> } = { pending: pending.length, found: 0, noAd: 0, failed: 0, ads: {} as Record<string, number> };
    const updates: Array<{ id: Doc<"meta_lead_form_submissions">["_id"]; adId: string; adName: string; campaignId: string; campaignName: string }> = [];
    for (let index = 0; index < pending.length; index += LEAD_FETCH_CONCURRENCY) {
      const batch = pending.slice(index, index + LEAD_FETCH_CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map((row) => graphRequest(row.submissionId, token, { fields: "ad_id,ad_name,campaign_id,campaign_name" })),
      );
      results.forEach((result, position) => {
        if (result.status === "rejected") {
          totals.failed += 1;
          return;
        }
        const lead = result.value as Json;
        const adId = String(lead.ad_id ?? "").trim();
        if (!adId) {
          totals.noAd += 1;
          return;
        }
        totals.found += 1;
        const adName = String(lead.ad_name ?? "").trim();
        totals.ads[adName || adId] = (totals.ads[adName || adId] ?? 0) + 1;
        updates.push({
          id: batch[position]._id,
          adId,
          adName,
          campaignId: String(lead.campaign_id ?? "").trim(),
          campaignName: String(lead.campaign_name ?? "").trim(),
        });
      });
    }
    if (!args.dryRun) {
      for (let index = 0; index < updates.length; index += 100) {
        await ctx.runMutation(internal.metaLeadForms.setSubmissionAds, { updates: updates.slice(index, index + 100) });
      }
    }
    console.log(`Meta submission ad backfill${args.dryRun ? " (dry run)" : ""}: ${JSON.stringify(totals)}`);
    // Ad names can hold characters Convex field names cannot (e.g. "–"), so return them as a list.
    return { ...totals, ads: Object.entries(totals.ads).map(([name, leads]) => ({ name, leads })) };
  },
});
