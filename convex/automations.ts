// Automations: auto-replies to comments and messages, and lead capture in chats, built in the CRM
// and run by Zernio (automationActions.ts makes the Zernio calls). Any active user can build one;
// it stays a draft until an admin or sales manager activates it. Approvers see everyone's.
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
import { ensurePrimaryLeadOpportunity } from "./leadOpportunity.lib";
import { activeOpportunityLeadStatuses } from "./leadOpportunityRules.lib";
import { canonicalizeLeadInput } from "./leads";
import { AUTOMATION_TEMPLATE_INFO, captureFields, captureKeysFor, leadMapping, stepsCreateLeads } from "./automations.lib";
import { notifyAutomationApprovers, notifyAutomationDecision } from "./notificationEmails";
import {
  automationConfigValidator,
  automationStatusValidator,
  automationTemplateValidator,
} from "./automationValidators";
import { zernioConfigured } from "./zernioV2";

export function canApproveAutomations(user: Doc<"users">) {
  return user.profileKey === "admin" || user.profileKey === "sales_manager";
}

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

/** What the browser may see of an automation (never the capture secret or route token). */
export function publicAutomation(row: Doc<"crm_automations">, viewer: Doc<"users">) {
  const { captureSecret: _secret, routeToken: _token, ...rest } = row;
  const isOwner = row.ownerUserId === viewer._id;
  const approver = canApproveAutomations(viewer);
  return {
    ...rest,
    isOwner,
    canEdit: isOwner || approver,
    canActivate: approver && row.status !== "active",
    canPause: (isOwner || approver) && row.status === "active",
    canSubmit: isOwner && !approver && (row.status === "draft" || row.status === "paused"),
    canDelete: approver || (isOwner && row.status !== "active"),
  };
}

export const getAutomationsOverview = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const approver = canApproveAutomations(user);
    const rows = approver
      ? await ctx.db.query("crm_automations").order("desc").take(300)
      : await ctx.db
          .query("crm_automations")
          .withIndex("by_ownerUserId", (q) => q.eq("ownerUserId", user._id))
          .order("desc")
          .take(100);
    return {
      zernioConfigured: zernioConfigured(),
      canApprove: approver,
      automations: rows.map((row) => publicAutomation(row, user)),
    };
  },
});

/** Published CMS posts for one account (for "only this post" on comment automations). */
export const listPostsForAccount = query({
  args: { zernioAccountId: v.string() },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const posts = await ctx.db
      .query("social_posts")
      .withIndex("by_status_and_sortAt", (q) => q.eq("status", "published"))
      .order("desc")
      .take(100);
    return posts
      .filter(
        (post) =>
          post.zernioPostId &&
          post.destinations.some((d) => d.zernioAccountId === args.zernioAccountId),
      )
      .slice(0, 30)
      .map((post) => ({
        zernioPostId: post.zernioPostId as string,
        label: post.content.slice(0, 80) || "Media post",
        sortAt: post.sortAt,
      }));
  },
});

export const submitForApproval = mutation({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args) => submitForApprovalAsActor(ctx, await requireUser(ctx), args.automationId),
});

/** Owner sends a draft or paused automation for approval. Also used by the AI assistant. */
export async function submitForApprovalAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  automationId: Id<"crm_automations">,
): Promise<null> {
  const row = await ctx.db.get(automationId);
  if (!row || row.ownerUserId !== user._id)
    throw new ConvexError("That automation no longer exists.");
  if (row.status !== "draft" && row.status !== "paused")
    throw new ConvexError("Only drafts and paused automations can be sent for approval.");
  await ctx.db.patch(row._id, {
    status: "pending_approval",
    reviewNote: undefined,
    updatedAt: new Date().toISOString(),
  });
  await notifyAutomationApprovers(ctx, row, AUTOMATION_TEMPLATE_INFO[row.template].title);
  return null;
}

