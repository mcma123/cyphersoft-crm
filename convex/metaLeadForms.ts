// Meta lead ad form submissions → Leads owned by the "bucket" user, the same way as Google Ads lead
// forms (googleLeadForms.ts). The Node action `metaIntelligenceActions.syncMetaLeadForms` reads each
// ad's leads through the Meta Ads Intelligence connection every 10 minutes (crons.ts) and hands mapped
// rows to `ingestSubmissions`. Leads are tagged Lead Source "Meta".
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { noteNewBucketLeads } from "./bucketAlerts";
import { bucketUser, bucketUsername, ingestLeadFormSubmissions, leadFormSubmissionValidator, MAX_INGEST_BATCH } from "./leadFormIngest";
import { canReadMetaLeads, META_LEAD_FORM_DATA_SOURCE, META_LEAD_FORM_SOURCE } from "./metaLeadForms.lib";

/** Everything the sync action needs, or a reason it should not run. */
export const getSyncContext = internalQuery({
  args: {},
  handler: async (ctx) => {
    const connection = (await ctx.db.query("meta_intelligence_connections").take(1))[0] ?? null;
    if (!connection) return { ready: false as const, reason: "Meta is not connected." };
    if (connection.status !== "connected" || !connection.selectedAdAccountId) {
      return { ready: false as const, reason: "Meta is not connected or no ad account is selected." };
    }
    if (!canReadMetaLeads(connection.scopes)) {
      return { ready: false as const, reason: "Reconnect Meta to allow lead form access (leads_retrieval permission)." };
    }
    const owner = await bucketUser(ctx);
    if (!owner) {
      return { ready: false as const, reason: `The lead bucket user "${bucketUsername()}" is missing or inactive.` };
    }
    const latest = await ctx.db.query("meta_lead_form_submissions").withIndex("by_submittedAt").order("desc").first();
    return {
      ready: true as const,
      connection,
      adAccountId: connection.selectedAdAccountId,
      latestSubmittedAt: latest?.submittedAt ?? null,
    };
  },
});

export const ingestSubmissions = internalMutation({
  args: { submissions: v.array(leadFormSubmissionValidator) },
  handler: async (ctx, args) => {
    if (args.submissions.length > MAX_INGEST_BATCH) {
      throw new ConvexError(`Lead form batches are limited to ${MAX_INGEST_BATCH} submissions.`);
    }
    const result = await ingestLeadFormSubmissions(ctx, args.submissions, {
      leadSource: META_LEAD_FORM_SOURCE,
      dataSource: META_LEAD_FORM_DATA_SOURCE,
      label: META_LEAD_FORM_DATA_SOURCE,
      auditSource: "meta-lead-form",
      alreadyProcessed: async (submissionId) =>
        Boolean(
          await ctx.db
            .query("meta_lead_form_submissions")
            .withIndex("by_submissionId", (index) => index.eq("submissionId", submissionId))
            .first(),
        ),
      recordProcessed: (row) => ctx.db.insert("meta_lead_form_submissions", row),
    });
    // Every new bucket lead emails the sales team (bucketAlerts.ts).
    const { createdLeads, ...counts } = result;
    await noteNewBucketLeads(ctx, createdLeads, META_LEAD_FORM_DATA_SOURCE);
    return counts;
  },
});

export const recordSyncResult = internalMutation({
  args: { connectionId: v.id("meta_intelligence_connections"), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!(await ctx.db.get(args.connectionId))) return;
    await ctx.db.patch(
      args.connectionId,
      args.error
        ? { leadFormSyncError: args.error.slice(0, 500) }
        : { leadFormSyncedAt: new Date().toISOString(), leadFormSyncError: undefined },
    );
  },
});

/** Submissions that created or matched a Lead but have no ad yet (metaIntelligenceActions.backfillSubmissionAds). */
export const listSubmissionsWithoutAd = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("meta_lead_form_submissions").collect())
      .filter((row) => row.leadId && !row.adId)
      .map((row) => ({ _id: row._id, submissionId: row.submissionId })),
});

export const setSubmissionAds = internalMutation({
  args: {
    updates: v.array(
      v.object({
        id: v.id("meta_lead_form_submissions"),
        adId: v.string(),
        adName: v.string(),
        campaignId: v.string(),
        campaignName: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    for (const update of args.updates) {
      const row = await ctx.db.get(update.id);
      if (!row || row.adId) continue;
      await ctx.db.patch(update.id, {
        adId: update.adId,
        adName: update.adName || undefined,
        campaignId: update.campaignId || undefined,
        campaignName: update.campaignName || undefined,
      });
    }
  },
});
