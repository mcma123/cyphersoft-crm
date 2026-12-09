"use node";

// Lead Hunter: B2B Lead Finder runs on Apify (actor getprospect/b2b-leads-finder).
// Apify REST helpers (Bearer token from the Convex env) live in leadHunterApify.ts.
// A search starts an async run, then pollB2bRun checks it on a schedule and stores the dataset.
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
  type B2bFilters,
  type B2bProspect,
} from "./leadHunter.lib.ts";
import { apifyFetch, readRun, requireActor, requireApifyToken, type ApifyRun } from "./leadHunterApify";
import { b2bFiltersValidator } from "./leadHunterValidators";

const DATASET_PAGE_SIZE = 500;
const INSERT_BATCH_SIZE = 100;

/** Free: asks the actor how many people match, without returning or charging leads. */
export const countB2bLeads = action({
  args: { filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ total: number }> => countB2bForUser(ctx, await requireActor(ctx), args.filters),
});

/** Same as countB2bLeads, for a server-derived user (the AI assistant). */
export const countB2bLeadsForUser = internalAction({
  args: { userId: v.id("users"), filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ total: number }> => countB2bForUser(ctx, args.userId, args.filters),
});

async function countB2bForUser(ctx: ActionCtx, actorUserId: Id<"users">, filters: B2bFilters): Promise<{ total: number }> {
  await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
  if (!hasAnyFilter(filters)) throw new ConvexError("Add at least one filter (e.g. a job title or location).");
  const industryError = industryFilterError(filters);
  if (industryError) throw new ConvexError(industryError);
  const input = buildB2bActorInput(filters, { countOnly: true });
  const items = await apifyFetch(`/acts/${B2B_ACTOR_ID}/run-sync-get-dataset-items?timeout=240`, {
    method: "POST",
    body: input,
  });
  const total = readCountTotal(items);
  if (total === null) throw new ConvexError("Apify did not return a count. Try again.");
  return { total };
}

/** Starts a paid search in the background; results appear as the run finishes. */
export const startB2bSearch = action({
  args: { filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ searchId: Id<"lead_hunter_searches"> }> =>
    startB2bSearchForActor(ctx, await requireActor(ctx), args.filters),
});

/** Same as startB2bSearch, for a server-derived user (the AI assistant, after the user approved). */
export const startB2bSearchForUser = internalAction({
  args: { userId: v.id("users"), filters: b2bFiltersValidator },
  handler: async (ctx, args): Promise<{ searchId: Id<"lead_hunter_searches">; estimatedCostUsd: number }> =>
    startB2bSearchForActor(ctx, args.userId, args.filters),
});

async function startB2bSearchForActor(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  filters: B2bFilters,
): Promise<{ searchId: Id<"lead_hunter_searches">; estimatedCostUsd: number }> {
  await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
  if (!hasAnyFilter(filters)) throw new ConvexError("Add at least one filter (e.g. a job title or location).");
  const industryError = industryFilterError(filters);
  if (industryError) throw new ConvexError(industryError);
  requireApifyToken();

  const input = buildB2bActorInput(filters);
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
  return { searchId, estimatedCostUsd };
}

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
