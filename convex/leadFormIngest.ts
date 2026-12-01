// Shared lead-form ingestion for Google Ads (googleLeadForms.ts) and Meta (metaLeadForms.ts):
// each submission becomes a New Lead owned by the "bucket" user, or a note on the existing Lead with
// the same email or phone. An existing Lead coming back through a new campaign is re-engaged: it goes
// back to New (restored if archived) and is named in the sales-team alert. Each provider keeps its own
// submissions table so every id is handled once.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import type { BucketAlertLead } from "./bucketAlerts.lib";
import { recordLeadActivity } from "./crmActivity.lib";
import { normalizeEmail, normalizePhone } from "./importDeduplication.lib";
import { leadScoreForRatingAndStatus } from "./leadImport.lib";
import { canonicalizeLeadInput } from "./leads";
import { campaignTag, isLeadReengagement, reengagedLeadStatus } from "./leadFormReengage.lib";
import { normalizeProvince } from "./province.lib";
import { loadOptions } from "./dropdownOptions";
import { ensurePrimaryLeadOpportunity } from "./leadOpportunity.lib";
import { activeOpportunityLeadStatuses } from "./leadOpportunityRules.lib";
import { isAssignableLeadOwner } from "./leadOwnership.lib";
import { hasLeadFormIdentity, leadFormDescription, leadFormNoteText, type LeadFormSubmission } from "./googleLeadForms.lib";

export const MAX_INGEST_BATCH = 100;

export const leadFormSubmissionValidator = v.object({
  submissionId: v.string(),
  submittedAt: v.string(),
  submittedLabel: v.string(),
  campaign: v.string(),
  campaignName: v.string(),
  firstName: v.string(),
  lastName: v.string(),
  email: v.string(),
  phone: v.string(),
  company: v.string(),
  title: v.string(),
  streetAddress: v.string(),
  state: v.string(),
  answers: v.array(v.string()),
  metaAd: v.optional(
    v.object({ id: v.string(), name: v.string(), campaignId: v.string(), campaignName: v.string() }),
  ),
});

export function bucketUsername() {
  return process.env.GOOGLE_LEAD_FORM_OWNER_USERNAME?.trim() || "bucket";
}

export async function bucketUser(ctx: QueryCtx | MutationCtx) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_username", (index) => index.eq("username", bucketUsername()))
    .first();
  return user && isAssignableLeadOwner(user) ? user : null;
}

/** Email/phone → existing lead, the same identities the duplicate rule uses. */
async function existingLeadsByContact(ctx: MutationCtx) {
  const byKey = new Map<string, Id<"crm_leads">>();
  for (const lead of await ctx.db.query("crm_leads").collect()) {
    const email = normalizeEmail(lead.email);
    if (email && !byKey.has(`email:${email}`)) byKey.set(`email:${email}`, lead._id);
    for (const value of [lead.phone, lead.mobile]) {
      const phone = normalizePhone(value);
      if (phone && !byKey.has(`phone:${phone}`)) byKey.set(`phone:${phone}`, lead._id);
    }
  }
  return byKey;
}

function contactKeys(submission: LeadFormSubmission) {
  const keys: string[] = [];
  const email = normalizeEmail(submission.email);
  if (email) keys.push(`email:${email}`);
  const phone = normalizePhone(submission.phone);
  if (phone) keys.push(`phone:${phone}`);
  return keys;
}

export type ProcessedSubmission = {
  submissionId: string;
  submittedAt: string;
  campaign?: string;
  processedAt: string;
  outcome: "created" | "duplicate" | "skipped";
  leadId?: Id<"crm_leads">;
  // Meta only (meta_lead_form_submissions): the exact ad the submission came from.
  adId?: string;
  adName?: string;
  campaignId?: string;
  campaignName?: string;
};

export type LeadFormSource = {
  // Lead Source dropdown value ("Google ads", "Meta") and the lead's data source label.
  leadSource: string;
  dataSource: string;
  // "Google Ads lead form" / "Meta lead form": note author and audit wording.
  label: string;
  auditSource: string;
  alreadyProcessed: (submissionId: string) => Promise<boolean>;
  recordProcessed: (row: ProcessedSubmission) => Promise<unknown>;
};

