// WhatsApp > Send: recipients, preview, and the bulk send engine (like bulkEmails.ts, but every
// message is an approved WhatsApp template sent through Zernio by whatsappActions.ts).
import { getAuthUserId } from "@convex-dev/auth/server";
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
import { groupBulkEmailRecipients, type ResolvedSource } from "./bulkEmail.lib";
import { canEmailFromModule } from "./bulkEmails";
import { recordDealActivity, recordLeadActivity } from "./crmActivity.lib";
import { clampRecipientSearchLimit, recipientSortDate } from "./emailRecipients.lib";
import { loadMatches, matchArgs } from "./emailRecipients";
import { reclassifyDealOpportunity, reclassifyLeadOpportunity } from "./leadOpportunity.lib";
import { formatLeadNoteDate, getWorkspaceTimeZone } from "./leads";
import { isRecordArchived } from "./recordArchive.lib";
import { requireOrganizationManagementAccess } from "./organizationManagementAccess";
import { buildFollowUpTaskTitle, isValidTaskDueDate } from "./taskFollowUp.lib";
import {
  firstWhatsAppNumber,
  MAX_WHATSAPP_RECIPIENTS,
  validateParamMapping,
  WHATSAPP_CONTINUATION_LEASE_MS,
  type WhatsAppParamMapping,
  type WhatsAppRecipientModule,
  type WhatsAppTemplateComponent,
} from "./whatsapp.lib";
import { mirrorBulkMessageToThread } from "./whatsappThreads.lib";

export const whatsappModuleValidator = v.union(
  v.literal("leads"),
  v.literal("deals"),
  v.literal("contacts"),
  v.literal("organizations"),
);

export const paramMappingValidator = v.array(
  v.object({
    field: v.union(
      v.literal("first_name"),
      v.literal("name"),
      v.literal("company"),
      v.literal("sender_name"),
      v.literal("booking_link"),
      v.literal("custom"),
    ),
    customValue: v.optional(v.string()),
  }),
);

type Target = { type: "lead" | "deal" | "contact" | "organization"; id: string; contactId?: Id<"crm_contacts">; email?: string };
type Outcome = ResolvedSource<Target>["outcome"];

const NO_NUMBER = "No WhatsApp number (mobile or phone) on the record.";
const ARCHIVED = "The record is archived.";
const TABLE = { leads: "crm_leads", deals: "crm_deals", contacts: "crm_contacts", organizations: "crm_organizations" } as const;
const NOUN: Record<WhatsAppRecipientModule, string> = {
  leads: "leads",
  deals: "deals",
  contacts: "contacts",
  organizations: "organizations",
};
const LINKED: Record<WhatsAppRecipientModule, "lead" | "deal" | "contact" | "organization"> = {
  leads: "lead",
  deals: "deal",
  contacts: "contact",
  organizations: "organization",
};

// ---------------------------------------------------------------------------------------------
// Access

/** Admins and Sales Managers choose the WhatsApp number and manage opt-outs. */
export function canManageWhatsApp(profileKey: string) {
  return profileKey === "admin" || profileKey === "sales_manager";
}

export async function requireViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const actor = await ctx.db.get(userId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  return actor;
}

