import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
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
import {
  BULK_EMAIL_CONTINUATION_LEASE_MS,
  bulkEmailLimits,
  firstNameFrom,
  groupBulkEmailRecipients,
  isValidRecipientEmail,
  normalizeRecipientEmail,
  pickEmailableContact,
  validateBulkEmailContent,
  validateEmailAttachmentSet,
  type ResolvedSource,
} from "./bulkEmail.lib";
import { recordDealActivity, recordLeadActivity } from "./crmActivity.lib";
import { isRecordArchived } from "./recordArchive.lib";
import { buildFollowUpTaskTitle, isValidTaskDueDate } from "./taskFollowUp.lib";
import { getAuthUserId } from "@convex-dev/auth/server";
import { bulkEmailModuleValidator, type BulkEmailModule } from "./bulkEmailModules.lib";
import { canArchiveLeads } from "./leadArchive.lib";
import { canWriteDeals } from "./dealAccess.lib";
import { canAccessQuote, canViewQuotes, canWriteQuotes } from "./quoteAccess.lib";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import { loadSendableAttachments } from "./emailAttachments";
import { suppressionReasonLabel } from "./forecastEmailSuppression";
import { reclassifyDealOpportunity, reclassifyLeadOpportunity } from "./leadOpportunity.lib";
import { formatLeadNoteDate, getWorkspaceTimeZone } from "./leads";
import {
  canAccessOrganizationManagementModule,
  requireOrganizationManagementAccess,
} from "./organizationManagementAccess";

type BulkEmailTarget = {
  type: "lead" | "deal" | "contact" | "organization";
  id: string;
  contactId?: Id<"crm_contacts">;
};

type Outcome = ResolvedSource<BulkEmailTarget>["outcome"];

const NO_EMAIL = "The linked record has no valid email address.";

async function suppressionFor(ctx: QueryCtx | MutationCtx, email: string) {
  return ctx.db
    .query("crm_forecast_email_suppressions")
    .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", email))
    .unique();
}

async function checked(
  ctx: QueryCtx | MutationCtx,
  email: string,
  name: string,
  company: string,
  target: BulkEmailTarget,
): Promise<Outcome> {
  if (!isValidRecipientEmail(email)) return { kind: "missing", reason: NO_EMAIL };
  const normalized = normalizeRecipientEmail(email);
  const suppression = await suppressionFor(ctx, normalized);
  if (suppression) {
    return { kind: "suppressed", email: normalized, reason: suppressionReasonLabel(suppression.reason) };
  }
  return { kind: "resolved", email: normalized, name, company, target };
}

function leadPersonName(lead: Doc<"crm_leads">) {
  const fromParts = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
  return lead.contactName?.trim() || fromParts || lead.name.trim();
}

const ARCHIVED = "The linked record is archived.";

async function resolveLead(ctx: QueryCtx | MutationCtx, lead: Doc<"crm_leads">): Promise<Outcome> {
  if (isRecordArchived(lead)) return { kind: "missing", reason: ARCHIVED };
  return checked(ctx, lead.email, leadPersonName(lead), lead.company, { type: "lead", id: lead._id });
}

async function contactCompany(ctx: QueryCtx | MutationCtx, contact: Doc<"crm_contacts">) {
  if (contact.organizationId) return (await ctx.db.get(contact.organizationId))?.name ?? "";
  if (contact.accountId) return (await ctx.db.get(contact.accountId))?.name ?? "";
  return "";
}

async function resolveContact(ctx: QueryCtx | MutationCtx, contact: Doc<"crm_contacts">): Promise<Outcome> {
  if (isRecordArchived(contact)) return { kind: "missing", reason: ARCHIVED };
  if (contact.emailOptOut) {
    return isValidRecipientEmail(contact.email)
      ? { kind: "suppressed", email: normalizeRecipientEmail(contact.email), reason: "This contact has opted out of email." }
      : { kind: "missing", reason: NO_EMAIL };
  }
  return checked(ctx, contact.email, contact.fullName, await contactCompany(ctx, contact), {
    type: "contact",
    id: contact._id,
  });
}