/** Campaigns this Lead has already come in through, on either provider's lead forms. */
async function previousLeadCampaigns(ctx: MutationCtx, leadId: Id<"crm_leads">) {
  const campaigns: (string | undefined)[] = [];
  for (const table of ["meta_lead_form_submissions", "google_lead_form_submissions"] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex("by_leadId", (index) => index.eq("leadId", leadId))
      .collect();
    campaigns.push(...rows.map((row) => row.campaign));
  }
  return campaigns;
}

function alertLeadName(firstName: string | undefined, lastName: string | undefined, email: string | undefined) {
  return [firstName, lastName].map((part) => (part ?? "").trim()).filter(Boolean).join(" ") || (email ?? "").trim();
}

/**
 * Puts an existing Lead back in front of the sales team after it came in again through a new campaign:
 * status New (Converted Leads keep theirs), restored if archived, primary opportunity ensured, and
 * audited. The owner is kept. Returns the Lead as named in the bucket alert.
 */
export async function reengageLead(
  ctx: MutationCtx,
  lead: Doc<"crm_leads">,
  details: { campaign: string; label: string; auditSource: string; submissionId: string },
  actor: Doc<"users">,
  now: string,
): Promise<BucketAlertLead> {
  const status = reengagedLeadStatus(lead.status);
  await ctx.db.patch(lead._id, {
    status,
    leadStatus: status,
    score: leadScoreForRatingAndStatus(lead.rating ?? "", status),
    archivedAt: undefined,
    archivedByUserId: undefined,
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  const updated = await ctx.db.get(lead._id);
  if (updated && activeOpportunityLeadStatuses.has(updated.status)) {
    await ensurePrimaryLeadOpportunity(ctx, updated, actor, now);
  }
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "lead.reengaged",
    aggregateType: "lead",
    aggregateId: lead._id,
    detail: `Lead came in again from a ${details.label}${details.campaign ? ` (${details.campaign})` : ""} and was marked ${status}.`,
    data: {
      submissionId: details.submissionId,
      campaign: details.campaign || null,
      previousStatus: lead.status,
      status,
      restored: Boolean(lead.archivedAt),
    },
    metadata: { source: details.auditSource },
  });
  return {
    id: String(lead._id),
    name: alertLeadName(lead.firstName, lead.lastName, lead.email),
    organization: (lead.company ?? "").trim(),
    campaign: details.campaign.trim(),
    returningOwner: (lead.ownerName ?? "").trim() || "Unassigned",
  };
}

