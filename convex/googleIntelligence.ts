import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { isGoogleIntelligenceReady, normalizeBrandTerms } from "./googleIntelligence.lib";
import { appendAdminAuditEvent } from "./adminAudit.lib";

async function activeUser(ctx: QueryCtx | MutationCtx, userId?: Id<"users">) {
  const id = userId ?? (await getAuthUserId(ctx));
  if (!id) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(id);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

async function adminUser(ctx: QueryCtx | MutationCtx, userId?: Id<"users">) {
  const user = await activeUser(ctx, userId);
  if (user.profileKey !== "admin") {
    throw new ConvexError("Only an administrator can manage Lead Intelligence.");
  }
  return user;
}

async function singletonConnection(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("google_intelligence_connections").take(1))[0] ?? null;
}

export const getConnectionSummary = query({
  args: {},
  handler: async (ctx) => {
    const actor = await activeUser(ctx);
    const connection = await singletonConnection(ctx);
    return {
      isAdmin: actor.profileKey === "admin",
      status: connection?.status ?? "disconnected",
      providerEmail: connection?.providerEmail ?? null,
      connectedAt: connection?.connectedAt ?? null,
      gaPropertyId: connection?.selectedGaPropertyId ?? null,
      gaPropertyName: connection?.selectedGaPropertyName ?? null,
      adsCustomerId: connection?.selectedAdsCustomerId ?? null,
      adsCustomerName: connection?.selectedAdsCustomerName ?? null,
      adsCurrencyCode: connection?.adsCurrencyCode ?? null,
      adsTimeZone: connection?.adsTimeZone ?? null,
      brandTerms: connection?.brandTerms ?? [],
      leadFormSyncedAt: connection?.leadFormSyncedAt ?? null,
      leadFormSyncError: connection?.leadFormSyncError ?? null,
      hasGa4: Boolean(connection?.selectedGaPropertyId),
      hasGoogleAds: Boolean(connection?.selectedAdsCustomerId),
      ready: isGoogleIntelligenceReady(
        connection?.status,
        connection?.selectedAdsCustomerId,
      ),
    };
  },
});

export const storeOAuthState = internalMutation({
  args: { actorUserId: v.id("users"), stateHash: v.string(), expiresAt: v.string() },
  handler: async (ctx, args) => {
    await adminUser(ctx, args.actorUserId);
    const expired = await ctx.db
      .query("google_intelligence_oauth_states")
      .withIndex("by_expiresAt", (q) => q.lt("expiresAt", new Date().toISOString()))
      .collect();
    for (const item of expired) await ctx.db.delete(item._id);
    return ctx.db.insert("google_intelligence_oauth_states", {
      userId: args.actorUserId,
      stateHash: args.stateHash,
      expiresAt: args.expiresAt,
      createdAt: new Date().toISOString(),
    });
  },
});

export const consumeOAuthState = internalMutation({
  args: { stateHash: v.string() },
  handler: async (ctx, args) => {
    const state = await ctx.db
      .query("google_intelligence_oauth_states")
      .withIndex("by_stateHash", (q) => q.eq("stateHash", args.stateHash))
      .unique();
    if (!state) return null;
    await ctx.db.delete(state._id);
    if (state.expiresAt <= new Date().toISOString()) return null;
    await adminUser(ctx, state.userId);
    return { userId: state.userId };
  },
});

export const upsertConnection = internalMutation({
  args: {
    actorUserId: v.id("users"),
    providerAccountId: v.string(),
    providerEmail: v.string(),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx, args.actorUserId);
    const existing = await singletonConnection(ctx);
    const now = new Date().toISOString();
    const workspace = (await ctx.db.query("workspace_settings").take(1))[0];
    let hostname = "";
    try {
      hostname = workspace?.website
        ? new URL(
            /^https?:\/\//i.test(workspace.website) ? workspace.website : `https://${workspace.website}`,
          ).hostname.replace(/^www\./, "")
        : "";
    } catch {
      hostname = "";
    }
    const values = {
      connectedByUserId: args.actorUserId,
      providerAccountId: args.providerAccountId,
      providerEmail: args.providerEmail,
      encryptedAccessToken: args.encryptedAccessToken,
      encryptedRefreshToken: args.encryptedRefreshToken,
      accessTokenExpiresAt: args.accessTokenExpiresAt,
      scopes: args.scopes,
      status: "configuration_required" as const,
      brandTerms:
        existing?.brandTerms ?? normalizeBrandTerms([workspace?.companyName ?? "", hostname]),
      updatedAt: now,
    };
    let id;
    if (existing) {
      await ctx.db.patch(existing._id, values);
      id = existing._id;
    } else {
      id = await ctx.db.insert("google_intelligence_connections", {
        ...values,
        connectedAt: now,
      });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.connected",
      aggregateType: "lead_intelligence",
      aggregateId: String(id),
      detail: `${actor.fullName} connected Google Lead Intelligence.`,
      data: { providerEmail: args.providerEmail },
    });
    return id;
  },
});

export const getConnectionForAction = internalQuery({
  args: { actorUserId: v.id("users"), requireAdmin: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    if (args.requireAdmin) await adminUser(ctx, args.actorUserId);
    else await activeUser(ctx, args.actorUserId);
    return singletonConnection(ctx);
  },
});

