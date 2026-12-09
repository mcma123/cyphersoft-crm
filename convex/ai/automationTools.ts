// Server functions behind the AI assistant's Automations tools. Each takes the server-derived user id
// and re-checks permission (requireAssistantTool, then the Automations rules: anyone builds and sends
// their own drafts for approval; only admins and sales managers see everyone's, switch on or send back).
// Zernio changes run in automationActions.ts (saveAutomationForUser, setAutomationLiveForUser).

import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery } from "../_generated/server";
import {
  canApproveAutomations,
  publicAutomation,
  sendBackToDraftAsActor,
  submitForApprovalAsActor,
} from "../automations";
import { AUTOMATION_TEMPLATE_INFO } from "../automations.lib";
import { recordAssistantAction } from "./crmTools";
import { requireActiveUserById } from "./settings";
import { requireAssistantTool } from "./toolAccess";

const LIST_LIMIT = 25;

function automationSummary(row: Doc<"crm_automations">, viewer: Doc<"users">) {
  const visible = publicAutomation(row, viewer);
  return {
    automationId: row._id,
    name: row.name,
    template: row.template,
    templateTitle: AUTOMATION_TEMPLATE_INFO[row.template].title,
    platform: row.platform,
    account: row.accountLabel,
    status: row.status,
    owner: row.ownerName,
    leadsCaptured: row.leadsCaptured ?? 0,
    approvedBy: row.approvedByName ?? "",
    reviewNote: row.reviewNote ?? "",
    error: row.lastError ?? "",
    can: {
      edit: visible.canEdit,
      sendForApproval: visible.canSubmit,
      switchOn: visible.canActivate,
      pause: visible.canPause,
      sendBack: canApproveAutomations(viewer) && row.status === "pending_approval",
    },
    link: "/automations",
  };
}

async function visibleAutomation(
  ctx: Parameters<typeof requireActiveUserById>[0],
  viewer: Doc<"users">,
  automationId: string,
) {
  const id = ctx.db.normalizeId("crm_automations", automationId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row || (row.ownerUserId !== viewer._id && !canApproveAutomations(viewer))) {
    throw new ConvexError("That automation no longer exists or isn't yours.");
  }
  return row;
}

export const listAutomations = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "list_automations");
    const user = await requireActiveUserById(ctx, args.userId);
    const approver = canApproveAutomations(user);
    const rows = approver
      ? await ctx.db.query("crm_automations").order("desc").take(LIST_LIMIT)
      : await ctx.db
          .query("crm_automations")
          .withIndex("by_ownerUserId", (q) => q.eq("ownerUserId", user._id))
          .order("desc")
          .take(LIST_LIMIT);
    return {
      canApprove: approver,
      automations: rows.map((row) => automationSummary(row, user)),
      waitingForApproval: approver
        ? rows.filter((row) => row.status === "pending_approval").length
        : undefined,
    };
  },
});

export const getAutomation = internalQuery({
  args: { userId: v.id("users"), automationId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "get_automation");
    const user = await requireActiveUserById(ctx, args.userId);
    const row = await visibleAutomation(ctx, user, args.automationId);
    return {
      ...automationSummary(row, user),
      zernioAccountId: row.zernioAccountId,
      // The full settings, so an edit can send them back with only the requested change.
      config: row.config,
    };
  },
});

/** For an edit: the automation must be one the user may change (owner or approver). */
export const getEditable = internalQuery({
  args: { userId: v.id("users"), automationId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "save_automation");
    const user = await requireActiveUserById(ctx, args.userId);
    const row = await visibleAutomation(ctx, user, args.automationId);
    return { automationId: row._id, status: row.status };
  },
});

export const getForStatusChange = internalQuery({
  args: { userId: v.id("users"), automationId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "change_automation_status");
    const user = await requireActiveUserById(ctx, args.userId);
    const row = await visibleAutomation(ctx, user, args.automationId);
    return { automationId: row._id, name: row.name, canApprove: canApproveAutomations(user) };
  },
});

export const summaryFor = internalQuery({
  args: { userId: v.id("users"), automationId: v.id("crm_automations") },
  handler: async (ctx, args) => {
    const user = await requireActiveUserById(ctx, args.userId);
    const row = await ctx.db.get(args.automationId);
    return row ? automationSummary(row, user) : null;
  },
});

/** Send for approval (owner) or send back to draft with a note (approver). */
export const reviewStep = internalMutation({
  args: {
    userId: v.id("users"),
    automationId: v.id("crm_automations"),
    action: v.union(v.literal("send_for_approval"), v.literal("send_back")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "change_automation_status");
    if (args.action === "send_for_approval") {
      await submitForApprovalAsActor(ctx, user, args.automationId);
    } else {
      await sendBackToDraftAsActor(ctx, user, args.automationId, args.note ?? "");
    }
    await recordAssistantAction(ctx, user, {
      aggregateType: "automation",
      aggregateId: args.automationId,
      detail:
        args.action === "send_for_approval"
          ? "Sent an automation for approval with the AI assistant."
          : "Sent an automation back to draft with the AI assistant.",
    });
    return null;
  },
});