async function requireSender(ctx: QueryCtx | MutationCtx, actorUserId: Id<"users">, module: WhatsAppRecipientModule) {
  const actor = await ctx.db.get(actorUserId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  if (!canEmailFromModule(actor.profileKey, module)) {
    throw new ConvexError(`You do not have permission to message ${NOUN[module]}.`);
  }
  return actor;
}

// ---------------------------------------------------------------------------------------------
// Record -> WhatsApp number

async function optOutFor(ctx: QueryCtx | MutationCtx, phone: string) {
  return ctx.db
    .query("crm_whatsapp_opt_outs")
    .withIndex("by_phone", (index) => index.eq("phone", phone))
    .first();
}

async function checked(
  ctx: QueryCtx | MutationCtx,
  phone: string | null,
  name: string,
  company: string,
  target: Target,
): Promise<Outcome> {
  if (!phone) return { kind: "missing", reason: NO_NUMBER };
  if (await optOutFor(ctx, phone)) {
    return { kind: "suppressed", email: phone, reason: "This number has opted out of WhatsApp messages." };
  }
  // groupBulkEmailRecipients de-duplicates on `email`; here that is the WhatsApp number.
  return { kind: "resolved", email: phone, name, company, target };
}

function leadName(lead: Doc<"crm_leads">) {
  const fromParts = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
  return lead.contactName?.trim() || fromParts || lead.name.trim();
}

async function resolveLead(ctx: QueryCtx | MutationCtx, lead: Doc<"crm_leads">, as?: Target): Promise<Outcome> {
  if (isRecordArchived(lead)) return { kind: "missing", reason: ARCHIVED };
  return checked(
    ctx,
    firstWhatsAppNumber(lead.mobile, lead.phone),
    leadName(lead),
    lead.company,
    as ?? { type: "lead", id: lead._id, email: lead.email || undefined },
  );
}

async function contactCompany(ctx: QueryCtx | MutationCtx, contact: Doc<"crm_contacts">) {
  if (contact.organizationId) return (await ctx.db.get(contact.organizationId))?.name ?? "";
  if (contact.accountId) return (await ctx.db.get(contact.accountId))?.name ?? "";
  return "";
}

const contactNumber = (contact: Doc<"crm_contacts">) =>
  firstWhatsAppNumber(contact.whatsapp, contact.mobile, contact.phone);

export async function resolveWhatsAppRecipient(
  ctx: QueryCtx | MutationCtx,
  type: "lead" | "deal" | "contact" | "organization",
  id: string,
): Promise<Outcome> {
  switch (type) {
    case "lead": {
      const lead = await ctx.db.get(id as Id<"crm_leads">);
      return lead ? resolveLead(ctx, lead) : { kind: "missing", reason: "The lead was not found." };
    }
    case "deal": {
      // Deals have no phone of their own: use their Lead's number.
      const deal = await ctx.db.get(id as Id<"crm_deals">);
      if (!deal) return { kind: "missing", reason: "The deal was not found." };
      if (isRecordArchived(deal)) return { kind: "missing", reason: ARCHIVED };
      const lead = deal.sourceLeadId ? await ctx.db.get(deal.sourceLeadId) : null;
      if (!lead) return { kind: "missing", reason: NO_NUMBER };
      const outcome = await resolveLead(ctx, lead, {
        type: "deal",
        id: deal._id,
        email: deal.contactEmail || lead.email || undefined,
      });
      return outcome.kind === "resolved"
        ? { ...outcome, name: deal.contactName?.trim() || outcome.name, company: deal.account || outcome.company }
        : outcome;
    }
    case "contact": {
      const contact = await ctx.db.get(id as Id<"crm_contacts">);
      if (!contact) return { kind: "missing", reason: "The contact was not found." };
      if (isRecordArchived(contact)) return { kind: "missing", reason: ARCHIVED };
      return checked(ctx, contactNumber(contact), contact.fullName, await contactCompany(ctx, contact), {
        type: "contact",
        id: contact._id,
        email: contact.email || undefined,
      });
    }
    case "organization": {
      const organization = await ctx.db.get(id as Id<"crm_organizations">);
      if (!organization) return { kind: "missing", reason: "The organization was not found." };
      if (isRecordArchived(organization)) return { kind: "missing", reason: ARCHIVED };
      // The organization's contact with a number (primary first), else the organization's own phone.
      const contacts = (
        await ctx.db
          .query("crm_contacts")
          .withIndex("by_organizationId", (index) => index.eq("organizationId", organization._id))
          .collect()
      )
        .filter((contact) => !isRecordArchived(contact) && contactNumber(contact))
        .sort((a, b) => Number(Boolean(b.isPrimaryForOrganization)) - Number(Boolean(a.isPrimaryForOrganization)));
      const contact = contacts[0];
      if (contact) {
        return checked(ctx, contactNumber(contact), contact.fullName, organization.name, {
          type: "organization",
          id: organization._id,
          contactId: contact._id,
          email: contact.email || undefined,
        });
      }
      return checked(ctx, firstWhatsAppNumber(organization.phone), "", organization.name, {
        type: "organization",
        id: organization._id,
        email: organization.email || undefined,
      });
    }
  }
}

function sourceLabel(module: WhatsAppRecipientModule, doc: Record<string, unknown>) {
  if (module === "leads") return String(doc.company || doc.name || "Lead");
  if (module === "deals") return String(doc.name || doc.account || "Deal");
  if (module === "organizations") return String(doc.name ?? "Organization");
  return String(doc.fullName ?? "Contact");
}

async function resolveSources(ctx: QueryCtx | MutationCtx, module: WhatsAppRecipientModule, ids: string[]) {
  const unique = Array.from(new Set(ids));
  if (!unique.length) throw new ConvexError(`Select at least one of the ${NOUN[module]} to message.`);
  if (unique.length > MAX_WHATSAPP_RECIPIENTS * 2) {
    throw new ConvexError(`Select at most ${MAX_WHATSAPP_RECIPIENTS * 2} ${NOUN[module]} per send.`);
  }
  const sources: Array<ResolvedSource<Target>> = [];
  for (const rawId of unique) {
    const id = ctx.db.normalizeId(TABLE[module], rawId);
    const doc = id ? ((await ctx.db.get(id)) as (Record<string, unknown> & { _id: string }) | null) : null;
    if (!doc) continue;
    sources.push({
      sourceId: doc._id,
      sourceLabel: sourceLabel(module, doc),
      outcome: await resolveWhatsAppRecipient(ctx, LINKED[module], doc._id),
    });
  }
  return { requestedCount: unique.length, ...groupBulkEmailRecipients(sources) };
}

// ---------------------------------------------------------------------------------------------
// Recipient picker (same filters, sorts and "Only mine" as Emails > Send)

const pickerArgs = { ...matchArgs, module: whatsappModuleValidator };

export const searchRecipients = query({
  args: { ...pickerArgs, limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { sort, matches } = await loadMatches(ctx, args);
    const shown = matches.slice(0, clampRecipientSearchLimit(args.limit));
    const records = await Promise.all(
      shown.map(async (record) => {
        const outcome = await resolveWhatsAppRecipient(ctx, LINKED[args.module], record.id);
        return {
          id: record.id,
          name: record.name,
          company: record.company,
          phone: outcome.kind === "resolved" ? outcome.email : null,
          optedOut: outcome.kind === "suppressed",
          ownerName: record.ownerName,
          sortedAt: sort === "name" ? null : recipientSortDate(record, sort),
        };
      }),
    );
    return { records, truncated: matches.length > shown.length, total: matches.length };
  },
});

/** Ids of every match with a WhatsApp number that has not opted out ("Select all matching"). */
export const listRecipientIds = query({
  args: pickerArgs,
  handler: async (ctx, args) => {
    const { matches } = await loadMatches(ctx, args);
    if (matches.length > MAX_WHATSAPP_RECIPIENTS * 2) {
      return { total: matches.length, ids: [] as string[], skipped: 0, tooMany: true };
    }
    const outcomes = await Promise.all(
      matches.map((record) => resolveWhatsAppRecipient(ctx, LINKED[args.module], record.id)),
    );
    const ids = matches.filter((_, index) => outcomes[index].kind === "resolved").map((record) => record.id);
    return { total: matches.length, ids, skipped: matches.length - ids.length, tooMany: false };
  },
});

/** Who would get the message, who is skipped and why, and the sending number. */
export const previewWhatsAppSend = query({
  args: { module: whatsappModuleValidator, ids: v.array(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    await requireSender(ctx, viewer._id, args.module);
    const resolved = await resolveSources(ctx, args.module, args.ids);
    const settings = await ctx.db.query("crm_whatsapp_settings").first();
    return {
      account: settings ? { label: settings.accountLabel, phoneNumber: settings.phoneNumber ?? null } : null,
      senderName: viewer.fullName,
      maxRecipients: MAX_WHATSAPP_RECIPIENTS,
      recipients: resolved.recipients.map((recipient) => ({
        phone: recipient.email,
        name: recipient.name,
        company: recipient.company,
        sourceCount: recipient.sourceIds.length,
      })),
      missing: resolved.missing,
      optedOut: resolved.suppressed.map((item) => ({ ...item, phone: item.email })),
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Send engine (called by whatsappActions.ts)

type PreparedRecipient = {
  messageId: Id<"crm_whatsapp_messages">;
  phone: string;
  name: string;
  company: string;
  email: string | null;
  targetType: string;
  targetId: string;
};

function preparedRecipient(message: Doc<"crm_whatsapp_messages">): PreparedRecipient {
  return {
    messageId: message._id,
    phone: message.phone,
    name: message.recipientName,
    company: message.company,
    email: message.recipientEmail ?? null,
    targetType: message.targetType,
    targetId: message.targetId,
  };
}

function preparedSend(send: Doc<"crm_whatsapp_sends">, recipients: PreparedRecipient[]) {
  return {
    inProgress: false as const,
    sendId: send._id,
    accountId: send.accountId,
    templateName: send.templateName,
    templateLanguage: send.templateLanguage,
    templateComponents: send.templateComponents,
    paramMapping: send.paramMapping as WhatsAppParamMapping[],
    senderName: send.senderName,
    recipients,
  };
}

export const prepareWhatsAppSend = internalMutation({
  args: {
    actorUserId: v.id("users"),
    module: whatsappModuleValidator,
    requestKey: v.string(),
    ids: v.array(v.string()),
    templateName: v.string(),
    templateLanguage: v.string(),
    templateComponents: v.string(),
    paramMapping: paramMappingValidator,
  },
  handler: async (ctx, args) => {
    const actor = await requireSender(ctx, args.actorUserId, args.module);
    const settings = await ctx.db.query("crm_whatsapp_settings").first();
    if (!settings) {
      throw new ConvexError("No WhatsApp number is connected yet. Choose one in WhatsApp > Settings.");
    }
    const requestKey = args.requestKey.trim();
    if (!requestKey || requestKey.length > 100) throw new ConvexError("Invalid send request.");
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const lease = new Date(nowMs + WHATSAPP_CONTINUATION_LEASE_MS).toISOString();

    const existing = await ctx.db
      .query("crm_whatsapp_sends")
      .withIndex("by_actor_requestKey", (index) => index.eq("actorUserId", actor._id).eq("requestKey", requestKey))
      .unique();
    if (existing) {
      if (existing.status === "sending" && existing.continuingUntil && Date.parse(existing.continuingUntil) > nowMs) {
        return { inProgress: true as const, sendId: existing._id };
      }
      // Retry: failed messages go back to pending; sent ones are never sent twice.
      const open = (
        await ctx.db
          .query("crm_whatsapp_messages")
          .withIndex("by_sendId", (index) => index.eq("sendId", existing._id))
          .collect()
      ).filter((message) => message.status === "pending" || message.status === "failed");
      for (const message of open) {
        if (message.status === "failed") {
          await ctx.db.patch(message._id, { status: "pending", errorCode: undefined, errorMessage: undefined, updatedAt: now });
        }
      }
      await ctx.db.patch(existing._id, { status: "sending", failedCount: 0, continuingUntil: lease, updatedAt: now });
      return preparedSend(existing, open.map(preparedRecipient));
    }

    let components: WhatsAppTemplateComponent[];
    try {
      components = JSON.parse(args.templateComponents) as WhatsAppTemplateComponent[];
    } catch {
      throw new ConvexError("The template could not be read. Reload the templates and try again.");
    }
    const mappingError = validateParamMapping({ components }, args.paramMapping);
    if (mappingError) throw new ConvexError(mappingError);
    const resolved = await resolveSources(ctx, args.module, args.ids);
    if (!resolved.recipients.length) {
      throw new ConvexError(`None of the selected ${NOUN[args.module]} has a WhatsApp number.`);
    }
    if (resolved.recipients.length > MAX_WHATSAPP_RECIPIENTS) {
      throw new ConvexError(
        `This selection has ${resolved.recipients.length} people. Send to at most ${MAX_WHATSAPP_RECIPIENTS} at a time.`,
      );
    }

    const sendId = await ctx.db.insert("crm_whatsapp_sends", {
      requestKey,
      actorUserId: actor._id,
      sourceModule: args.module,
      accountId: settings.accountId,
      templateName: args.templateName,
      templateLanguage: args.templateLanguage,
      templateComponents: args.templateComponents,
      paramMapping: args.paramMapping,
      senderName: actor.fullName,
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
    const recipients: PreparedRecipient[] = [];
    for (const recipient of resolved.recipients) {
      const messageId = await ctx.db.insert("crm_whatsapp_messages", {
        sendId,
        actorUserId: actor._id,
        phone: recipient.email,
        recipientName: recipient.name,
        company: recipient.company,
        ...(recipient.target.email ? { recipientEmail: recipient.target.email } : {}),
        targetType: recipient.target.type,
        targetId: recipient.target.id,
        ...(recipient.target.contactId ? { contactId: recipient.target.contactId } : {}),
        sourceIds: recipient.sourceIds,
        templateName: args.templateName,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
      recipients.push({
        messageId,
        phone: recipient.email,
        name: recipient.name,
        company: recipient.company,
        email: recipient.target.email ?? null,
        targetType: recipient.target.type,
        targetId: recipient.target.id,
      });
    }
    const send = await ctx.db.get(sendId);
    return preparedSend(send!, recipients);
  },
});

export const claimWhatsAppChunk = internalMutation({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends"), limit: v.number() },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.actorUserId !== args.actorUserId) throw new ConvexError("WhatsApp send not found.");
    await requireSender(ctx, args.actorUserId, send.sourceModule);
    const pending = await ctx.db
      .query("crm_whatsapp_messages")
      .withIndex("by_sendId_status", (index) => index.eq("sendId", send._id).eq("status", "pending"))
      .take(Math.max(1, Math.min(args.limit, 200)));
    const now = Date.now();
    await ctx.db.patch(send._id, {
      continuingUntil: new Date(now + WHATSAPP_CONTINUATION_LEASE_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
    });
    return preparedSend(send, pending.map(preparedRecipient));
  },
});

/** Records Zernio accepting a message and counts it as contact on the record (like a bulk email). */
export const recordWhatsAppMessageSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    messageId: v.id("crm_whatsapp_messages"),
    providerMessageId: v.string(),
    conversationId: v.optional(v.string()),
    params: v.array(v.string()),
    renderedText: v.string(),
    dayKey: v.string(),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message) throw new ConvexError("WhatsApp message not found.");
    if (message.status !== "pending" && message.status !== "failed") return { alreadyRecorded: true };
    const send = await ctx.db.get(message.sendId);
    if (!send || send.actorUserId !== args.actorUserId) throw new ConvexError("WhatsApp send not found.");
    const actor = await requireSender(ctx, args.actorUserId, send.sourceModule);
    const sentAt = new Date().toISOString();
    await ctx.db.patch(message._id, {
      status: "sent",
      providerMessageId: args.providerMessageId,
      ...(args.conversationId ? { conversationId: args.conversationId } : {}),
      params: args.params,
      renderedText: args.renderedText.slice(0, 4000),
      errorCode: undefined,
      errorMessage: undefined,
      sentAt,
      dayKey: args.dayKey,
      updatedAt: sentAt,
    });
    await ctx.db.patch(send._id, { sentCount: send.sentCount + 1, updatedAt: sentAt });
    await applyAcceptedMessage(ctx, actor, message, send.templateName, sentAt);
    await mirrorBulkMessageToThread(ctx, message, actor._id, args.renderedText, args.providerMessageId, sentAt);
    return { alreadyRecorded: false };
  },
});

async function applyAcceptedMessage(
  ctx: MutationCtx,
  actor: Doc<"users">,
  message: Doc<"crm_whatsapp_messages">,
  templateName: string,
  sentAt: string,
) {
  const data = { phone: message.phone, templateName, whatsappSendId: message.sendId };
  const audit = (
    eventType: "lead.whatsapp_sent" | "deal.whatsapp_sent" | "contact.whatsapp_sent",
    aggregateType: "lead" | "deal" | "contact",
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
      detail: `${actor.fullName} sent a WhatsApp message to ${label}.`,
      data,
      metadata: { source: "whatsapp-bulk" },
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
      await reclassifyLeadOpportunity(ctx, lead, actor, "lead-whatsapp-sent", { contacted: true }, sentAt, {
        contactOnly: true,
      });
      await recordLeadActivity(ctx, lead._id, sentAt, true);
      await audit("lead.whatsapp_sent", "lead", lead._id, lead.name || lead.company);
    }
  } else if (message.targetType === "deal") {
    const deal = await ctx.db.get(message.targetId as Id<"crm_deals">);
    if (deal) {
      await ctx.db.patch(deal._id, { lastContactedAt: sentAt, updatedAt: sentAt, updatedByUserId: actor._id });
      await recordDealActivity(ctx, deal._id, sentAt, true);
      await reclassifyDealOpportunity(ctx, deal._id, actor, "deal-whatsapp-sent", { contacted: true }, sentAt, {
        contactOnly: true,
      });
      await audit("deal.whatsapp_sent", "deal", deal._id, deal.contactName || deal.account);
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
    }
  }
  const contactId =
    message.targetType === "contact" ? (message.targetId as Id<"crm_contacts">) : message.contactId;
  if (contactId) {
    const contact = await ctx.db.get(contactId);
    if (contact) {
      await ctx.db.patch(contact._id, { lastActivityAt: sentAt, updatedAt: sentAt, updatedByUserId: actor._id });
      if (message.targetType === "contact") {
        await audit("contact.whatsapp_sent", "contact", contact._id, contact.fullName);
      }
    }
  }
}

export const markWhatsAppMessageFailed = internalMutation({
  args: {
    actorUserId: v.id("users"),
    messageId: v.id("crm_whatsapp_messages"),
    errorMessage: v.string(),
    errorCode: v.optional(v.string()),
    params: v.optional(v.array(v.string())),
    renderedText: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || (message.status !== "pending" && message.status !== "failed")) return;
    const send = await ctx.db.get(message.sendId);
    if (!send || send.actorUserId !== args.actorUserId) throw new ConvexError("WhatsApp send not found.");
    const failedAt = new Date().toISOString();
    await ctx.db.patch(message._id, {
      status: "failed",
      errorMessage: args.errorMessage.slice(0, 1000),
      ...(args.errorCode ? { errorCode: args.errorCode.slice(0, 100) } : {}),
      ...(args.params ? { params: args.params } : {}),
      ...(args.renderedText ? { renderedText: args.renderedText.slice(0, 4000) } : {}),
      updatedAt: failedAt,
    });
    if (message.status !== "failed") {
      await ctx.db.patch(send._id, { failedCount: send.failedCount + 1, updatedAt: failedAt });
    }
  },
});

/** Fails every still-pending message (e.g. a background chunk could not issue booking links). */
export const failPendingWhatsAppMessages = internalMutation({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends"), errorMessage: v.string() },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.actorUserId !== args.actorUserId) throw new ConvexError("WhatsApp send not found.");
    const pending = await ctx.db
      .query("crm_whatsapp_messages")
      .withIndex("by_sendId_status", (index) => index.eq("sendId", send._id).eq("status", "pending"))
      .collect();
    const now = new Date().toISOString();
    for (const message of pending) {
      await ctx.db.patch(message._id, { status: "failed", errorMessage: args.errorMessage.slice(0, 1000), updatedAt: now });
    }
  },
});

export const releaseWhatsAppLease = internalMutation({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.actorUserId !== args.actorUserId) return;
    await ctx.db.patch(send._id, { continuingUntil: undefined });
  },
});

const isAccepted = (message: Doc<"crm_whatsapp_messages">) =>
  message.status !== "pending" && message.status !== "failed";

async function sendProgress(ctx: QueryCtx, actorUserId: Id<"users">, sendId: Id<"crm_whatsapp_sends">) {
  const send = await ctx.db.get(sendId);
  if (!send || send.actorUserId !== actorUserId) return null;
  const finished = send.status !== "sending";
  const messages = finished
    ? await ctx.db
        .query("crm_whatsapp_messages")
        .withIndex("by_sendId", (index) => index.eq("sendId", send._id))
        .collect()
    : [];
  const accepted = messages.filter(isAccepted);
  const failed = messages.filter((message) => !isAccepted(message));
  return {
    sendId: send._id,
    status: send.status,
    requestedCount: send.requestedCount,
    recipientCount: send.recipientCount,
    excludedCount: send.excludedCount,
    sentCount: send.sentCount,
    failedCount: send.failedCount,
    pendingCount: Math.max(0, send.recipientCount - send.sentCount - send.failedCount),
    continuingUntil: send.continuingUntil ?? null,
    updatedAt: send.updatedAt,
    followUpTasksCreated: Boolean(send.followUpTasksCreatedAt),
    sentSourceIds: Array.from(new Set(accepted.flatMap((message) => message.sourceIds))),
    failures: failed.slice(0, 100).map((message) => ({
      phone: message.phone,
      name: message.recipientName,
      error: message.errorMessage ?? "Not sent.",
    })),
  };
}

export const getWhatsAppSendProgress = query({
  args: { sendId: v.id("crm_whatsapp_sends") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    return sendProgress(ctx, userId, args.sendId);
  },
});

export const getWhatsAppSendProgressForActor = internalQuery({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends") },
  handler: (ctx, args) => sendProgress(ctx, args.actorUserId, args.sendId),
});

export const finalizeWhatsAppSend = internalMutation({
  args: { actorUserId: v.id("users"), sendId: v.id("crm_whatsapp_sends") },
  handler: async (ctx, args) => {
    const send = await ctx.db.get(args.sendId);
    if (!send || send.actorUserId !== args.actorUserId) throw new ConvexError("WhatsApp send not found.");
    const messages = await ctx.db
      .query("crm_whatsapp_messages")
      .withIndex("by_sendId", (index) => index.eq("sendId", send._id))
      .collect();
    const accepted = messages.filter(isAccepted);
    const failed = messages.filter((message) => !isAccepted(message));
    const status: "sent" | "partially_sent" | "failed" = !accepted.length
      ? "failed"
      : failed.length
        ? "partially_sent"
        : "sent";
    await ctx.db.patch(send._id, {
      status,
      sentCount: accepted.length,
      failedCount: failed.length,
      continuingUntil: undefined,
      updatedAt: new Date().toISOString(),
    });
  },
});

/** Settings + mapping data the action needs (the action cannot read the database itself). */
export const getSendContext = internalQuery({
  args: {},
  handler: async (ctx) => ctx.db.query("crm_whatsapp_settings").first(),
});

// After a send, one Follow-up task per accepted recipient, linked to their record. Once per send.
export const createWhatsAppFollowUpTasks = mutation({
  args: { sendId: v.id("crm_whatsapp_sends"), dueDate: v.string(), title: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationManagementAccess(ctx, "tasks", "create");
    const send = await ctx.db.get(args.sendId);
    if (!send || send.actorUserId !== actor._id) throw new ConvexError("WhatsApp send not found.");
    if (send.followUpTasksCreatedAt) return { created: 0, alreadyCreated: true };
    if (send.status === "sending") throw new ConvexError("Wait until the WhatsApp send finishes.");
    const dueDate = args.dueDate.trim();
    if (!isValidTaskDueDate(dueDate)) throw new ConvexError("Choose a valid follow-up due date.");
    const title = (args.title?.trim() || buildFollowUpTaskTitle(`WhatsApp: ${send.templateName}`)).slice(0, 200);
    const messages = (
      await ctx.db
        .query("crm_whatsapp_messages")
        .withIndex("by_sendId", (index) => index.eq("sendId", send._id))
        .collect()
    ).filter(isAccepted);
    const now = new Date().toISOString();
    let created = 0;
    for (const message of messages) {
      const taskId = await ctx.db.insert("crm_tasks", {
        title,
        description: `Follow up on the WhatsApp message "${send.templateName}" sent to ${message.phone}.`,
        type: "WhatsApp",
        status: "To Do",
        priority: "Medium",
        dueDate,
        reminderAt: "",
        ownerUserId: actor._id,
        ownerName: actor.fullName,
        contactName: message.recipientName,
        linkedEntityType: message.targetType,
        linkedEntityId: message.targetId,
        linkedEntityLabel: message.company || message.recipientName || message.phone,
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
        data: { whatsappSendId: send._id, sourceModule: send.sourceModule, followUp: true },
        metadata: { source: "whatsapp-follow-up" },
      });
      created += 1;
    }
    await ctx.db.patch(send._id, { followUpTasksCreatedAt: now, updatedAt: now });
    return { created, alreadyCreated: false };
  },
});

