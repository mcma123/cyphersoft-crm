import type { ToolCtx } from "@convex-dev/agent";
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireActiveUserById } from "./settings";
import { isToolAllowed, type AssistantToolName } from "./toolPolicy.lib";

/**
 * The user a tool runs as. The agent sets ctx.userId from the reply's server-derived user id
 * (threads.ts sendMessage -> chat.ts generateReply), never from anything the model or client sends.
 */
export function toolUserId(ctx: ToolCtx): Id<"users"> {
  if (!ctx.userId) throw new ConvexError("This conversation has no signed-in user.");
  return ctx.userId as Id<"users">;
}

/**
 * Second guard, run inside each tool's server function: the user is still active and their current
 * role still allows the tool. Module-level permission checks (e.g. requireLeadEditorByUserId) follow.
 */
export async function requireAssistantTool(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  tool: AssistantToolName,
) {
  const user = await requireActiveUserById(ctx, userId);
  if (!isToolAllowed(user.profileKey, tool)) {
    throw new ConvexError("Your role does not allow the assistant to do this.");
  }
  return user;
}
