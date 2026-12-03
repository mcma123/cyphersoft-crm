import { saveMessage } from "@convex-dev/agent";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { PRODUCT_NAME } from "../brand.lib";
import { ASSISTANT_AGENT_NAME, AssistantNotConfiguredError, buildAssistantAgent } from "./agent";
import { describeNow } from "./instructions.lib";
import { sanitizeTimeZone } from "./settings.lib";
import { assistantToolsFor } from "./tools";

function friendlyError(error: unknown) {
  if (error instanceof AssistantNotConfiguredError) return error.data;
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return "Sorry, I couldn't finish that reply. Please try again in a moment.";
}

/**
 * Generate the assistant's reply to a saved user message (or to an approval decision). Runs in the
 * background with only the server-derived user id; the user's role, model and tools are re-loaded
 * here, so a disabled account or changed role takes effect on the next reply.
 */
export const generateReply = internalAction({
  args: {
    threadId: v.string(),
    promptMessageId: v.string(),
    userId: v.id("users"),
    timeZone: v.optional(v.string()),
    currentLeadId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    try {
      const runtime = await ctx.runQuery(internal.ai.settings.getRuntimeContext, {
        userId: args.userId,
      });
      const timeZone = sanitizeTimeZone(args.timeZone, runtime.workspaceTimeZone);
      const { localNow, localDate } = describeNow(new Date(), timeZone);
      const agent = buildAssistantAgent({
        modelId: runtime.chatModelId,
        tools: assistantToolsFor(runtime.profileKey),
        context: {
          productName: PRODUCT_NAME,
          companyName: runtime.companyName,
          userName: runtime.fullName,
          roleLabel: runtime.roleLabel,
          timeZone,
          localNow,
          localDate,
          companyTimeZone: runtime.workspaceTimeZone,
          currentLeadId: args.currentLeadId,
        },
      });
      const result = await agent.streamText(
        ctx,
        { threadId: args.threadId, userId: args.userId },
        { promptMessageId: args.promptMessageId },
        { saveStreamDeltas: true },
      );
      await result.consumeStream();
    } catch (error) {
      console.error("AI reply failed", {
        threadId: args.threadId,
        error: error instanceof Error ? error.message : String(error),
      });
      await saveMessage(ctx, components.agent, {
        threadId: args.threadId,
        userId: args.userId,
        agentName: ASSISTANT_AGENT_NAME,
        promptMessageId: args.promptMessageId,
        message: { role: "assistant", content: friendlyError(error) },
      });
    }
    return null;
  },
});
