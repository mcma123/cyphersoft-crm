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
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { canReadMetaLeads } from "./metaLeadForms.lib";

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
    throw new ConvexError("Only an administrator can manage Meta Ads Intelligence.");
  }
  return user;
}

async function singletonConnection(ctx: QueryCtx | MutationCtx) {
  return (await ctx.db.query("meta_intelligence_connections").take(1))[0] ?? null;
}

export const getConnectionSummary = query({
  args: {},
  handler: async (ctx) => {
    const actor = await activeUser(ctx);
    const connection = await singletonConnection(ctx);
    return {
      isAdmin: actor.profileKey === "admin",
      status: connection?.status ?? "disconnected",
      providerDisplayName: connection?.providerDisplayName ?? null,
      connectedAt: connection?.connectedAt ?? null,
      adAccountId: connection?.selectedAdAccountId ?? null,
      adAccountName: connection?.selectedAdAccountName ?? null,
      currencyCode: connection?.currencyCode ?? null,
      timeZone: connection?.timeZone ?? null,
      ready: Boolean(connection?.status === "connected" && connection.selectedAdAccountId),
      leadFormsAllowed: canReadMetaLeads(connection?.scopes),
      leadFormSyncedAt: connection?.leadFormSyncedAt ?? null,
      leadFormSyncError: connection?.leadFormSyncError ?? null,
    };
  },
});

export const storeOAuthState = internalMutation({
  args: { actorUserId: v.id("users"), stateHash: v.string(), expiresAt: v.string() },
  handler: async (ctx, args) => {
    await adminUser(ctx, args.actorUserId);
    const expired = await ctx.db
      .query("meta_intelligence_oauth_states")
      .withIndex("by_expiresAt", (q) => q.lt("expiresAt", new Date().toISOString()))
      .collect();
    for (const item of expired) await ctx.db.delete(item._id);
    return ctx.db.insert("meta_intelligence_oauth_states", {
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
      .query("meta_intelligence_oauth_states")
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
    providerDisplayName: v.string(),
    encryptedAccessToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx, args.actorUserId);
    const existing = await singletonConnection(ctx);
    const now = new Date().toISOString();
    const values = {
      connectedByUserId: args.actorUserId,
      providerAccountId: args.providerAccountId,
      providerDisplayName: args.providerDisplayName,
      encryptedAccessToken: args.encryptedAccessToken,
      accessTokenExpiresAt: args.accessTokenExpiresAt,
      scopes: args.scopes,
      status: "configuration_required" as const,
      updatedAt: now,
    };
    let id;
    if (existing) {
      await ctx.db.patch(existing._id, values);
      id = existing._id;
    } else {
      id = await ctx.db.insert("meta_intelligence_connections", { ...values, connectedAt: now });
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.connected",
      aggregateType: "lead_intelligence",
      aggregateId: String(id),
      detail: `${actor.fullName} connected Meta Ads Intelligence.`,
      data: { providerAccountId: args.providerAccountId },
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

export const markReauthorizationRequired = internalMutation({
  args: { connectionId: v.id("meta_intelligence_connections") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.connectionId)) {
      await ctx.db.patch(args.connectionId, {
        status: "reauthorization_required",
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

export const markAccessBlocked = internalMutation({
  args: { connectionId: v.id("meta_intelligence_connections") },
  handler: async (ctx, args) => {
    if (await ctx.db.get(args.connectionId)) {
      await ctx.db.patch(args.connectionId, {
        status: "access_blocked",
        updatedAt: new Date().toISOString(),
      });
    }
  },
});

export const saveConfiguration = mutation({
  args: {
    adAccountId: v.string(),
    adAccountName: v.string(),
    currencyCode: v.optional(v.string()),
    timeZone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx);
    const connection = await singletonConnection(ctx);
    if (!connection) throw new ConvexError("Connect Meta before choosing an ad account.");
    const adAccountId = args.adAccountId.replace(/^act_/, "").replace(/\D/g, "");
    if (!adAccountId) throw new ConvexError("A Meta ad account is required.");
    await ctx.db.patch(connection._id, {
      selectedAdAccountId: adAccountId,
      selectedAdAccountName: args.adAccountName.trim() || `Meta Ads ${adAccountId}`,
      currencyCode: args.currencyCode?.trim(),
      timeZone: args.timeZone?.trim(),
      status: "connected",
      updatedAt: new Date().toISOString(),
    });
    const cached = await ctx.db.query("meta_intelligence_cache").collect();
    for (const item of cached) await ctx.db.delete(item._id);
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.configured",
      aggregateType: "lead_intelligence",
      aggregateId: String(connection._id),
      detail: `${actor.fullName} configured the Meta Ads Intelligence account.`,
      data: { adAccountId },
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
        detail: `${actor.fullName} disconnected Meta Ads Intelligence.`,
      });
      await ctx.db.delete(connection._id);
    }
    const cached = await ctx.db.query("meta_intelligence_cache").collect();
    for (const item of cached) await ctx.db.delete(item._id);
    return { disconnected: Boolean(connection) };
  },
});

export const recordForceRefresh = internalMutation({
  args: { actorUserId: v.id("users") },
  handler: async (ctx, args) => {
    const actor = await adminUser(ctx, args.actorUserId);
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "lead_intelligence.refreshed",
      aggregateType: "lead_intelligence",
      aggregateId: "meta-workspace",
      detail: `${actor.fullName} force-refreshed Meta Ads Intelligence.`,
      data: { provider: "meta" },
    });
  },
});

export const getCache = internalQuery({
  args: { cacheKey: v.string() },
  handler: async (ctx, args) =>
    ctx.db.query("meta_intelligence_cache").withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey)).unique(),
});

export const claimCacheRefresh = internalMutation({
  args: { cacheKey: v.string(), now: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("meta_intelligence_cache").withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey)).unique();
    if (existing?.refreshingUntil && existing.refreshingUntil > args.now) return false;
    const refreshingUntil = new Date(Date.parse(args.now) + 30_000).toISOString();
    if (existing) await ctx.db.patch(existing._id, { refreshingUntil, updatedAt: args.now });
    else await ctx.db.insert("meta_intelligence_cache", { cacheKey: args.cacheKey, reportKey: "dashboard", payload: null, generatedAt: "", expiresAt: "", staleUntil: "", refreshingUntil, updatedAt: args.now });
    return true;
  },
});

export const storeCache = internalMutation({
  args: { cacheKey: v.string(), payload: v.any(), generatedAt: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("meta_intelligence_cache").withIndex("by_cacheKey", (q) => q.eq("cacheKey", args.cacheKey)).unique();
    const values = {
      reportKey: "dashboard",
      payload: args.payload,
      generatedAt: args.generatedAt,
      expiresAt: new Date(Date.parse(args.generatedAt) + 15 * 60_000).toISOString(),
      staleUntil: new Date(Date.parse(args.generatedAt) + 24 * 60 * 60_000).toISOString(),
      refreshingUntil: undefined,
      updatedAt: args.generatedAt,
    };
    if (existing) await ctx.db.patch(existing._id, values);
    else await ctx.db.insert("meta_intelligence_cache", { cacheKey: args.cacheKey, ...values });
  },
});