export const sendBackToDraft = mutation({
  args: { automationId: v.id("crm_automations"), note: v.string() },
  handler: async (ctx, args) => sendBackToDraftAsActor(ctx, await requireUser(ctx), args.automationId, args.note),
});

/** Approver sends an automation waiting for approval back to draft, with a note. Also used by the AI assistant. */
export async function sendBackToDraftAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  automationId: Id<"crm_automations">,
  noteText: string,
): Promise<null> {
  if (!canApproveAutomations(user))
    throw new ConvexError("Only admins and sales managers can review automations.");
  const row = await ctx.db.get(automationId);
  if (!row) throw new ConvexError("That automation no longer exists.");
  if (row.status !== "pending_approval")
    throw new ConvexError("Only automations waiting for approval can be sent back.");
  const note = noteText.trim().slice(0, 500);
  await ctx.db.patch(row._id, {
    status: "draft",
    reviewNote: note || undefined,
    updatedAt: new Date().toISOString(),
  });
  await notifyAutomationDecision(ctx, { automation: row, decision: "sent_back", reviewer: user, note });
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Internal (automationActions.ts and the lead-capture webhook)

export const getActor = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.status !== "active") return null;
    return { _id: user._id, fullName: user.fullName, canApprove: canApproveAutomations(user) };
  },
});

export const getForAction = internalQuery({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args) => await ctx.db.get(args.automationId),
});