async function resolveOrganization(ctx: QueryCtx | MutationCtx, organization: Doc<"crm_organizations">): Promise<Outcome> {
  if (isRecordArchived(organization)) return { kind: "missing", reason: ARCHIVED };
  const contacts = await ctx.db
    .query("crm_contacts")
    .withIndex("by_organizationId", (index) => index.eq("organizationId", organization._id))
    .collect();
  const contact = pickEmailableContact(contacts.filter((item) => !isRecordArchived(item)));
  if (contact) {
    return checked(ctx, contact.email, contact.fullName, organization.name, {
      type: "organization",
      id: organization._id,
      contactId: contact._id,
    });
  }
  return checked(ctx, organization.email, "", organization.name, { type: "organization", id: organization._id });
}

export async function resolveTaskRecipient(
  ctx: QueryCtx | MutationCtx,
  task: Doc<"crm_tasks">,
): Promise<Outcome> {
  return resolveLinkedRecipient(ctx, task.linkedEntityType, task.linkedEntityId);
}

// Resolves a CRM record (lead, deal, contact, organization, demo, account) to one emailable recipient.
export async function resolveLinkedRecipient(
  ctx: QueryCtx | MutationCtx,
  entityType: string,
  id: string,
): Promise<Outcome> {
  switch (entityType) {
    case "lead": {
      const lead = await ctx.db.get(id as Id<"crm_leads">);
      return lead ? resolveLead(ctx, lead) : { kind: "missing", reason: "The linked lead was not found." };
    }
    case "deal": {
      const deal = await ctx.db.get(id as Id<"crm_deals">);
      if (!deal) return { kind: "missing", reason: "The linked deal was not found." };
      if (isRecordArchived(deal)) return { kind: "missing", reason: ARCHIVED };
      if (isValidRecipientEmail(deal.contactEmail)) {
        return checked(ctx, deal.contactEmail, deal.contactName, deal.account, { type: "deal", id: deal._id });
      }
      const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
      return lead ? resolveLead(ctx, lead) : { kind: "missing", reason: NO_EMAIL };
    }
    case "contact": {
      const contact = await ctx.db.get(id as Id<"crm_contacts">);
      return contact ? resolveContact(ctx, contact) : { kind: "missing", reason: "The linked contact was not found." };
    }
    case "organization": {
      const organization = await ctx.db.get(id as Id<"crm_organizations">);
      return organization ? resolveOrganization(ctx, organization) : { kind: "missing", reason: "The linked organization was not found." };
    }
    case "demo": {
      const demo = await ctx.db.get(id as Id<"crm_demos">);
      if (!demo) return { kind: "missing", reason: "The linked demo was not found." };
      const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
      if (contact && isValidRecipientEmail(contact.email)) return resolveContact(ctx, contact);
      const lead = demo.sourceLeadId ? await ctx.db.get(demo.sourceLeadId) : null;
      if (lead && isValidRecipientEmail(lead.email)) return resolveLead(ctx, lead);
      const organization = await ctx.db.get(demo.organizationId);
      return organization ? resolveOrganization(ctx, organization) : { kind: "missing", reason: NO_EMAIL };
    }
    case "quote": {
      // A quote emails the person on its deal (deal contact, then the deal's Lead), else its organization.
      const quote = await ctx.db.get(id as Id<"crm_quotes">);
      if (!quote) return { kind: "missing", reason: "The linked quote was not found." };
      if (isRecordArchived(quote)) return { kind: "missing", reason: ARCHIVED };
      if (quote.sourceDealId) {
        const outcome = await resolveLinkedRecipient(ctx, "deal", quote.sourceDealId);
        if (outcome.kind !== "missing" || !quote.organizationId) return outcome;
      }
      return quote.organizationId
        ? resolveLinkedRecipient(ctx, "organization", quote.organizationId)
        : { kind: "missing", reason: "The quote has no linked deal or organization with an email address." };
    }
    case "account": {
      const contacts = await ctx.db
        .query("crm_contacts")
        .withIndex("by_accountId", (index) => index.eq("accountId", id as Id<"crm_accounts">))
        .collect();
      const account = await ctx.db.get(id as Id<"crm_accounts">);
      if (account && isRecordArchived(account)) return { kind: "missing", reason: ARCHIVED };
      const contact = pickEmailableContact(contacts.filter((item) => !isRecordArchived(item)));
      return contact ? resolveContact(ctx, contact) : { kind: "missing", reason: "The linked account has no contact with an email address." };
    }
    default:
      return { kind: "missing", reason: "This record is not linked to a person or organisation." };
  }
}


const MODULE_TABLE = {
  tasks: "crm_tasks",
  leads: "crm_leads",
  deals: "crm_deals",
  organizations: "crm_organizations",
  contacts: "crm_contacts",
  demos: "crm_demos",
  quotes: "crm_quotes",
} as const;

