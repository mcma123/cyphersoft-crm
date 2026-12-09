// Server functions behind the AI assistant's Lead Hunter tools. Each takes the server-derived user id
// and re-checks permission (requireAssistantTool, then requireLeadHunterUser) before reading or
// writing. "Add to Leads" goes through the same helpers as the Lead Hunter pages. Paid searches run in
// leadHunterActions.ts / leadHunterMapsActions.ts (startB2bSearchForUser, startMapsSearchForUser).

import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import { importProspectsAsActor, MAX_IMPORT_BATCH } from "../leadHunter";
import { requireLeadHunterUser } from "../leadHunterAccess";
import { importPlacesAsActor } from "../leadHunterMaps";
import { recordAssistantAction } from "./crmTools";
import { requireAssistantTool } from "./toolAccess";

const SEARCH_LIST_LIMIT = 8;
/** Results read per search: enough to import a full batch of not-yet-added results. */
const RESULT_SCAN_LIMIT = 400;
const RESULT_SAMPLE = 12;

const B2B_PAGE = "/lead-hunter/b2b-lead-finder";
const MAPS_PAGE = "/lead-hunter/google-maps";

function joined(values: string[] | undefined) {
  return (values ?? []).filter(Boolean).join(", ");
}

function b2bSearchSummary(search: Doc<"lead_hunter_searches">) {
  const input = search.input;
  return {
    searchId: search._id,
    kind: "b2b" as const,
    tool: "B2B Lead Finder",
    status: search.status,
    results: search.resultCount,
    estimatedCostUsd: search.estimatedCostUsd,
    startedBy: search.createdByName,
    startedAt: search.createdAt,
    filters: [
      input.jobTitles?.length ? `Job titles: ${joined(input.jobTitles)}` : "",
      input.seniorities?.length ? `Seniority: ${joined(input.seniorities)}` : "",
      input.departments?.length ? `Departments: ${joined(input.departments)}` : "",
      input.personLocations?.length ? `People in: ${joined(input.personLocations)}` : "",
      input.companyLocations?.length ? `Companies in: ${joined(input.companyLocations)}` : "",
      input.industries?.length ? `Industries: ${joined(input.industries)}` : "",
      input.companySizes?.length ? `Company size: ${joined(input.companySizes)}` : "",
      input.companyKeywords?.length ? `Keywords: ${joined(input.companyKeywords)}` : "",
      input.companyDomains?.length ? `Domains: ${joined(input.companyDomains.slice(0, 5))}` : "",
      `Max ${input.maxResults ?? 25} results`,
    ].filter(Boolean),
    error: search.errorMessage ?? "",
    link: B2B_PAGE,
  };
}

function mapsSearchSummary(search: Doc<"lead_hunter_place_searches">) {
  const input = search.input;
  return {
    searchId: search._id,
    kind: "maps" as const,
    tool: "Google Maps Scraper",
    status: search.status,
    results: search.resultCount,
    estimatedCostUsd: search.estimatedCostUsd,
    startedBy: search.createdByName,
    startedAt: search.createdAt,
    filters: [
      `Search: ${joined(input.searchTerms)}`,
      `Location: ${input.location}`,
      `Up to ${input.maxPlacesPerTerm} per term`,
      input.categories?.length ? `Categories: ${joined(input.categories)}` : "",
      input.scrapeContacts ? "With emails and social links" : "",
    ].filter(Boolean),
    error: search.errorMessage ?? "",
    link: MAPS_PAGE,
  };
}

function prospectRow(prospect: Doc<"lead_hunter_prospects">) {
  return {
    id: prospect._id,
    name: prospect.fullName,
    jobTitle: prospect.jobTitle ?? "",
    company: prospect.companyName ?? "",
    email: prospect.email ?? "",
    location: [prospect.city, prospect.country].filter(Boolean).join(", "),
    added: Boolean(prospect.importedLeadId),
  };
}

function placeRow(place: Doc<"lead_hunter_places">) {
  return {
    id: place._id,
    name: place.title,
    category: place.categoryName ?? "",
    phone: place.phone ?? "",
    website: place.website ?? "",
    email: place.emails?.[0] ?? "",
    location: [place.city, place.state].filter(Boolean).join(", "),
    rating: place.rating ?? null,
    added: Boolean(place.importedLeadId),
  };
}

type FoundSearch =
  | { kind: "b2b"; search: Doc<"lead_hunter_searches"> }
  | { kind: "maps"; search: Doc<"lead_hunter_place_searches"> };