export const updateTokens = internalMutation({
  args: {
    connectionId: v.id("google_intelligence_connections"),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.optional(v.string()),
    accessTokenExpiresAt: v.string(),
  },
  handler: async (ctx, args) => {
    const connection = await ctx.db.get(args.connectionId);
    if (!connection) throw new ConvexError("Lead Intelligence connection was not found.");
    await ctx.db.patch(connection._id, {
      encryptedAccessToken: args.encryptedAccessToken,
      ...(args.encryptedRefreshToken ? { encryptedRefreshToken: args.encryptedRefreshToken } : {}),
      accessTokenExpiresAt: args.accessTokenExpiresAt,
      status:
        connection.selectedAdsCustomerId
          ? "connected"
          : "configuration_required",
      updatedAt: new Date().toISOString(),
    });
  },
});

export const markReauthorizationRequired = internalMutation({
  args: { connectionId: v.id("google_intelligence_connections") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.connectionId)) {
      await ctx.db.patch(args.connectionId, {
        status: "reauthorization_required",
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

export const saveConfiguration = mutation({
  args: {
    gaPropertyId: v.optional(v.string()),
    gaPropertyName: v.optional(v.string()),
    adsCustomerId: v.string(),
    adsCustomerName: v.string(),
    adsCurrencyCode: v.optional(v.string()),
    adsTimeZone: v.optional(v.string()),
    brandTerms: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx);
    const connection = await singletonConnection(ctx);
    if (!connection) throw new ConvexError("Connect Google before choosing data sources.");
    const gaPropertyId = args.gaPropertyId?.replace(/^properties\//, "").trim() || undefined;
    const adsCustomerId = args.adsCustomerId.replace(/\D/g, "");
    if (!adsCustomerId) throw new ConvexError("A Google Ads customer is required.");
    await ctx.db.patch(connection._id, {
      selectedGaPropertyId: gaPropertyId,
      selectedGaPropertyName: gaPropertyId
        ? args.gaPropertyName?.trim() || `Property ${gaPropertyId}`
        : undefined,
      selectedAdsCustomerId: adsCustomerId,
      selectedAdsCustomerName: args.adsCustomerName.trim() || `Customer ${adsCustomerId}`,
      adsCurrencyCode: args.adsCurrencyCode?.trim(),
      adsTimeZone: args.adsTimeZone?.trim(),
      brandTerms: normalizeBrandTerms(args.brandTerms),
      status: "connected",
      updatedAt: new Date().toISOString(),
    });
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.configured",
      aggregateType: "lead_intelligence",
      aggregateId: String(connection._id),
      detail: `${actor.fullName} configured Lead Intelligence data sources.`,
      data: {
        gaPropertyId: gaPropertyId ?? null,
        adsCustomerId,
        brandTermCount: normalizeBrandTerms(args.brandTerms).length,
      },
    });
    return { saved: true };
  },
});

export const disconnect = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await adminUser(ctx);
    const connection = await singletonConnection(ctx);
    if (connection) {
      await appendAdminAuditEvent(ctx, {
        occurredAt: new Date().toISOString(),
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "lead_intelligence.disconnected",
        aggregateType: "lead_intelligence",
        aggregateId: String(connection._id),
        detail: `${actor.fullName} disconnected Google Lead Intelligence.`,
      });
      await ctx.db.delete(connection._id);
    }
    const cached = await ctx.db.query("google_intelligence_cache").collect();
    for (const item of cached) await ctx.db.delete(item._id);
    return { disconnected: Boolean(connection) };
  },
});

export const recordForceRefresh = internalMutation({
  args: { actorUserId: v.id("users"), reportKey: v.string() },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx, args.actorUserId);
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.refreshed",
      aggregateType: "lead_intelligence",
      aggregateId: "workspace",
      detail: `${actor.fullName} force-refreshed the ${args.reportKey} Lead Intelligence report.`,
      data: { reportKey: args.reportKey },
    });
  },
});

export const getCache = internalQuery({
  args: { cacheKey: v.string() },
  handler: async (ctx, args) =>
    ctx.db
      .query("google_intelligence_cache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey))
      .unique(),
});

export const claimCacheRefresh = internalMutation({
  args: { cacheKey: v.string(), reportKey: v.string(), now: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("google_intelligence_cache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey))
      .unique();
    if (existing?.refreshingUntil && existing.refreshingUntil > args.now) return false;
    const refreshingUntil = new Date(Date.parse(args.now) + 30_000).toISOString();
    if (existing) await ctx.db.patch(existing._id, { refreshingUntil, updatedAt: args.now });
    else {
      await ctx.db.insert("google_intelligence_cache", {
        cacheKey: args.cacheKey,
        reportKey: args.reportKey,
        payload: null,
        generatedAt: "",
        expiresAt: "",
        staleUntil: "",
        refreshingUntil,
        updatedAt: args.now,
      });
    }
    return true;
  },
});

export const storeCache = internalMutation({
  args: { cacheKey: v.string(), reportKey: v.string(), payload: v.any(), generatedAt: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("google_intelligence_cache")
      .withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey))
      .unique();
    const values = {
      reportKey: args.reportKey,
      payload: args.payload,
      generatedAt: args.generatedAt,
      expiresAt: new Date(Date.parse(args.generatedAt) + 15 * 60_000).toISOString(),
      staleUntil: new Date(Date.parse(args.generatedAt) + 24 * 60 * 60_000).toISOString(),
      refreshingUntil: undefined,
      updatedAt: args.generatedAt,
    };
    if (existing) await ctx.db.patch(existing._id, values);
    else await ctx.db.insert("google_intelligence_cache", { cacheKey: args.cacheKey, ...values });
  },
});