const MODULE_NOUN: Record<BulkEmailModule, string> = {
  tasks: "tasks",
  leads: "leads",
  deals: "deals",
  organizations: "organizations",
  contacts: "contacts",
  demos: "demos",
  quotes: "quotes",
};

const LINKED_TYPE: Record<Exclude<BulkEmailModule, "tasks">, string> = {
  leads: "lead",
  deals: "deal",
  organizations: "organization",
  contacts: "contact",
  demos: "demo",
  quotes: "quote",
};

export function canEmailFromModule(profileKey: string, module: BulkEmailModule) {
  if (module === "leads") return canArchiveLeads(profileKey);
  if (module === "deals") return canWriteDeals(profileKey);
  if (module === "quotes") return canViewQuotes(profileKey) && canWriteQuotes(profileKey);
  return canAccessOrganizationManagementModule(profileKey, module, "edit");
}

async function sourceLabel(ctx: QueryCtx | MutationCtx, module: BulkEmailModule, doc: Record<string, unknown>) {
  switch (module) {
    case "tasks":
      return String(doc.title ?? "Task");
    case "leads":
      return String(doc.company || doc.name || "Lead");
    case "deals":
      return String(doc.name || doc.account || "Deal");
    case "organizations":
      return String(doc.name ?? "Organization");
    case "contacts":
      return String(doc.fullName ?? "Contact");
    case "demos": {
      const organization = await ctx.db.get(doc.organizationId as Id<"crm_organizations">);
      return `${organization?.name ?? "Demo"} (${String(doc.scheduledDate ?? "")})`;
    }
    case "quotes":
      return `${String(doc.quoteNumber || doc.legacyQuoteNumber || "Quote")} · ${String(doc.organizationName ?? "")}`;
  }
}

async function resolveSources(
  ctx: QueryCtx | MutationCtx,
  module: BulkEmailModule,
  ids: string[],
  maxSources: number,
  actor: Doc<"users">,
) {
  const unique = Array.from(new Set(ids));
  const noun = MODULE_NOUN[module];
  if (!unique.length) throw new ConvexError(`Select at least one of the ${noun} to email.`);
  if (unique.length > maxSources) {
    throw new ConvexError(`Select at most ${maxSources} ${noun} per email.`);
  }
  const table = MODULE_TABLE[module];
  const sources: Array<ResolvedSource<BulkEmailTarget>> = [];
  for (const rawId of unique) {
    const id = ctx.db.normalizeId(table, rawId);
    const doc = id ? ((await ctx.db.get(id)) as (Record<string, unknown> & { _id: string; archivedAt?: string }) | null) : null;
    if (!doc) continue;
    if (module === "tasks" && isRecordArchived(doc)) continue;
    // Quotes stay owner-scoped: salespeople can only email from quotes they can see.
    if (module === "quotes" && !canAccessQuote(actor, doc as unknown as Doc<"crm_quotes">)) continue;
    const outcome =
      module === "tasks"
        ? await resolveTaskRecipient(ctx, doc as unknown as Doc<"crm_tasks">)
        : await resolveLinkedRecipient(ctx, LINKED_TYPE[module], doc._id);
    sources.push({ sourceId: doc._id, sourceLabel: await sourceLabel(ctx, module, doc), outcome });
  }
  return { requestedCount: unique.length, ...groupBulkEmailRecipients(sources) };
}

async function requireEmailActor(ctx: MutationCtx, actorUserId: Id<"users">, module: BulkEmailModule) {
  const actor = await ctx.db.get(actorUserId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  if (!canEmailFromModule(actor.profileKey, module)) {
    throw new ConvexError(`You do not have permission to email from ${MODULE_NOUN[module]}.`);
  }
  return actor;
}

async function requireEmailViewer(ctx: QueryCtx, module: BulkEmailModule) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const actor = await ctx.db.get(userId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  if (!canEmailFromModule(actor.profileKey, module)) {
    throw new ConvexError(`You do not have permission to email from ${MODULE_NOUN[module]}.`);
  }
  return actor;
}

async function buildPreview(ctx: QueryCtx, module: BulkEmailModule, ids: string[], allowLargeBatch?: boolean) {
  const actor = await requireEmailViewer(ctx, module);
  const limits = bulkEmailLimits(allowLargeBatch);
  const resolved = await resolveSources(ctx, module, ids, limits.maxSources, actor);
  const sender = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (index) => index.eq("userId", actor._id))
      .unique();
    return {
      senderEmail: sender?.emailAddress ?? null,
      maxRecipients: limits.maxRecipients,
      recipients: resolved.recipients.map((recipient) => ({
        email: recipient.email,
        name: recipient.name,
        company: recipient.company,
        sourceCount: recipient.sourceIds.length,
      })),
      missing: resolved.missing,
      suppressed: resolved.suppressed,
    };
}

