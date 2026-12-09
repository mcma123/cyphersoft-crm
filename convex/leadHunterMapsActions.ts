"use node";

// Lead Hunter: Google Maps Scraper runs on Apify (actor compass/crawler-google-places).
// Same flow as the B2B Lead Finder: start an async run with a spend cap, poll it on a schedule,
// then store the dataset. Apify REST helpers (Bearer token from the Convex env) live in leadHunterApify.ts.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import { MAX_POLL_ATTEMPTS, isRunFinished, nextPollDelayMs } from "./leadHunter.lib.ts";
import { apifyFetch, errorText, readRun, requireActor, requireApifyToken, type ApifyRun } from "./leadHunterApify";
import {
  MAPS_ACTOR_ID,
  buildMapsActorInput,
  estimateMapsCostUsd,
  mapApifyPlace,
  mapsChargeCapUsd,
  mapsInputError,
  normalizeMapsInput,
  type MapsPlace,
  type MapsSearchInput,
} from "./leadHunterMaps.lib.ts";
import { mapsSearchInputValidator } from "./leadHunterValidators";

const DATASET_PAGE_SIZE = 500;
const INSERT_BATCH_SIZE = 100;

/** Starts a paid Google Maps search in the background; places appear as the run finishes. */
export const startMapsSearch = action({
  args: { input: mapsSearchInputValidator },
  handler: async (ctx, args): Promise<{ searchId: Id<"lead_hunter_place_searches"> }> =>
    startMapsSearchForActor(ctx, await requireActor(ctx), args.input),
});

/** Same as startMapsSearch, for a server-derived user (the AI assistant, after the user approved). */
export const startMapsSearchForUser = internalAction({
  args: { userId: v.id("users"), input: mapsSearchInputValidator },
  handler: async (ctx, args): Promise<{ searchId: Id<"lead_hunter_place_searches">; estimatedCostUsd: number }> =>
    startMapsSearchForActor(ctx, args.userId, args.input),
});

async function startMapsSearchForActor(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  searchInput: MapsSearchInput,
): Promise<{ searchId: Id<"lead_hunter_place_searches">; estimatedCostUsd: number }> {
  await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
  const inputError = mapsInputError(searchInput);
  if (inputError) throw new ConvexError(inputError);
  requireApifyToken();

  const stored = normalizeMapsInput(searchInput);
  const estimatedCostUsd = estimateMapsCostUsd(stored);
  const searchId: Id<"lead_hunter_place_searches"> = await ctx.runMutation(
    internal.leadHunterMaps.createPlaceSearch,
    { actorUserId, input: stored, estimatedCostUsd },
  );

  try {
    // maxTotalChargeUsd makes Apify stop the run at the cap (the actor's minimum cap is $0.50).
    const chargeCap = mapsChargeCapUsd(estimatedCostUsd).toFixed(4);
    const run = readRun(
      await apifyFetch(`/acts/${MAPS_ACTOR_ID}/runs?maxTotalChargeUsd=${chargeCap}`, {
        method: "POST",
        body: buildMapsActorInput(stored),
      }),
    );
    await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, {
      searchId,
      apifyRunId: run.id,
      datasetId: run.defaultDatasetId,
    });
    await ctx.scheduler.runAfter(nextPollDelayMs(0), internal.leadHunterMapsActions.pollMapsRun, { searchId });
  } catch (error) {
    await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, {
      searchId,
      status: "failed",
      errorMessage: errorText(error, "Could not start the Apify run."),
      finished: true,
    });
    throw error;
  }
  return { searchId, estimatedCostUsd };
}

async function storeDataset(ctx: ActionCtx, searchId: Id<"lead_hunter_place_searches">, datasetId: string) {
  for (let offset = 0; ; offset += DATASET_PAGE_SIZE) {
    const items = await apifyFetch(
      `/datasets/${encodeURIComponent(datasetId)}/items?clean=1&format=json&limit=${DATASET_PAGE_SIZE}&offset=${offset}`,
    );
    if (!Array.isArray(items) || items.length === 0) return;
    const places = items.map(mapApifyPlace).filter((item): item is MapsPlace => item !== null);
    for (let i = 0; i < places.length; i += INSERT_BATCH_SIZE) {
      await ctx.runMutation(internal.leadHunterMaps.insertPlaces, {
        searchId,
        places: places.slice(i, i + INSERT_BATCH_SIZE),
      });
    }
    if (items.length < DATASET_PAGE_SIZE) return;
  }
}

export const pollMapsRun = internalAction({
  args: { searchId: v.id("lead_hunter_place_searches") },
  handler: async (ctx, args): Promise<null> => {
    const search = await ctx.runQuery(internal.leadHunterMaps.getPlaceSearchForAction, { searchId: args.searchId });
    if (!search || search.status !== "running" || !search.apifyRunId) return null;
    const attempt = search.pollAttempts + 1;

    const retryLater = async (failMessage: string) => {
      if (attempt >= MAX_POLL_ATTEMPTS) {
        await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, {
          searchId: args.searchId,
          status: "failed",
          errorMessage: failMessage,
          pollAttempts: attempt,
          finished: true,
        });
        return;
      }
      await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, { searchId: args.searchId, pollAttempts: attempt });
      await ctx.scheduler.runAfter(nextPollDelayMs(attempt), internal.leadHunterMapsActions.pollMapsRun, args);
    };

    let run: ApifyRun;
    try {
      run = readRun(await apifyFetch(`/actor-runs/${encodeURIComponent(search.apifyRunId)}`));
    } catch (error) {
      // Transient API problem: keep trying until the attempt limit.
      await retryLater(errorText(error, "Lost contact with the Apify run."));
      return null;
    }

    if (!isRunFinished(run.status)) {
      await retryLater("The Apify run took too long. Check it in the Apify console.");
      return null;
    }

    // Store whatever the run produced, even when it was aborted or hit the spend cap part-way.
    const datasetId = run.defaultDatasetId ?? search.datasetId;
    let storeError: string | undefined;
    if (datasetId) {
      try {
        await storeDataset(ctx, args.searchId, datasetId);
      } catch (error) {
        storeError = errorText(error, "Could not read the run's results.");
      }
    }

    const status = run.status === "SUCCEEDED" ? "succeeded" : run.status === "ABORTED" ? "aborted" : "failed";
    await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, {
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

/** Stops a running Google Maps search. Places found so far are kept. */
export const abortMapsSearch = action({
  args: { searchId: v.id("lead_hunter_place_searches") },
  handler: async (ctx, args): Promise<null> => {
    const actorUserId = await requireActor(ctx);
    const actor = await ctx.runQuery(internal.leadHunter.getActorForAction, { actorUserId });
    const search = await ctx.runQuery(internal.leadHunterMaps.getPlaceSearchForAction, { searchId: args.searchId });
    if (!search) throw new ConvexError("Search not found.");
    if (!actor.isAdmin && search.createdByUserId !== actor.userId) {
      throw new ConvexError("Only the person who started this search, or an admin, can cancel it.");
    }
    if (search.status !== "running") return null;
    if (search.apifyRunId) {
      // The already-scheduled poll sees ABORTED, stores partial results and marks the search aborted.
      await apifyFetch(`/actor-runs/${encodeURIComponent(search.apifyRunId)}/abort`, { method: "POST" });
    } else {
      await ctx.runMutation(internal.leadHunterMaps.patchPlaceSearch, {
        searchId: args.searchId,
        status: "aborted",
        finished: true,
      });
    }
    return null;
  },
});
