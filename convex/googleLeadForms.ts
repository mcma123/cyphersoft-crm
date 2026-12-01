// Google Ads lead-form submissions → Leads owned by the "bucket" user. The Node action
// `googleIntelligenceActions.syncLeadForms` reads `lead_form_submission_data` through the Lead
// Intelligence connection every 10 minutes (crons.ts) and hands mapped rows to `ingestSubmissions`.
// Sales users then filter Lead Owner = bucket and reassign leads to themselves.
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  GOOGLE_LEAD_FORM_DATA_SOURCE,
  GOOGLE_LEAD_FORM_SOURCE,
} from "./googleLeadForms.lib";
import { noteNewBucketLeads } from "./bucketAlerts";
import { bucketUser, bucketUsername, ingestLeadFormSubmissions, leadFormSubmissionValidator, MAX_INGEST_BATCH } from "./leadFormIngest";

/** Everything the sync action needs, or a reason it should not run. */
export const getSyncContext = internalQuery({
  args: {},
  handler: async (ctx) => {
    const connection = (await ctx.db.query("google_intelligence_connections").take(1))[0] ?? null;
    if (!connection) return { ready: false as const, reason: "Google is not connected." };
    if (connection.status !== "connected" || !connection.selectedAdsCustomerId) {
      return { ready: false as const, reason: "Google Ads is not connected or no Ads account is selected." };
    }
    const owner = await bucketUser(ctx);
    if (!owner) {
      return { ready: false as const, reason: `The lead bucket user "${bucketUsername()}" is missing or inactive.` };
    }
    const latest = await ctx.db.query("google_lead_form_submissions").withIndex("by_submittedAt").order("desc").first();
    return {
      ready: true as const,
      connection,
      customerId: connection.selectedAdsCustomerId,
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
      leadSource: GOOGLE_LEAD_FORM_SOURCE,
      dataSource: GOOGLE_LEAD_FORM_DATA_SOURCE,
      label: GOOGLE_LEAD_FORM_DATA_SOURCE,
      auditSource: "google-lead-form",
      alreadyProcessed: async (submissionId) =>
        Boolean(
          await ctx.db
            .query("google_lead_form_submissions")
            .withIndex("by_submissionId", (index) => index.eq("submissionId", submissionId))
            .first(),
        ),
      recordProcessed: (row) => ctx.db.insert("google_lead_form_submissions", row),
    });
    // Every new bucket lead emails the sales team (bucketAlerts.ts).
    const { createdLeads, ...counts } = result;
    await noteNewBucketLeads(ctx, createdLeads, GOOGLE_LEAD_FORM_DATA_SOURCE);
    return counts;
  },
});

export const recordSyncResult = internalMutation({
  args: { connectionId: v.id("google_intelligence_connections"), error: v.optional(v.string()) },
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