async function findSearch(ctx: QueryCtx, searchId: string): Promise<FoundSearch> {
  const b2bId = ctx.db.normalizeId("lead_hunter_searches", searchId);
  const b2b = b2bId ? await ctx.db.get(b2bId) : null;
  if (b2b) return { kind: "b2b", search: b2b };
  const mapsId = ctx.db.normalizeId("lead_hunter_place_searches", searchId);
  const maps = mapsId ? await ctx.db.get(mapsId) : null;
  if (maps) return { kind: "maps", search: maps };
  throw new ConvexError("That Lead Hunter search was not found.");
}

async function resultsFor(ctx: QueryCtx, found: FoundSearch) {
  if (found.kind === "b2b") {
    const rows = await ctx.db
      .query("lead_hunter_prospects")
      .withIndex("by_searchId", (q) => q.eq("searchId", found.search._id))
      .take(RESULT_SCAN_LIMIT);
    return rows.map(prospectRow);
  }
  const rows = await ctx.db
    .query("lead_hunter_places")
    .withIndex("by_searchId", (q) => q.eq("searchId", found.search._id))
    .take(RESULT_SCAN_LIMIT);
  return rows.map(placeRow);
}

export const listSearches = internalQuery({
  args: { userId: v.id("users"), searchId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "lead_hunter_searches");
    await requireLeadHunterUser(ctx, args.userId);
    if (args.searchId) {
      const found = await findSearch(ctx, args.searchId);
      const results = await resultsFor(ctx, found);
      const notAdded = results.filter((row) => !row.added);
      return {
        search:
          found.kind === "b2b" ? b2bSearchSummary(found.search) : mapsSearchSummary(found.search),
        resultsRead: results.length,
        alreadyAdded: results.length - notAdded.length,
        notYetAdded: notAdded.length,
        sample: notAdded.slice(0, RESULT_SAMPLE),
        note:
          results.length >= RESULT_SCAN_LIMIT
            ? `Only the first ${RESULT_SCAN_LIMIT} results were read; the Lead Hunter page shows them all.`
            : undefined,
      };
    }
    const [b2b, maps] = await Promise.all([
      ctx.db
        .query("lead_hunter_searches")
        .withIndex("by_createdAt")
        .order("desc")
        .take(SEARCH_LIST_LIMIT),
      ctx.db
        .query("lead_hunter_place_searches")
        .withIndex("by_createdAt")
        .order("desc")
        .take(SEARCH_LIST_LIMIT),
    ]);
    const searches = [...b2b.map(b2bSearchSummary), ...maps.map(mapsSearchSummary)]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, SEARCH_LIST_LIMIT);
    return { searches };
  },
});

export const importResults = internalMutation({
  args: { userId: v.id("users"), searchId: v.string(), resultIds: v.optional(v.array(v.string())) },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "lead_hunter_import");
    const user = await requireLeadHunterUser(ctx, args.userId);
    const found = await findSearch(ctx, args.searchId);
    let summary: { imported: number; skippedDuplicates: number; alreadyImported: number };
    if (found.kind === "b2b") {
      let ids: Id<"lead_hunter_prospects">[];
      if (args.resultIds?.length) {
        ids = [];
        for (const raw of args.resultIds.slice(0, MAX_IMPORT_BATCH)) {
          const id = ctx.db.normalizeId("lead_hunter_prospects", raw);
          const row = id ? await ctx.db.get(id) : null;
          if (row && row.searchId === found.search._id) ids.push(row._id);
        }
      } else {
        const rows = await ctx.db
          .query("lead_hunter_prospects")
          .withIndex("by_searchId", (q) => q.eq("searchId", found.search._id))
          .take(RESULT_SCAN_LIMIT);
        ids = rows
          .filter((row) => !row.importedLeadId)
          .slice(0, MAX_IMPORT_BATCH)
          .map((row) => row._id);
      }
      summary = await importProspectsAsActor(ctx, user, ids);
    } else {
      let ids: Id<"lead_hunter_places">[];
      if (args.resultIds?.length) {
        ids = [];
        for (const raw of args.resultIds.slice(0, MAX_IMPORT_BATCH)) {
          const id = ctx.db.normalizeId("lead_hunter_places", raw);
          const row = id ? await ctx.db.get(id) : null;
          if (row && row.searchId === found.search._id) ids.push(row._id);
        }
      } else {
        const rows = await ctx.db
          .query("lead_hunter_places")
          .withIndex("by_searchId", (q) => q.eq("searchId", found.search._id))
          .take(RESULT_SCAN_LIMIT);
        ids = rows
          .filter((row) => !row.importedLeadId)
          .slice(0, MAX_IMPORT_BATCH)
          .map((row) => row._id);
      }
      summary = await importPlacesAsActor(ctx, user, ids);
    }
    await recordAssistantAction(ctx, user, {
      aggregateType: "lead_hunter",
      aggregateId: found.search._id,
      detail: `Added ${summary.imported} Lead Hunter result(s) to Leads with the AI assistant.`,
    });
    return { ...summary, link: "/leads" };
  },
});
