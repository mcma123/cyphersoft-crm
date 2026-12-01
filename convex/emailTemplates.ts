import { requireEmailContent as normalizeEmailContent } from "./emailDocumentValidation";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { canEmailFromModule } from "./bulkEmails";
import type { BulkEmailModule } from "./bulkEmailModules.lib";
import {
  MAX_TEMPLATES_PER_USER,
  canManageSharedTemplates,
  copyTemplateName,
  validateEmailTemplate,
  type EmailTemplateSummary,
} from "./emailTemplates.lib";

// Personal bulk-email templates. Owners manage their own; sales managers/admins may share a template
// with the whole team and maintain shared ones. Archive is a soft delete.

const EMAIL_MODULES: BulkEmailModule[] = ["leads", "deals", "organizations", "contacts", "tasks", "demos", "quotes"];

/** Templates are available to anyone who can bulk email from at least one module. */
export function canUseEmailTemplates(profileKey: string) {
  return EMAIL_MODULES.some((module) => canEmailFromModule(profileKey, module));
}

async function requireTemplateUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("This account is not active.");
  if (!canUseEmailTemplates(user.profileKey)) {
    throw new ConvexError("You do not have permission to use email templates.");
  }
  return user;
}

function isVisible(template: Doc<"crm_email_templates">, user: Doc<"users">) {
  return !template.archivedAt && (template.shared || template.ownerUserId === user._id);
}

function canEditTemplate(template: Doc<"crm_email_templates">, user: Doc<"users">) {
  return template.ownerUserId === user._id || (template.shared && canManageSharedTemplates(user.profileKey));
}

function toSummary(template: Doc<"crm_email_templates">, user: Doc<"users">): EmailTemplateSummary {
  return {
    id: template._id,
    name: template.name,
    subject: template.subject,
    body: template.body,
    bodyDocument: template.bodyDocument,
    shared: template.shared,
    ownerUserId: template.ownerUserId,
    ownerName: template.ownerName,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
    lastUsedAt: template.lastUsedAt ?? null,
    isMine: template.ownerUserId === user._id,
    canEdit: canEditTemplate(template, user),
    canShare: canManageSharedTemplates(user.profileKey),
  };
}

async function requireVisibleTemplate(ctx: QueryCtx | MutationCtx, templateId: Id<"crm_email_templates">, user: Doc<"users">) {
  const template = await ctx.db.get(templateId);
  if (!template || !isVisible(template, user)) throw new ConvexError("Template not found.");
  return template;
}

function requireValidTemplate(input: { name: string; subject: string; body: string; bodyDocument?: string }) {
  const formatted = normalizeEmailContent(input.body, input.bodyDocument);
  const result = validateEmailTemplate({ ...input, body: formatted.message });
  if (!result.ok) throw new ConvexError(result.error);
  return { ...result, bodyDocument: formatted.messageDocument };
}

async function ownedActiveCount(ctx: MutationCtx, userId: Id<"users">) {
  const owned = await ctx.db
    .query("crm_email_templates")
    .withIndex("by_owner", (index) => index.eq("ownerUserId", userId))
    .collect();
  return owned.filter((template) => !template.archivedAt).length;
}

async function requireCapacity(ctx: MutationCtx, userId: Id<"users">) {
  if ((await ownedActiveCount(ctx, userId)) >= MAX_TEMPLATES_PER_USER) {
    throw new ConvexError(`You can keep at most ${MAX_TEMPLATES_PER_USER} templates. Archive one to add another.`);
  }
}

async function auditTemplate(
  ctx: MutationCtx,
  user: Doc<"users">,
  action: "created" | "updated" | "duplicated" | "archived" | "shared" | "unshared",
  template: { _id: Id<"crm_email_templates">; name: string },
  now: string,
  extra?: Record<string, unknown>,
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: now,
    actorUserId: user._id,
    actorDisplayName: user.fullName,
    eventType: "email.template_changed",
    aggregateType: "settings",
    aggregateId: String(template._id),
    detail: `${user.fullName} ${action} the email template "${template.name}".`,
    data: null,
    metadata: { action, templateId: String(template._id), name: template.name, ...extra },
  });
}

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireTemplateUser(ctx);
    const [owned, shared] = await Promise.all([
      ctx.db
        .query("crm_email_templates")
        .withIndex("by_owner", (index) => index.eq("ownerUserId", user._id))
        .collect(),
      ctx.db
        .query("crm_email_templates")
        .withIndex("by_shared", (index) => index.eq("shared", true))
        .collect(),
    ]);
    const byId = new Map<string, Doc<"crm_email_templates">>();
    for (const template of [...owned, ...shared]) {
      if (isVisible(template, user)) byId.set(template._id, template);
    }
    const templates = Array.from(byId.values())
      .map((template) => toSummary(template, user))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      templates,
      canManageShared: canManageSharedTemplates(user.profileKey),
      maxTemplates: MAX_TEMPLATES_PER_USER,
    };
  },
});