export const previewBulkEmail = query({
  args: {
    module: bulkEmailModuleValidator,
    ids: v.array(v.string()),
    // Emails > Send only: up to 1,000 recipients (bulkEmailLimits).
    allowLargeBatch: v.optional(v.boolean()),
  },
  handler: (ctx, args) => buildPreview(ctx, args.module, args.ids, args.allowLargeBatch),
});

// Kept for the Tasks page; same as previewBulkEmail({ module: "tasks" }).
export const previewTaskBulkEmail = query({
  args: { taskIds: v.array(v.id("crm_tasks")) },
  handler: (ctx, args) => buildPreview(ctx, "tasks", args.taskIds, false),
});

export const prepareBulkEmail = internalMutation({
  args: {
    actorUserId: v.id("users"),
    module: bulkEmailModuleValidator,
    requestKey: v.string(),
    ids: v.array(v.string()),
    subject: v.string(),
    message: v.string(),
    messageDocument: v.optional(v.string()),
    attachmentIds: v.array(v.id("crm_email_attachments")),
    templateId: v.optional(v.id("crm_email_templates")),
    allowLargeBatch: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const actor = await requireEmailActor(ctx, args.actorUserId, args.module);
    const sender = await requireUserEmailSender(ctx, actor);
    const limits = bulkEmailLimits(args.allowLargeBatch);
    const nowMs = Date.now();
    const lease = new Date(nowMs + BULK_EMAIL_CONTINUATION_LEASE_MS).toISOString();
    const requestKey = args.requestKey.trim();
    if (!requestKey || requestKey.length > 100) throw new ConvexError("Invalid email request.");

    const existing = await ctx.db
      .query("crm_bulk_emails")
      .withIndex("by_actor_requestKey", (index) =>
        index.eq("actorUserId", actor._id).eq("requestKey", requestKey),
      )
      .unique();
    // A retried request reuses the stored attachments so the provider payload (and idempotency) is unchanged.
    const attachments = existing
      ? (await Promise.all(existing.attachmentIds.map((id) => ctx.db.get(id)))).filter(
          (attachment): attachment is Doc<"crm_email_attachments"> => attachment !== null,
        )
      : await loadSendableAttachments(ctx, actor._id, args.attachmentIds);
    const attachmentError = validateEmailAttachmentSet(attachments);
    if (attachmentError) throw new ConvexError(attachmentError);
    const attachmentPayload = attachments.map((attachment) => ({
      name: attachment.name,
      storageId: attachment.storageId,
      contentType: attachment.contentType,
    }));
    if (existing) {
      // A chunk is still sending in the background: never run a second sender beside it.
      if (
        existing.status === "sending" &&
        existing.continuingUntil &&
        Date.parse(existing.continuingUntil) > nowMs
      ) {
        return { inProgress: true as const, bulkEmailId: existing._id };
      }
      const pending = (
        await ctx.db
          .query("crm_bulk_email_messages")
          .withIndex("by_bulkEmailId", (index) => index.eq("bulkEmailId", existing._id))
          .collect()
      ).filter((message) => message.status !== "sent");
      // Retried messages go back to pending so later chunks pick them up too.
      const retriedAt = new Date(nowMs).toISOString();
      for (const message of pending) {
        if (message.status === "failed") await ctx.db.patch(message._id, { status: "pending", updatedAt: retriedAt });
      }
      await ctx.db.patch(existing._id, {
        status: "sending",
        failedCount: 0,
        continuingUntil: lease,
        updatedAt: retriedAt,
      });
      return {
        inProgress: false as const,
        bulkEmailId: existing._id,
        templateId: existing.templateId ?? null,
        subject: existing.subject,
        message: existing.message,
        messageDocument: existing.messageDocument,
        sender,
        attachments: attachmentPayload,
        recipients: pending.map((message) => ({
          messageId: message._id,
          email: message.recipientEmail,
          name: message.recipientName,
          company: message.company,
          targetType: message.targetType,
          targetId: message.targetId,
        })),
      };
    }

    const formatted = normalizeEmailContent(args.message, args.messageDocument);
    const content = validateBulkEmailContent(args.subject, formatted.message);
    if (!content.ok) throw new ConvexError(content.error);
    const resolved = await resolveSources(ctx, args.module, args.ids, limits.maxSources, actor);
    if (!resolved.recipients.length) {
      throw new ConvexError(`None of the selected ${MODULE_NOUN[args.module]} has an emailable recipient.`);
    }
    if (resolved.recipients.length > limits.maxRecipients) {
      throw new ConvexError(
        `This selection has ${resolved.recipients.length} recipients. Send to at most ${limits.maxRecipients} at a time.`,
      );
    }

    // Only a template the sender can see is recorded; an unknown or archived one is ignored.
    const template = args.templateId ? await ctx.db.get(args.templateId) : null;
    const templateId =
      template && !template.archivedAt && (template.shared || template.ownerUserId === actor._id)
        ? template._id
        : undefined;

    const now = new Date().toISOString();
    const bulkEmailId = await ctx.db.insert("crm_bulk_emails", {
      requestKey,
      ...(templateId ? { templateId } : {}),
      actorUserId: actor._id,
      sourceModule: args.module,
      subject: content.subject,
      message: content.message,
      messageDocument: formatted.messageDocument,
      attachmentIds: attachments.map((attachment) => attachment._id),
      senderEmail: sender.senderEmail,
      status: "sending",
      requestedCount: resolved.requestedCount,
      recipientCount: resolved.recipients.length,
      excludedCount: resolved.missing.length + resolved.suppressed.length,
      sentCount: 0,
      failedCount: 0,
      continuingUntil: lease,
      createdAt: now,
      updatedAt: now,
    });
    const recipients = [];
    for (const recipient of resolved.recipients) {
      const messageId = await ctx.db.insert("crm_bulk_email_messages", {
        bulkEmailId,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        company: recipient.company,
        targetType: recipient.target.type,
        targetId: recipient.target.id,
        contactId: recipient.target.contactId,
        sourceIds: recipient.sourceIds,
        status: "pending",
        updatedAt: now,
      });
      recipients.push({
        messageId,
        email: recipient.email,
        name: recipient.name,
        company: recipient.company,
        targetType: recipient.target.type,
        targetId: recipient.target.id,
      });
    }
    return {
      inProgress: false as const,
      bulkEmailId,
      templateId: templateId ?? null,
      subject: content.subject,
      message: content.message,
      messageDocument: formatted.messageDocument,
      sender,
      attachments: attachmentPayload,
      recipients,
    };
  },
});

