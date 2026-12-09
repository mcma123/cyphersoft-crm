// Lead Hunter: Google Maps Scraper searches, places and "Add to Leads".
// The Apify calls live in leadHunterMapsActions.ts.
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { normalizeEmail, normalizePhone } from "./importDeduplication.lib";
import { canManageSearch, requireLeadHunterUser } from "./leadHunterAccess";
import { placeLeadDescription, type MapsPlace } from "./leadHunterMaps.lib.ts";
import { canonicalizeLeadInput } from "./leads";
import { ensurePrimaryLeadOpportunity } from "./leadOpportunity.lib";
import { activeOpportunityLeadStatuses } from "./leadOpportunityRules.lib";
import {
  leadHunterSearchStatusValidator,
  mapsPlaceValidator,
  mapsSearchInputValidator,
} from "./leadHunterValidators";

export const MAX_PLACE_IMPORT_BATCH = 100;

// ---------- Internal (called from leadHunterMapsActions.ts) ----------

export const getPlaceSearchForAction = internalQuery({
  args: { searchId: v.id("lead_hunter_place_searches") },
  handler: async (ctx, args) => ctx.db.get(args.searchId),
});

export const createPlaceSearch = internalMutation({
  args: {
    actorUserId: v.id("users"),
    input: mapsSearchInputValidator,
    estimatedCostUsd: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireLeadHunterUser(ctx, args.actorUserId);
    const now = new Date().toISOString();
    return ctx.db.insert("lead_hunter_place_searches", {
      input: args.input,
      status: "running",
      resultCount: 0,
      estimatedCostUsd: args.estimatedCostUsd,
      pollAttempts: 0,
      createdByUserId: user._id,
      createdByName: user.fullName,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const patchPlaceSearch = internalMutation({
  args: {
    searchId: v.id("lead_hunter_place_searches"),
    status: v.optional(leadHunterSearchStatusValidator),
    apifyRunId: v.optional(v.string()),
    datasetId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    pollAttempts: v.optional(v.number()),
    finished: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const search = await ctx.db.get(args.searchId);
    if (!search) return null;
    const now = new Date().toISOString();
    const patch: Partial<Doc<"lead_hunter_place_searches">> = { updatedAt: now };
    if (args.status !== undefined) patch.status = args.status;
    if (args.apifyRunId !== undefined) patch.apifyRunId = args.apifyRunId;
    if (args.datasetId !== undefined) patch.datasetId = args.datasetId;
    if (args.errorMessage !== undefined) patch.errorMessage = args.errorMessage;
    if (args.pollAttempts !== undefined) patch.pollAttempts = args.pollAttempts;
    if (args.finished) patch.finishedAt = now;
    await ctx.db.patch(args.searchId, patch);
    return null;
  },
});

export const insertPlaces = internalMutation({
  args: { searchId: v.id("lead_hunter_place_searches"), places: v.array(mapsPlaceValidator) },
  handler: async (ctx, args) => {
    const search = await ctx.db.get(args.searchId);
    if (!search) return 0;
    const now = new Date().toISOString();
    let inserted = 0;
    for (const place of args.places) {
      if (place.placeId) {
        const existing = await ctx.db
          .query("lead_hunter_places")
          .withIndex("by_searchId_and_placeId", (q) => q.eq("searchId", args.searchId).eq("placeId", place.placeId))
          .first();
        if (existing) continue;
      }
      await ctx.db.insert("lead_hunter_places", { ...place, searchId: args.searchId, createdAt: now });
      inserted++;
    }
    await ctx.db.patch(args.searchId, { resultCount: search.resultCount + inserted, updatedAt: now });
    return inserted;
  },
});

// ---------- Public ----------

export const listPlaceSearches = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireLeadHunterUser(ctx);
    const searches = await ctx.db.query("lead_hunter_place_searches").withIndex("by_createdAt").order("desc").take(50);
    return searches.map((search) => ({ ...search, canManage: canManageSearch(user, search) }));
  },
});

export const listPlaces = query({
  args: { searchId: v.id("lead_hunter_place_searches"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireLeadHunterUser(ctx);
    return ctx.db
      .query("lead_hunter_places")
      .withIndex("by_searchId", (q) => q.eq("searchId", args.searchId))
      .paginate(args.paginationOpts);
  },
});

export const importPlacesAsLeads = mutation({
  args: { placeIds: v.array(v.id("lead_hunter_places")) },
  handler: async (ctx, args) => importPlacesAsActor(ctx, await requireLeadHunterUser(ctx), args.placeIds),
});

/** "Add to Leads" for Google Maps places, as the given (already permission-checked) user. Also used by the AI assistant. */
export async function importPlacesAsActor(ctx: MutationCtx, user: Doc<"users">, placeIds: Id<"lead_hunter_places">[]) {
  if (placeIds.length === 0) return { imported: 0, skippedDuplicates: 0, alreadyImported: 0 };
  if (placeIds.length > MAX_PLACE_IMPORT_BATCH) {
    throw new ConvexError(`Add at most ${MAX_PLACE_IMPORT_BATCH} businesses at a time.`);
  }

  // A business already in the CRM (same email, or same phone/mobile number) is linked, not duplicated.
  const leadIdByEmail = new Map<string, Id<"crm_leads">>();
  const leadIdByPhone = new Map<string, Id<"crm_leads">>();
  for (const lead of await ctx.db.query("crm_leads").collect()) {
    const email = normalizeEmail(lead.email);
    if (email && !leadIdByEmail.has(email)) leadIdByEmail.set(email, lead._id);
    for (const phone of [normalizePhone(lead.phone), normalizePhone(lead.mobile)]) {
      if (phone && !leadIdByPhone.has(phone)) leadIdByPhone.set(phone, lead._id);
    }
  }

  const now = new Date().toISOString();
  let imported = 0;
  let skippedDuplicates = 0;
  let alreadyImported = 0;
  for (const placeId of placeIds) {
    const place = await ctx.db.get(placeId);
    if (!place) continue;
    if (place.importedLeadId) {
      alreadyImported++;
      continue;
    }
    const email = normalizeEmail(place.emails?.[0]);
    const phone = normalizePhone(place.phone);
    const existingLeadId = (email ? leadIdByEmail.get(email) : undefined) ?? (phone ? leadIdByPhone.get(phone) : undefined);
    if (existingLeadId) {
      await ctx.db.patch(placeId, { importedLeadId: existingLeadId });
      skippedDuplicates++;
      continue;
    }

    const details: MapsPlace = place;
    const lead = await canonicalizeLeadInput(
      ctx,
      {
        firstName: "",
        lastName: "",
        contactName: place.title,
        company: place.title,
        email: place.emails?.[0] ?? "",
        phone: place.phone,
        industry: place.categoryName,
        streetAddress: place.address,
        state: place.state,
        leadSource: "Lead Hunter",
        leadStatus: "New",
        dataSource: "Lead Hunter - Google Maps (Apify)",
        description: placeLeadDescription(details),
      },
      user.fullName,
      { requireCompany: true, ownershipMode: "actor" },
    );
    const leadId = await ctx.db.insert("crm_leads", {
      ...lead,
      lastContactDate: undefined,
      leadOwner: user.fullName,
      ownerName: user.fullName,
      ownerUserId: user._id,
      notes: [],
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
      createdByUserId: user._id,
      updatedByUserId: user._id,
    });
    if (email) leadIdByEmail.set(email, leadId);
    if (phone) leadIdByPhone.set(phone, leadId);
    const created = await ctx.db.get(leadId);
    if (created && activeOpportunityLeadStatuses.has(created.status)) {
      await ensurePrimaryLeadOpportunity(ctx, created, user, now);
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: user._id,
      actorDisplayName: user.fullName,
      eventType: "lead.created",
      aggregateType: "lead",
      aggregateId: leadId,
      detail: `Lead created from Lead Hunter (Google Maps): ${place.title}${place.city ? `, ${place.city}` : ""}.`,
      data: { placeId, searchId: place.searchId },
      metadata: { source: "lead_hunter_maps" },
    });
    await ctx.db.patch(placeId, { importedLeadId: leadId });
    imported++;
  }
  return { imported, skippedDuplicates, alreadyImported };
}