/**
 * Template choices for the email composers in every module (drawers, bulk dialogs, quote sends).
 * Returns null instead of throwing when the viewer can't use templates, so composers just hide the picker.
 */
export const listTemplateOptions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user || user.status !== "active" || !canUseEmailTemplates(user.profileKey)) return null;
    const [owned, shared] = await Promise.all([
      ctx.db
        .query("crm_email_templates")
        .withIndex("by_owner", (index) => index.eq("ownerUserId", user._id))
        .collect(),
      ctx.db
        .query("crm_email_templates")
        .withIndex("by_shared", (index) => index.eq("shared", true))
        .collect(),
    ]);
    const byId = new Map<string, Doc<"crm_email_templates">>();
    for (const template of [...owned, ...shared]) {
      if (isVisible(template, user)) byId.set(template._id, template);
    }
    return Array.from(byId.values())
      .map((template) => toSummary(template, user))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
});

export const getTemplate = query({
  args: { templateId: v.id("crm_email_templates") },
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    const template = await ctx.db.get(args.templateId);
    if (!template || !isVisible(template, user)) return null;
    return toSummary(template, user);
  },
});

const contentArgs = { name: v.string(), subject: v.string(), body: v.string(), bodyDocument: v.optional(v.string()) };

export const createTemplate = mutation({
  args: contentArgs,
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    const content = requireValidTemplate(args);
    await requireCapacity(ctx, user._id);
    const now = new Date().toISOString();
    const templateId = await ctx.db.insert("crm_email_templates", {
      ownerUserId: user._id,
      ownerName: user.fullName,
      name: content.name,
      subject: content.subject,
      body: content.body,
      bodyDocument: content.bodyDocument,
      shared: false,
      createdAt: now,
      updatedAt: now,
    });
    await auditTemplate(ctx, user, "created", { _id: templateId, name: content.name }, now);
    return { templateId };
  },
});

export const updateTemplate = mutation({
  args: { templateId: v.id("crm_email_templates"), ...contentArgs },
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    const template = await requireVisibleTemplate(ctx, args.templateId, user);
    if (!canEditTemplate(template, user)) {
      throw new ConvexError("Only the owner or a sales manager can edit this template.");
    }
    const content = requireValidTemplate(args);
    const now = new Date().toISOString();
    await ctx.db.patch(template._id, {
      name: content.name,
      subject: content.subject,
      body: content.body,
      bodyDocument: content.bodyDocument,
      updatedAt: now,
    });
    await auditTemplate(ctx, user, "updated", { _id: template._id, name: content.name }, now, {
      previousName: template.name,
    });
    return { templateId: template._id };
  },
});

export const duplicateTemplate = mutation({
  args: { templateId: v.id("crm_email_templates") },
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    const source = await requireVisibleTemplate(ctx, args.templateId, user);
    await requireCapacity(ctx, user._id);
    const now = new Date().toISOString();
    const name = copyTemplateName(source.name);
    const templateId = await ctx.db.insert("crm_email_templates", {
      ownerUserId: user._id,
      ownerName: user.fullName,
      name,
      subject: source.subject,
      body: source.body,
      bodyDocument: source.bodyDocument,
      shared: false,
      createdAt: now,
      updatedAt: now,
    });
    await auditTemplate(ctx, user, "duplicated", { _id: templateId, name }, now, {
      sourceTemplateId: String(source._id),
    });
    return { templateId };
  },
});

export const archiveTemplate = mutation({
  args: { templateId: v.id("crm_email_templates") },
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    const template = await requireVisibleTemplate(ctx, args.templateId, user);
    if (!canEditTemplate(template, user)) {
      throw new ConvexError("Only the owner or a sales manager can archive this template.");
    }
    const now = new Date().toISOString();
    await ctx.db.patch(template._id, { archivedAt: now, updatedAt: now });
    await auditTemplate(ctx, user, "archived", template, now);
    return { templateId: template._id };
  },
});

export const setTemplateShared = mutation({
  args: { templateId: v.id("crm_email_templates"), shared: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireTemplateUser(ctx);
    if (!canManageSharedTemplates(user.profileKey)) {
      throw new ConvexError("Only sales managers and admins can share templates.");
    }
    const template = await requireVisibleTemplate(ctx, args.templateId, user);
    if (template.shared === args.shared) return { templateId: template._id, shared: template.shared };
    const now = new Date().toISOString();
    await ctx.db.patch(template._id, { shared: args.shared, updatedAt: now });
    await auditTemplate(ctx, user, args.shared ? "shared" : "unshared", template, now);
    return { templateId: template._id, shared: args.shared };
  },
});

// Called by the bulk send once a send using this template has been accepted.
export const markTemplateUsed = internalMutation({
  args: { templateId: v.id("crm_email_templates") },
  handler: async (ctx, args) => {
    const template = await ctx.db.get(args.templateId);
    if (!template || template.archivedAt) return null;
    await ctx.db.patch(template._id, { lastUsedAt: new Date().toISOString() });
    return null;
  },
});