async function applyAcceptedSend(
  ctx: MutationCtx,
  actor: Doc<"users">,
  message: Doc<"crm_bulk_email_messages">,
  subject: string,
  senderEmail: string,
  sentAt: string,
  module: BulkEmailModule,
) {
  const emailData = {
    recipientEmail: message.recipientEmail,
    subject,
    providerEmailId: message.providerEmailId,
    senderEmail,
    bulkEmailId: message.bulkEmailId,
  };
  const audit = (
    eventType: "lead.email_sent" | "deal.email_sent" | "organization.email_sent",
    aggregateType: "lead" | "deal" | "organization",
    aggregateId: string,
    label: string,
  ) =>
    appendAdminAuditEvent(ctx, {
      occurredAt: sentAt,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType,
      aggregateType,
      aggregateId,
      detail: `${actor.fullName} emailed ${label}.`,
      data: emailData,
      metadata: { source: "tasks-bulk-email" },
    });

  if (message.targetType === "lead") {
    const lead = await ctx.db.get(message.targetId as Id<"crm_leads">);
    if (lead) {
      const contactDate = formatLeadNoteDate(new Date(sentAt), await getWorkspaceTimeZone(ctx));
      await ctx.db.patch(lead._id, {
        firstContactDate: lead.firstContactDate || contactDate,
        numberOfTimesContacted: (lead.numberOfTimesContacted ?? 0) + 1,
        updatedAt: sentAt,
        updatedByUserId: actor._id,
      });
      await reclassifyLeadOpportunity(
        ctx,
        lead,
        actor,
        "lead-email-accepted",
        { contacted: true },
        sentAt,
        { contactOnly: true },
      );
      await recordLeadActivity(ctx, lead._id, sentAt, true);
      await audit("lead.email_sent", "lead", lead._id, lead.name || lead.company);
    }
  } else if (message.targetType === "deal") {
    const deal = await ctx.db.get(message.targetId as Id<"crm_deals">);
    if (deal) {
      await ctx.db.patch(deal._id, { lastContactedAt: sentAt, updatedAt: sentAt, updatedByUserId: actor._id });
      await recordDealActivity(ctx, deal._id, sentAt, true);
      await reclassifyDealOpportunity(ctx, deal._id, actor, "deal-email-accepted", { contacted: true }, sentAt, {
        contactOnly: true,
      });
      await audit("deal.email_sent", "deal", deal._id, deal.contactName || deal.account);
    }
  } else if (message.targetType === "organization") {
    const organization = await ctx.db.get(message.targetId as Id<"crm_organizations">);
    if (organization) {
      await ctx.db.patch(organization._id, {
        lastContactAt: sentAt,
        touchpoints: (organization.touchpoints ?? 0) + 1,
        updatedAt: sentAt,
        updatedByUserId: actor._id,
      });
      await audit("organization.email_sent", "organization", organization._id, organization.name);
    }
  }

  const contactId =
    message.targetType === "contact" ? (message.targetId as Id<"crm_contacts">) : message.contactId;
  if (contactId) {
    const contact = await ctx.db.get(contactId);
    if (contact) {
      await ctx.db.patch(contact._id, { lastActivityAt: sentAt, updatedAt: sentAt, updatedByUserId: actor._id });
    }
  }

  if (module !== "tasks") return;
  for (const sourceId of message.sourceIds) {
    const task = await ctx.db.get(sourceId as Id<"crm_tasks">);
    if (!task) continue;
    await appendAdminAuditEvent(ctx, {
      occurredAt: sentAt,
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.email_sent",
      aggregateType: "task",
      aggregateId: task._id,
      detail: `${actor.fullName} emailed ${message.recipientEmail} for task ${task.title}.`,
      data: emailData,
      metadata: { source: "tasks" },
    });
  }
}

