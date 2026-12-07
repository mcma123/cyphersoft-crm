"use node";

// Lead Hunter: B2B Lead Finder runs on Apify (actor getprospect/b2b-leads-finder).
// The token lives only in the Convex env (APIFY_API_TOKEN) and is sent as a Bearer header.
// A search starts an async run, then pollB2bRun checks it on a schedule and stores the dataset.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import {
  B2B_ACTOR_ID,
  MAX_POLL_ATTEMPTS,
  buildB2bActorInput,
  estimateCostUsd,
  hasAnyFilter,
  industryFilterError,
  isRunFinished,
  mapApifyItemToProspect,
  nextPollDelayMs,
  readCountTotal,
  type B2bProspect,
} from "./leadHunter.lib.ts";
import { b2bFiltersValidator } from "./leadHunterValidators";

const APIFY_API = "https://api.apify.com/v2";
const DATASET_PAGE_SIZE = 500;
const INSERT_BATCH_SIZE = 100;

function requireApifyToken() {
  const token = process.env.APIFY_API_TOKEN?.trim();
  if (!token) {
    throw new ConvexError("Lead Hunter is not configured. Set APIFY_API_TOKEN on the Convex deployment.");
  }
  return token;
}

async function apifyFetch(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const response = await fetch(`${APIFY_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${requireApifyToken()}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const raw = await response.text();
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = raw;
  }
  if (!response.ok) {
    const error = (parsed as { error?: { message?: string } } | null)?.error?.message;
    throw new ConvexError(`Apify request failed (${response.status}): ${error ?? String(raw).slice(0, 300)}`);
  }
  return parsed;
}

type ApifyRun = { id: string; status: string; defaultDatasetId?: string; statusMessage?: string };

function readRun(payload: unknown): ApifyRun {
  const data = (payload as { data?: ApifyRun } | null)?.data;
  if (!data?.id) throw new ConvexError("Apify returned an unexpected response.");
  return data;
}

async function requireActor(ctx: ActionCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  return userId;
}

/** Free: asks the actor how many people match, without returning or charging leads. */
export const countB2bLeads = action({
  args: { filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ total: number }> => {
    const actorUserId = await requireActor(ctx);
    await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
    if (!hasAnyFilter(args.filters)) throw new ConvexError("Add at least one filter (e.g. a job title or location).");
    const industryError = industryFilterError(args.filters);
    if (industryError) throw new ConvexError(industryError);
    const input = buildB2bActorInput(args.filters, { countOnly: true });
    const items = await apifyFetch(`/acts/${B2B_ACTOR_ID}/run-sync-get-dataset-items?timeout=240`, {
      method: "POST",
      body: input,
    });
    const total = readCountTotal(items);
    if (total === null) throw new ConvexError("Apify did not return a count. Try again.");
    return { total };
  },
});

/** Starts a paid search in the background; results appear as the run finishes. */
export const startB2bSearch = action({
  args: { filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ searchId: Id<"lead_hunter_searches"> }> => {
    const actorUserId = await requireActor(ctx);
    await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
    if (!hasAnyFilter(args.filters)) throw new ConvexError("Add at least one filter (e.g. a job title or location).");
    const industryError = industryFilterError(args.filters);
    if (industryError) throw new ConvexError(industryError);
    requireApifyToken();

    const input = buildB2bActorInput(args.filters);
    const estimatedCostUsd = estimateCostUsd(input.maxResults, input.emailMode);
    const { countOnly, ...stored } = input;
    void countOnly;
    const searchId: Id<"lead_hunter_searches"> = await ctx.runMutation(internal.leadHunter.createSearch, {
      actorUserId,
      input: stored,
      estimatedCostUsd,
    });

    try {
      // maxTotalChargeUsd makes Apify stop the run at the estimate, so a search never costs more.
      const chargeCap = Math.max(0.01, estimatedCostUsd).toFixed(4);
      const run = readRun(
        await apifyFetch(`/acts/${B2B_ACTOR_ID}/runs?maxTotalChargeUsd=${chargeCap}`, { method: "POST", body: input }),
      );
      await ctx.runMutation(internal.leadHunter.patchSearch, {
        searchId,
        apifyRunId: run.id,
        datasetId: run.defaultDatasetId,
      });
      await ctx.scheduler.runAfter(nextPollDelayMs(0), internal.leadHunterActions.pollB2bRun, { searchId });
    } catch (error) {
      await ctx.runMutation(internal.leadHunter.patchSearch, {
        searchId,
        status: "failed",
        errorMessage: error instanceof ConvexError ? String(error.data) : "Could not start the Apify run.",
        finished: true,
      });
      throw error;
    }
    return { searchId };
  },
});

async function storeDataset(
  ctx: ActionCtx,
  searchId: Id<"lead_hunter_searches">,
  datasetId: string,
) {
  for (let offset = 0; ; offset += DATASET_PAGE_SIZE) {
    const items = await apifyFetch(
      `/datasets/${encodeURIComponent(datasetId)}/items?clean=1&format=json&limit=${DATASET_PAGE_SIZE}&offset=${offset}`,
    );
    if (!Array.isArray(items) || items.length === 0) return;
    const prospects = items.map(mapApifyItemToProspect).filter((item): item is B2bProspect => item !== null);
    for (let i = 0; i < prospects.length; i += INSERT_BATCH_SIZE) {
      await ctx.runMutation(internal.leadHunter.insertProspects, {
        searchId,
        prospects: prospects.slice(i, i + INSERT_BATCH_SIZE),
      });
    }
    if (items.length < DATASET_PAGE_SIZE) return;
  }
}

export const pollB2bRun = internalAction({
  args: { searchId: v.id("lead_hunter_searches") },
  handler: async (ctx, args): Promise<null> => {
    const search = await ctx.runQuery(internal.leadHunter.getSearchForAction, { searchId: args.searchId });
    if (!search || search.status !== "running" || !search.apifyRunId) return null;
    const attempt = search.pollAttempts + 1;

    let run: ApifyRun;
    try {
      run = readRun(await apifyFetch(`/actor-runs/${encodeURIComponent(search.apifyRunId)}`));
    } catch (error) {
      // Transient API problem: keep trying until the attempt limit.
      if (attempt >= MAX_POLL_ATTEMPTS) {
        await ctx.runMutation(internal.leadHunter.patchSearch, {
          searchId: args.searchId,
          status: "failed",
          errorMessage: error instanceof ConvexError ? String(error.data) : "Lost contact with the Apify run.",
          pollAttempts: attempt,
          finished: true,
        });
        return null;
      }
      await ctx.runMutation(internal.leadHunter.patchSearch, { searchId: args.searchId, pollAttempts: attempt });
      await ctx.scheduler.runAfter(nextPollDelayMs(attempt), internal.leadHunterActions.pollB2bRun, args);
      return null;
    }

    if (!isRunFinished(run.status)) {
      if (attempt >= MAX_POLL_ATTEMPTS) {
        await ctx.runMutation(internal.leadHunter.patchSearch, {
          searchId: args.searchId,
          status: "failed",
          errorMessage: "The Apify run took too long. Check it in the Apify console.",
          pollAttempts: attempt,
          finished: true,
        });
        return null;
      }
      await ctx.runMutation(internal.leadHunter.patchSearch, { searchId: args.searchId, pollAttempts: attempt });
      await ctx.scheduler.runAfter(nextPollDelayMs(attempt), internal.leadHunterActions.pollB2bRun, args);
      return null;
    }

    // Store whatever the run produced, even when it was aborted or hit the charge cap part-way.
    const datasetId = run.defaultDatasetId ?? search.datasetId;
    let storeError: string | undefined;
    if (datasetId) {
      try {
        await storeDataset(ctx, args.searchId, datasetId);
      } catch (error) {
        storeError = error instanceof ConvexError ? String(error.data) : "Could not read the run's results.";
      }
    }

    const status = run.status === "SUCCEEDED" ? "succeeded" : run.status === "ABORTED" ? "aborted" : "failed";
    await ctx.runMutation(internal.leadHunter.patchSearch, {
      searchId: args.searchId,
      status: storeError ? "failed" : status,
      errorMessage:
        storeError ??
        (status === "failed" ? run.statusMessage || `The Apify run ended with status ${run.status}.` : undefined),
      pollAttempts: attempt,
      finished: true,
    });
    return null;
  },
});

/** Stops a running search. Results gathered so far are kept. */
export const abortB2bSearch = action({
  args: { searchId: v.id("lead_hunter_searches") },
  handler: async (ctx, args): Promise<null> => {
    const actorUserId = await requireActor(ctx);
    const actor = await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
    const search = await ctx.runQuery(internal.leadHunter.getSearchForAction, { searchId: args.searchId });
    if (!search) throw new ConvexError("Search not found.");
    if (!actor.isAdmin && search.createdByUserId !== actor.userId) {
      throw new ConvexError("Only the person who started this search, or an admin, can cancel it.");
    }
    if (search.status !== "running") return null;
    if (search.apifyRunId) {
      // The already-scheduled poll sees ABORTED, stores partial results and marks the search aborted.
      await apifyFetch(`/actor-runs/${encodeURIComponent(search.apifyRunId)}/abort`, { method: "POST" });
    } else {
      await ctx.runMutation(internal.leadHunter.patchSearch, {
        searchId: args.searchId,
        status: "aborted",
        finished: true,
      });
    }
    return null;
  },
});