export async function ingestLeadFormSubmissions(
  ctx: MutationCtx,
  submissions: LeadFormSubmission[],
  source: LeadFormSource,
) {
  const owner = await bucketUser(ctx);
  if (!owner) throw new ConvexError(`The lead bucket user "${bucketUsername()}" is missing or inactive.`);
  const byContact = await existingLeadsByContact(ctx);
  const tagOptions = await loadOptions(ctx, "tag");
  const result = { created: 0, duplicates: 0, reengaged: 0, skipped: 0 };
  // Named in the sales-team bucket alert (bucketAlerts.ts) by the provider's ingest mutation:
  // new bucket Leads and existing Leads re-engaged by a new campaign.
  const createdLeads: BucketAlertLead[] = [];
  // New leads get the automatic booking email (bookingLinks.ts) when it is switched on.
  const automation = (await ctx.db.query("booking_automation_settings").take(1))[0];

  for (const submission of submissions) {
    if (await source.alreadyProcessed(submission.submissionId)) continue;
    const now = new Date().toISOString();
    const record = {
      submissionId: submission.submissionId,
      submittedAt: submission.submittedAt || now,
      campaign: submission.campaignName || submission.campaign || undefined,
      processedAt: now,
      ...(submission.metaAd?.id
        ? {
            adId: submission.metaAd.id,
            adName: submission.metaAd.name || undefined,
            campaignId: submission.metaAd.campaignId || undefined,
            campaignName: submission.metaAd.campaignName || undefined,
          }
        : {}),
    };

    if (!hasLeadFormIdentity(submission)) {
      await source.recordProcessed({ ...record, outcome: "skipped" });
      result.skipped++;
      continue;
    }

    const keys = contactKeys(submission);
    const existingId = keys.map((key) => byContact.get(key)).find(Boolean);
    const existing = existingId ? await ctx.db.get(existingId) : null;
    if (existing) {
      const campaign = submission.campaignName || submission.campaign || "";
      const reengaged = isLeadReengagement(await previousLeadCampaigns(ctx, existing._id), campaign);
      await ctx.db.patch(existing._id, {
        notes: [
          ...existing.notes,
          { date: now.slice(0, 10), text: leadFormNoteText(submission, source.label), authorUserId: owner._id, authorName: source.label, createdAt: now },
        ],
        updatedAt: now,
      });
      await recordLeadActivity(ctx, existing._id, now);
      if (reengaged) {
        const latest = await ctx.db.get(existing._id);
        if (latest) {
          createdLeads.push(
            await reengageLead(
              ctx,
              latest,
              { campaign, label: source.label, auditSource: source.auditSource, submissionId: submission.submissionId },
              owner,
              now,
            ),
          );
          result.reengaged++;
        }
      }
      await source.recordProcessed({ ...record, outcome: "duplicate", leadId: existing._id });
      result.duplicates++;
      continue;
    }

    const lead = await canonicalizeLeadInput(
      ctx,
      {
        firstName: submission.firstName,
        lastName: submission.lastName,
        company: submission.company,
        email: submission.email,
        phone: submission.phone || undefined,
        title: submission.title || undefined,
        streetAddress: submission.streetAddress || undefined,
        // Province names ("Free State"), so Region matches; the campaign picks the Tag.
        state: normalizeProvince(submission.state).state || undefined,
        tag: campaignTag(submission.campaignName || submission.campaign || "", tagOptions),
        leadSource: source.leadSource,
        leadStatus: "New",
        dataSource: source.dataSource,
        description: leadFormDescription(submission, source.label),
      },
      owner.fullName,
      { requireCompany: false, ownershipMode: "actor" },
    );
    const leadId = await ctx.db.insert("crm_leads", {
      ...lead,
      lastContactDate: undefined,
      leadOwner: owner.fullName,
      ownerName: owner.fullName,
      ownerUserId: owner._id,
      notes: [],
      receivedAt: record.submittedAt,
      createdAt: now,
      updatedAt: now,
      createdByUserId: owner._id,
      updatedByUserId: owner._id,
    });
    for (const key of keys) byContact.set(key, leadId);
    const created = await ctx.db.get(leadId);
    if (created && activeOpportunityLeadStatuses.has(created.status)) {
      await ensurePrimaryLeadOpportunity(ctx, created, owner, now);
    }
    await appendAdminAuditEvent(ctx, {
      occurredAt: now,
      actorUserId: owner._id,
      actorDisplayName: owner.fullName,
      eventType: "lead.created",
      aggregateType: "lead",
      aggregateId: leadId,
      detail: `Lead created from a ${source.label}${submission.campaignName ? ` (${submission.campaignName})` : ""}.`,
      data: { submissionId: submission.submissionId, campaign: submission.campaignName || null },
      metadata: { source: source.auditSource },
    });
    await source.recordProcessed({ ...record, outcome: "created", leadId });
    if (automation?.enabled) {
      await ctx.scheduler.runAfter(0, internal.bookingLinkActions.sendForNewLead, { leadId });
    }
    result.created++;
    createdLeads.push({
      id: String(leadId),
      name: [submission.firstName, submission.lastName].map((part) => part.trim()).filter(Boolean).join(" ") || submission.email.trim(),
      organization: submission.company.trim(),
      campaign: submission.campaignName.trim(),
    });
  }
  return { ...result, createdLeads };
}