export const recordBulkEmailMessageSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    messageId: v.id("crm_bulk_email_messages"),
    providerEmailId: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message) throw new ConvexError("Email record not found.");
    if (message.status === "sent") return { alreadyRecorded: true };
    const bulkEmail = await ctx.db.get(message.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) throw new ConvexError("Email batch not found.");
    const actor = await requireEmailActor(ctx, args.actorUserId, bulkEmail.sourceModule);
    const sentAt = new Date().toISOString();
    await ctx.db.patch(message._id, {
      status: "sent",
      providerEmailId: args.providerEmailId,
      errorMessage: undefined,
      sentAt,
      updatedAt: sentAt,
    });
    // Live progress for large background sends; finalizeBulkEmail recounts exactly.
    await ctx.db.patch(bulkEmail._id, { sentCount: bulkEmail.sentCount + 1, updatedAt: sentAt });
    await applyAcceptedSend(
      ctx,
      actor,
      { ...message, providerEmailId: args.providerEmailId },
      bulkEmail.subject,
      bulkEmail.senderEmail,
      sentAt,
      bulkEmail.sourceModule,
    );
    return { alreadyRecorded: false };
  },
});

export const markBulkEmailMessageFailed = internalMutation({
  args: {
    actorUserId: v.id("users"),
    messageId: v.id("crm_bulk_email_messages"),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || message.status === "sent") return;
    const bulkEmail = await ctx.db.get(message.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) throw new ConvexError("Email batch not found.");
    await requireEmailActor(ctx, args.actorUserId, bulkEmail.sourceModule);
    const failedAt = new Date().toISOString();
    await ctx.db.patch(message._id, {
      status: "failed",
      errorMessage: args.errorMessage.slice(0, 1_000),
      updatedAt: failedAt,
    });
    if (message.status !== "failed") {
      await ctx.db.patch(bulkEmail._id, { failedCount: bulkEmail.failedCount + 1, updatedAt: failedAt });
    }
  },
});

/**
 * Next pending messages of a large background send, with the stored content. Renews the lease so a
 * retry from the browser does not start a second sender while this chunk runs.
 */
