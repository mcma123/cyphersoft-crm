// New Meta or Google Ads lead-form Leads (and returning Leads re-engaged by a new campaign) are queued
// here; `bucketAlertActions.sendDailyDigest` emails the sales team one summary at 08:00 (crons.ts).
// The state row keeps the last summary.
import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import type { BucketAlertLead } from "./bucketAlerts.lib";
import { bucketUser } from "./leadFormIngest";
import { isAssignableLeadOwner } from "./leadOwnership.lib";

/**
 * Called inside each lead-form ingest mutation with the Leads it created in the bucket (or re-engaged):
 * they wait in the queue for the 08:00 daily summary instead of emailing the team straight away.
 */
export async function noteNewBucketLeads(ctx: MutationCtx, leads: BucketAlertLead[], sourceLabel: string) {
  const queuedAt = new Date().toISOString();
  for (const lead of leads) {
    await ctx.db.insert("lead_bucket_alert_queue", {
      leadId: lead.id,
      name: lead.name,
      organization: lead.organization,
      campaign: lead.campaign,
      sourceLabel,
      ...(lead.returningOwner !== undefined ? { returningOwner: lead.returningOwner } : {}),
      queuedAt,
    });
  }
}

/** Queued Leads for the daily summary, oldest first. */
export const listQueue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("lead_bucket_alert_queue").withIndex("by_queuedAt").take(2000);
    return rows.map((row) => ({
      queueId: row._id,
      id: row.leadId,
      name: row.name,
      organization: row.organization,
      campaign: row.campaign,
      sourceLabel: row.sourceLabel,
      ...(row.returningOwner !== undefined ? { returningOwner: row.returningOwner } : {}),
    }));
  },
});

/** Removes the Leads a daily summary went out for and records it. */
export const clearQueue = internalMutation({
  args: { queueIds: v.array(v.id("lead_bucket_alert_queue")) },
  handler: async (ctx, args) => {
    for (const id of args.queueIds) {
      if (await ctx.db.get(id)) await ctx.db.delete(id);
    }
    const now = new Date().toISOString();
    const state = (await ctx.db.query("lead_bucket_alert_state").take(1))[0] ?? null;
    const values = { pendingMetaLeads: 0, updatedAt: now, lastAlertAt: now, lastAlertCount: args.queueIds.length };
    if (state) await ctx.db.patch(state._id, values);
    else await ctx.db.insert("lead_bucket_alert_state", values);
  },
});

/** Who gets the alert (active sales users other than the bucket, with an email set up) and the bucket size. */
export const getAlertPayload = internalQuery({
  args: {},
  handler: async (ctx) => {
    const bucket = await bucketUser(ctx);
    if (!bucket) return null;
    const bucketLeads = await ctx.db
      .query("crm_leads")
      .withIndex("by_ownerUserId", (index) => index.eq("ownerUserId", bucket._id))
      .collect();
    const users = (await ctx.db.query("users").collect()).filter(
      (user) => user._id !== bucket._id && isAssignableLeadOwner(user),
    );
    const recipients = await Promise.all(
      users.map(async (user) => {
        const settings = await ctx.db
          .query("user_email_settings")
          .withIndex("by_userId", (index) => index.eq("userId", user._id))
          .unique();
        return { userId: user._id, name: user.fullName, email: settings?.emailAddress ?? null };
      }),
    );
    return {
      bucketName: bucket.fullName,
      bucketTotal: bucketLeads.filter((lead) => !lead.archivedAt).length,
      recipients,
    };
  },
});

/** Non-archived bucket Leads with this Lead Source, oldest first, as named in a catch-up alert. */
export const listBucketLeadsBySource = internalQuery({
  args: { leadSource: v.string() },
  handler: async (ctx, args): Promise<BucketAlertLead[]> => {
    const bucket = await bucketUser(ctx);
    if (!bucket) return [];
    const leads = (
      await ctx.db
        .query("crm_leads")
        .withIndex("by_ownerUserId", (index) => index.eq("ownerUserId", bucket._id))
        .collect()
    )
      .filter((lead) => !lead.archivedAt && lead.leadSource === args.leadSource)
      .sort((left, right) => (left.createdAt ?? "").localeCompare(right.createdAt ?? ""));
    const campaignByLead = new Map<string, string>();
    for (const table of ["meta_lead_form_submissions", "google_lead_form_submissions"] as const) {
      for (const row of await ctx.db.query(table).collect()) {
        if (row.leadId && row.campaign) campaignByLead.set(String(row.leadId), row.campaign);
      }
    }
    return leads.map((lead) => ({
      id: String(lead._id),
      name: [lead.firstName, lead.lastName].map((part) => (part ?? "").trim()).filter(Boolean).join(" ") || (lead.email ?? "").trim(),
      organization: (lead.company ?? "").trim(),
      campaign: campaignByLead.get(String(lead._id)) ?? "",
    }));
  },
});

export const getState = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("lead_bucket_alert_state").take(1))[0] ?? null,
});
