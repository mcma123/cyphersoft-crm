// Lead Hunter: searches, prospects and "Add to Leads". The Apify calls live in leadHunterActions.ts.
import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { normalizeEmail } from "./importDeduplication.lib";
import { prospectLeadDescription, type B2bProspect } from "./leadHunter.lib.ts";
import { canonicalizeLeadInput } from "./leads";
import { ensurePrimaryLeadOpportunity } from "./leadOpportunity.lib";
import { activeOpportunityLeadStatuses } from "./leadOpportunityRules.lib";
import {
  b2bFiltersValidator,
  b2bProspectValidator,
  leadHunterSearchStatusValidator,
} from "./leadHunterValidators";

export const MAX_IMPORT_BATCH = 100;

/** Every active user may use Lead Hunter (owner decision 2026-12-07). */
async function requireLeadHunterUser(ctx: QueryCtx | MutationCtx, userId?: Id<"users"> | null) {
  const id = userId ?? (await getAuthUserId(ctx));
  if (!id) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(id);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

function canManageSearch(user: Doc<"users">, search: Doc<"lead_hunter_searches">) {
  return user.profileKey === "admin" || search.createdByUserId === user._id;
}

// ---------- Internal (called from leadHunterActions.ts) ----------

export const getActorForAction = internalQuery({
  args: { actorUserId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await requireLeadHunterUser(ctx, args.actorUserId);
    return { userId: user._id, fullName: user.fullName, isAdmin: user.profileKey === "admin" };
  },
});

export const getSearchForAction = internalQuery({
  args: { searchId: v.id("lead_hunter_searches") },
  handler: async (ctx, args) => ctx.db.get(args.searchId),
});

export const createSearch = internalMutation({
  args: {
    actorUserId: v.id("users"),
    input: b2bFiltersValidator,
    estimatedCostUsd: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireLeadHunterUser(ctx, args.actorUserId);
    const now = new Date().toISOString();
    return ctx.db.insert("lead_hunter_searches", {
      tool: "b2b_lead_finder",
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

export const patchSearch = internalMutation({
  args: {
    searchId: v.id("lead_hunter_searches"),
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
    const patch: Partial<Doc<"lead_hunter_searches">> = { updatedAt: now };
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

export const insertProspects = internalMutation({
  args: { searchId: v.id("lead_hunter_searches"), prospects: v.array(b2bProspectValidator) },
  handler: async (ctx, args) => {
    const search = await ctx.db.get(args.searchId);
    if (!search) return 0;
    const now = new Date().toISOString();
    let inserted = 0;
    for (const prospect of args.prospects) {
      if (prospect.getprospectId) {
        const existing = await ctx.db
          .query("lead_hunter_prospects")
          .withIndex("by_searchId_and_getprospectId", (q) =>
            q.eq("searchId", args.searchId).eq("getprospectId", prospect.getprospectId),
          )
          .first();
        if (existing) continue;
      }
      await ctx.db.insert("lead_hunter_prospects", { ...prospect, searchId: args.searchId, createdAt: now });
      inserted++;
    }
    await ctx.db.patch(args.searchId, { resultCount: search.resultCount + inserted, updatedAt: now });
    return inserted;
  },
});

// ---------- Public ----------

export const listSearches = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireLeadHunterUser(ctx);
    const searches = await ctx.db.query("lead_hunter_searches").withIndex("by_createdAt").order("desc").take(50);
    return searches.map((search) => ({ ...search, canManage: canManageSearch(user, search) }));
  },
});

export const listProspects = query({
  args: { searchId: v.id("lead_hunter_searches"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireLeadHunterUser(ctx);
    return ctx.db
      .query("lead_hunter_prospects")
      .withIndex("by_searchId", (q) => q.eq("searchId", args.searchId))
      .paginate(args.paginationOpts);
  },
});

export const importProspectsAsLeads = mutation({
  args: { prospectIds: v.array(v.id("lead_hunter_prospects")) },
  handler: async (ctx, args) => {
    const user = await requireLeadHunterUser(ctx);
    if (args.prospectIds.length === 0) return { imported: 0, skippedDuplicates: 0, alreadyImported: 0 };
    if (args.prospectIds.length > MAX_IMPORT_BATCH) {
      throw new ConvexError(`Add at most ${MAX_IMPORT_BATCH} prospects at a time.`);
    }

    // Same contact-matching rule as lead-form ingestion: an existing lead with the same email wins.
    const leadIdByEmail = new Map<string, Id<"crm_leads">>();
    for (const lead of await ctx.db.query("crm_leads").collect()) {
      const email = normalizeEmail(lead.email);
      if (email && !leadIdByEmail.has(email)) leadIdByEmail.set(email, lead._id);
    }

    const now = new Date().toISOString();
    let imported = 0;
    let skippedDuplicates = 0;
    let alreadyImported = 0;
    for (const prospectId of args.prospectIds) {
      const prospect = await ctx.db.get(prospectId);
      if (!prospect) continue;
      if (prospect.importedLeadId) {
        alreadyImported++;
        continue;
      }
      const email = normalizeEmail(prospect.email);
      const existingLeadId = email ? leadIdByEmail.get(email) : undefined;
      if (existingLeadId) {
        await ctx.db.patch(prospectId, { importedLeadId: existingLeadId });
        skippedDuplicates++;
        continue;
      }

      const details: B2bProspect = prospect;
      const [firstName, ...rest] = prospect.fullName.split(/\s+/);
      const lead = await canonicalizeLeadInput(
        ctx,
        {
          firstName: prospect.firstName ?? firstName ?? "",
          lastName: prospect.lastName ?? rest.join(" "),
          contactName: prospect.fullName,
          company: prospect.companyName ?? "",
          email: prospect.email ?? "",
          title: prospect.jobTitle,
          industry: prospect.companyIndustry,
          leadSource: "Lead Hunter",
          leadStatus: "New",
          dataSource: "Lead Hunter - B2B Lead Finder (Apify / GetProspect)",
          description: prospectLeadDescription(details),
        },
        user.fullName,
        { requireCompany: false, ownershipMode: "actor" },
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
        detail: `Lead created from Lead Hunter (B2B Lead Finder): ${prospect.fullName}${prospect.companyName ? ` at ${prospect.companyName}` : ""}.`,
        data: { prospectId, searchId: prospect.searchId },
        metadata: { source: "lead_hunter" },
      });
      await ctx.db.patch(prospectId, { importedLeadId: leadId });
      imported++;
    }
    return { imported, skippedDuplicates, alreadyImported };
  },
});