export const claimBulkEmailChunk = internalMutation({
  args: { actorUserId: v.id("users"), bulkEmailId: v.id("crm_bulk_emails"), limit: v.number() },
  handler: async (ctx, args) => {
    const bulkEmail = await ctx.db.get(args.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) throw new ConvexError("Email batch not found.");
    const actor = await requireEmailActor(ctx, args.actorUserId, bulkEmail.sourceModule);
    const sender = await requireUserEmailSender(ctx, actor);
    const pending = await ctx.db
      .query("crm_bulk_email_messages")
      .withIndex("by_bulkEmailId_status", (index) =>
        index.eq("bulkEmailId", bulkEmail._id).eq("status", "pending"),
      )
      .take(Math.max(1, Math.min(args.limit, 500)));
    const now = Date.now();
    await ctx.db.patch(bulkEmail._id, {
      continuingUntil: new Date(now + BULK_EMAIL_CONTINUATION_LEASE_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
    const attachments = (await Promise.all(bulkEmail.attachmentIds.map((id) => ctx.db.get(id)))).filter(
      (attachment): attachment is Doc<"crm_email_attachments"> => attachment !== null,
    );
    return {
      inProgress: false as const,
      bulkEmailId: bulkEmail._id,
      templateId: bulkEmail.templateId ?? null,
      subject: bulkEmail.subject,
      message: bulkEmail.message,
      messageDocument: bulkEmail.messageDocument,
      sender,
      attachments: attachments.map((attachment) => ({
        name: attachment.name,
        storageId: attachment.storageId,
        contentType: attachment.contentType,
      })),
      recipients: pending.map((message) => ({
        messageId: message._id,
        email: message.recipientEmail,
        name: message.recipientName,
        company: message.company,
        targetType: message.targetType,
        targetId: message.targetId,
      })),
    };
  },
});

export const releaseBulkEmailLease = internalMutation({
  args: { actorUserId: v.id("users"), bulkEmailId: v.id("crm_bulk_emails") },
  handler: async (ctx, args) => {
    const bulkEmail = await ctx.db.get(args.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) return;
    await ctx.db.patch(bulkEmail._id, { continuingUntil: undefined });
  },
});

/** Marks every still-pending message failed, e.g. when a later chunk cannot issue booking links. */
export const failPendingBulkEmailMessages = internalMutation({
  args: {
    actorUserId: v.id("users"),
    bulkEmailId: v.id("crm_bulk_emails"),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const bulkEmail = await ctx.db.get(args.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) throw new ConvexError("Email batch not found.");
    const pending = await ctx.db
      .query("crm_bulk_email_messages")
      .withIndex("by_bulkEmailId_status", (index) =>
        index.eq("bulkEmailId", bulkEmail._id).eq("status", "pending"),
      )
      .collect();
    const now = new Date().toISOString();
    for (const message of pending) {
      await ctx.db.patch(message._id, {
        status: "failed",
        errorMessage: args.errorMessage.slice(0, 1_000),
        updatedAt: now,
      });
    }
  },
});

/** Live progress of one of the caller's bulk sends (Emails > Send). */
export const getBulkEmailProgress = query({
  args: { bulkEmailId: v.id("crm_bulk_emails") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    return bulkEmailProgress(ctx, userId, args.bulkEmailId);
  },
});

// For bulkEmailActions: self-hosted action-to-query calls do not carry the caller's auth.
export const getBulkEmailProgressForActor = internalQuery({
  args: { actorUserId: v.id("users"), bulkEmailId: v.id("crm_bulk_emails") },
  handler: (ctx, args) => bulkEmailProgress(ctx, args.actorUserId, args.bulkEmailId),
});

async function bulkEmailProgress(ctx: QueryCtx, actorUserId: Id<"users">, bulkEmailId: Id<"crm_bulk_emails">) {
    const bulkEmail = await ctx.db.get(bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== actorUserId) return null;
    const finished = bulkEmail.status !== "sending";
    // Per-recipient details are read once the batch is done, so progress stays a one-row read.
    const messages = finished
      ? await ctx.db
          .query("crm_bulk_email_messages")
          .withIndex("by_bulkEmailId", (index) => index.eq("bulkEmailId", bulkEmail._id))
          .collect()
      : [];
    const sent = messages.filter((message) => message.status === "sent");
    const failed = messages.filter((message) => message.status !== "sent");
    return {
      bulkEmailId: bulkEmail._id,
      status: bulkEmail.status,
      requestedCount: bulkEmail.requestedCount,
      recipientCount: bulkEmail.recipientCount,
      excludedCount: bulkEmail.excludedCount,
      sentCount: bulkEmail.sentCount,
      failedCount: bulkEmail.failedCount,
      pendingCount: Math.max(0, bulkEmail.recipientCount - bulkEmail.sentCount - bulkEmail.failedCount),
      continuingUntil: bulkEmail.continuingUntil ?? null,
      sentSourceIds: Array.from(new Set(sent.flatMap((message) => message.sourceIds))),
      failures: failed.slice(0, 100).map((message) => ({
        email: message.recipientEmail,
        error: message.errorMessage ?? "Not sent.",
      })),
    };
}

export const finalizeBulkEmail = internalMutation({
  args: { actorUserId: v.id("users"), bulkEmailId: v.id("crm_bulk_emails") },
  handler: async (ctx, args) => {
    const bulkEmail = await ctx.db.get(args.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== args.actorUserId) throw new ConvexError("Email batch not found.");
    await requireEmailActor(ctx, args.actorUserId, bulkEmail.sourceModule);
    const messages = await ctx.db
      .query("crm_bulk_email_messages")
      .withIndex("by_bulkEmailId", (index) => index.eq("bulkEmailId", bulkEmail._id))
      .collect();
    const sent = messages.filter((message) => message.status === "sent");
    const failed = messages.filter((message) => message.status !== "sent");
    const status: "sent" | "partially_sent" | "failed" = !sent.length
      ? "failed"
      : failed.length
        ? "partially_sent"
        : "sent";
    await ctx.db.patch(bulkEmail._id, {
      status,
      sentCount: sent.length,
      failedCount: failed.length,
      continuingUntil: undefined,
      updatedAt: new Date().toISOString(),
    });
    return {
      bulkEmailId: bulkEmail._id,
      status,
      requestedCount: bulkEmail.requestedCount,
      excludedCount: bulkEmail.excludedCount,
      sentCount: sent.length,
      failedCount: failed.length,
      sentSourceIds: Array.from(new Set(sent.flatMap((message) => message.sourceIds))),
      failures: failed.map((message) => ({
        email: message.recipientEmail,
        error: message.errorMessage ?? "Not sent.",
      })),
    };
  },
});

// After a bulk email, create one Follow-up task per accepted recipient, linked to that recipient's
// record and owned by the sender. Runs at most once per batch.
export const createBulkEmailFollowUpTasks = mutation({
  args: {
    bulkEmailId: v.id("crm_bulk_emails"),
    dueDate: v.string(),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationManagementAccess(ctx, "tasks", "create");
    const bulkEmail = await ctx.db.get(args.bulkEmailId);
    if (!bulkEmail || bulkEmail.actorUserId !== actor._id) throw new ConvexError("Email batch not found.");
    if (bulkEmail.followUpTasksCreatedAt) return { created: 0, alreadyCreated: true };
    if (bulkEmail.status === "sending") throw new ConvexError("Wait until the email finishes sending.");
    const dueDate = args.dueDate.trim();
    if (!isValidTaskDueDate(dueDate)) throw new ConvexError("Choose a valid follow-up due date.");
    const title = (args.title?.trim() || buildFollowUpTaskTitle(bulkEmail.subject)).slice(0, 200);
    const messages = (
      await ctx.db
        .query("crm_bulk_email_messages")
        .withIndex("by_bulkEmailId", (index) => index.eq("bulkEmailId", bulkEmail._id))
        .collect()
    ).filter((message) => message.status === "sent");
    const now = new Date().toISOString();
    let created = 0;
    for (const message of messages) {
      const taskId = await ctx.db.insert("crm_tasks", {
        title,
        description: `Follow up on the email "${bulkEmail.subject}" sent to ${message.recipientEmail}.`,
        type: "Follow-up",
        status: "To Do",
        priority: "Medium",
        dueDate,
        reminderAt: "",
        ownerUserId: actor._id,
        ownerName: actor.fullName,
        contactName: message.recipientName,
        linkedEntityType: message.targetType,
        linkedEntityId: message.targetId,
        linkedEntityLabel: message.company || message.recipientName || message.recipientEmail,
        isRecurring: false,
        recurrenceRule: "",
        completedAt: "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "task.created",
        aggregateType: "task",
        aggregateId: taskId,
        detail: `Created follow-up task ${title}.`,
        data: { bulkEmailId: bulkEmail._id, sourceModule: bulkEmail.sourceModule, followUp: true },
        metadata: { source: "bulk-email-follow-up" },
      });
      created += 1;
    }
    await ctx.db.patch(bulkEmail._id, { followUpTasksCreatedAt: now, updatedAt: now });
    return { created, alreadyCreated: false };
  },
});
