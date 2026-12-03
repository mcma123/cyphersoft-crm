import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalMutation, internalQuery, query } from "../_generated/server";
import { RATE_LIMIT_MESSAGE, assistantRateLimiter } from "./rateLimits";
import { requireActiveUserById, requireAssistantUser } from "./settings";
import { toolCapableModels, type OpenRouterModel } from "./settings.lib";

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
/** The cached list is refreshed by anyone opening the picker once it is older than this. */
const CATALOG_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const vModel = v.object({
  id: v.string(),
  name: v.string(),
  contextLength: v.number(),
  inputPricePerMillion: v.union(v.number(), v.null()),
  outputPricePerMillion: v.union(v.number(), v.null()),
});

/** Cached OpenRouter models that can call tools, for the searchable model picker. */
export const listModels = query({
  args: {},
  handler: async (ctx) => {
    await requireAssistantUser(ctx);
    const catalog = await ctx.db.query("ai_model_catalog").first();
    const fetchedAt = catalog?.fetchedAt ?? null;
    const stale = !fetchedAt || Date.now() - Date.parse(fetchedAt) > CATALOG_MAX_AGE_MS;
    return { models: catalog?.models ?? [], fetchedAt, stale };
  },
});

export const checkCanRefresh = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    await requireActiveUserById(ctx, userId);
    return null;
  },
});

/** Fetch OpenRouter's model list and cache the tool-capable ones. Any active user may trigger it. */
export const refreshModels = action({
  args: {},
  handler: async (ctx): Promise<{ count: number }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    await ctx.runQuery(internal.ai.models.checkCanRefresh, { userId });
    const { ok } = await assistantRateLimiter.limit(ctx, "refreshModels", { key: userId });
    if (!ok) throw new ConvexError(RATE_LIMIT_MESSAGE);

    const headers: Record<string, string> = { Accept: "application/json" };
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const response = await fetch(OPENROUTER_MODELS_URL, { headers });
    if (!response.ok) {
      throw new ConvexError(`OpenRouter did not return its model list (HTTP ${response.status}).`);
    }
    const models: OpenRouterModel[] = toolCapableModels(await response.json());
    if (models.length === 0) {
      throw new ConvexError("OpenRouter returned no models that support tools.");
    }
    await ctx.runMutation(internal.ai.models.saveCatalog, { models });
    return { count: models.length };
  },
});

export const saveCatalog = internalMutation({
  args: { models: v.array(vModel) },
  handler: async (ctx, { models }) => {
    const existing = await ctx.db.query("ai_model_catalog").first();
    const fetchedAt = new Date().toISOString();
    if (existing) await ctx.db.patch(existing._id, { models, fetchedAt });
    else await ctx.db.insert("ai_model_catalog", { models, fetchedAt });
    return null;
  },
});
