// Shared guards for assistant tools whose work runs in actions (Apify, Zernio): actions have no
// database, so the tool asks this query to run requireAssistantTool first, and records the audit entry
// through this mutation afterwards. The user id is always the reply's server-derived user.

import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { recordAssistantAction } from "./crmTools";
import { requireAssistantTool } from "./toolAccess";
import { ASSISTANT_TOOL_NAMES } from "./toolPolicy.lib";

const toolNameValidator = v.union(...ASSISTANT_TOOL_NAMES.map((name) => v.literal(name)));

/** First step of an action-backed tool: the user is active and their role allows the tool. */
export const checkTool = internalQuery({
  args: { userId: v.id("users"), tool: toolNameValidator },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, args.tool);
    return { userId: user._id, fullName: user.fullName, profileKey: user.profileKey };
  },
});

export const recordAction = internalMutation({
  args: {
    userId: v.id("users"),
    tool: toolNameValidator,
    aggregateType: v.union(
      v.literal("lead_hunter"),
      v.literal("conversation"),
      v.literal("social"),
      v.literal("automation"),
      v.literal("chat"),
    ),
    aggregateId: v.string(),
    detail: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, args.tool);
    await recordAssistantAction(ctx, user, {
      aggregateType: args.aggregateType,
      aggregateId: args.aggregateId,
      detail: args.detail.slice(0, 500),
    });
    return null;
  },
});