export const saveRecord = internalMutation({
  args: {
    automationId: v.optional(v.id("crm_automations")),
    ownerUserId: v.id("users"),
    ownerName: v.string(),
    name: v.string(),
    template: automationTemplateValidator,
    platform: v.string(),
    zernioAccountId: v.string(),
    accountLabel: v.string(),
    config: automationConfigValidator,
    status: automationStatusValidator,
    zernioKind: v.union(v.literal("workflow"), v.literal("comment")),
    zernioId: v.string(),
    routeToken: v.optional(v.string()),
    captureSecret: v.optional(v.string()),
    approvedByName: v.optional(v.string()),
  },
  handler: async (ctx, { automationId, ownerUserId, ownerName, approvedByName, ...fields }) => {
    const now = new Date().toISOString();
    const approval =
      fields.status === "active" && approvedByName ? { approvedByName, approvedAt: now } : {};
    if (automationId) {
      await ctx.db.patch(automationId, {
        ...fields,
        ...approval,
        lastError: undefined,
        updatedAt: now,
      });
      return automationId;
    }
    return await ctx.db.insert("crm_automations", {
      ...fields,
      ...approval,
      ownerUserId,
      ownerName,
      leadsCaptured: 0,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const setStatus = internalMutation({
  args: {
    automationId: v.id("crm_automations"),
    status: automationStatusValidator,
    approvedByName: v.optional(v.string()),
    approvedByUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    const before = await ctx.db.get(args.automationId);
    await ctx.db.patch(args.automationId, {
      status: args.status,
      lastError: undefined,
      ...(args.approvedByName
        ? { approvedByName: args.approvedByName, approvedAt: now, reviewNote: undefined }
        : {}),
      updatedAt: now,
    });
    if (before && args.status === "active" && before.status !== "active" && args.approvedByUserId && args.approvedByName) {
      await notifyAutomationDecision(ctx, {
        automation: before,
        decision: "approved",
        reviewer: { _id: args.approvedByUserId, fullName: args.approvedByName },
      });
    }
    return null;
  },
});

export const setError = internalMutation({
  args: { automationId: v.id("crm_automations"), message: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.automationId);
    if (row)
      await ctx.db.patch(row._id, {
        lastError: args.message.slice(0, 500),
        updatedAt: new Date().toISOString(),
      });
    return null;
  },
});

export const deleteRecord = internalMutation({
  args: { automationId: v.id("crm_automations") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.automationId);
    return null;
  },
});

export const getByRouteToken = internalQuery({
  args: { routeToken: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("crm_automations")
      .withIndex("by_routeToken", (q) => q.eq("routeToken", args.routeToken))
      .first();
    if (!row || !row.captureSecret) return null;
    const createsLeads =
      row.template === "lead_capture" ||
      (row.template === "custom_workflow" && stepsCreateLeads(row.config.steps));
    if (!createsLeads) return null;
    return {
      _id: row._id,
      captureSecret: row.captureSecret,
      keys: captureKeysFor(captureFields(row.template, row.config).map((field) => field.key)),
    };
  },
});

function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** A lead finished a lead-capture chat: create the lead (or add to the one this contact made before). */
export const recordCapturedLead = internalMutation({
  args: { automationId: v.id("crm_automations"), values: v.record(v.string(), v.string()) },
  handler: async (ctx, { automationId, values }) => {
    const automation = await ctx.db.get(automationId);
    if (!automation) return null;
    const owner = await ctx.db.get(automation.ownerUserId);
    if (!owner || owner.status !== "active") return null;
    const fields = captureFields(automation.template, automation.config);
    const answers = fields
      .map((field) => `${field.label}\n→ ${values[field.key] || "(no answer)"}`)
      .join("\n\n");
    const mapping = leadMapping(
      automation.template === "custom_workflow" ? automation.config.steps : undefined,
    );
    const pick = (key: string | undefined) => (key ? (values[key] ?? "").trim() : "");
    const name = (pick(mapping.nameVariable) || values.name || values.handle || "Chat lead").slice(
      0,
      120,
    );
    const emailAnswer = pick(mapping.emailVariable).toLowerCase();
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAnswer) ? emailAnswer.slice(0, 200) : "";
    const company = pick(mapping.companyVariable).slice(0, 200);
    const phone = (values.phone || "").slice(0, 50);
    const contactKey = (phone || values.handle || values.conversationId || name)
      .toLowerCase()
      .slice(0, 200);
    const now = new Date().toISOString();
    const noteText =
      `Chat automation "${automation.name}" (${automation.platform})${values.handle ? ` from @${values.handle}` : ""}:\n\n${answers}`.slice(
        0,
        10_000,
      );
    const note = {
      date: now.slice(0, 10),
      text: noteText,
      authorUserId: owner._id,
      authorName: owner.fullName,
      createdAt: now,
    };

    const previous = await ctx.db
      .query("crm_automation_leads")
      .withIndex("by_automationId_and_contactKey", (q) =>
        q.eq("automationId", automationId).eq("contactKey", contactKey),
      )
      .first();
    const previousLead = previous ? await ctx.db.get(previous.leadId) : null;
    if (previousLead) {
      await ctx.db.patch(previousLead._id, {
        notes: [...previousLead.notes, note],
        updatedAt: now,
      });
      return previousLead._id;
    }

    const lead = await canonicalizeLeadInput(
      ctx,
      {
        ...splitName(name),
        contactName: name,
        company,
        email,
        phone,
        leadSource: "Social media",
        leadStatus: "New",
        dataSource: `Zernio automation: ${automation.name} (${automation.platform})`,
        description: answers.slice(0, 5000),
      },
      owner.fullName,
      { ownershipMode: "actor" },
    );
    const leadId: Id<"crm_leads"> = await ctx.db.insert("crm_leads", {
      ...lead,
      lastContactDate: undefined,
      leadOwner: owner.fullName,
      ownerName: owner.fullName,
      ownerUserId: owner._id,
      notes: [note],
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
      createdByUserId: owner._id,
      updatedByUserId: owner._id,
    });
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
      detail: `Lead created by the "${automation.name}" chat automation (${automation.platform}): ${name}.`,
      data: { automationId },
      metadata: { source: "zernio_automation" },
    });
    await ctx.db.insert("crm_automation_leads", {
      automationId,
      contactKey,
      leadId,
      createdAt: now,
    });
    await ctx.db.patch(automationId, { leadsCaptured: automation.leadsCaptured + 1 });
    return leadId;
  },
});
