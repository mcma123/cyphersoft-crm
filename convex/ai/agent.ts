import { Agent, stepCountIs } from "@convex-dev/agent";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { ToolSet } from "ai";
import { ConvexError } from "convex/values";
import { components } from "../_generated/api";
import { assistantInstructions, type InstructionContext } from "./instructions.lib";

export const ASSISTANT_AGENT_NAME = "Cyphersoft Assistant";
/** Most model/tool round trips in one reply; keeps runaway loops and cost bounded. */
export const MAX_STEPS_PER_REPLY = 8;

export class AssistantNotConfiguredError extends ConvexError<string> {
  constructor() {
    super("The AI assistant is not set up yet. An administrator needs to add the OpenRouter API key.");
  }
}

export function openRouter() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new AssistantNotConfiguredError();
  return createOpenRouter({
    apiKey,
    compatibility: "strict",
    // OpenRouter app attribution (shown on the OpenRouter dashboard).
    headers: { "X-Title": "Cyphersoft CRM" },
  });
}

/**
 * The assistant for one reply. The model comes from AI settings and the tools are already filtered to
 * the caller's role, so a salesperson's agent is never handed tools beyond their permissions.
 */
export function buildAssistantAgent(options: {
  modelId: string;
  context: InstructionContext;
  tools: ToolSet;
}) {
  return new Agent(components.agent, {
    name: ASSISTANT_AGENT_NAME,
    languageModel: openRouter().chat(options.modelId),
    instructions: assistantInstructions(options.context, Object.keys(options.tools)),
    tools: options.tools,
    stopWhen: stepCountIs(MAX_STEPS_PER_REPLY),
  });
}

/**
 * An agent used only to read/save thread messages and record approval decisions from mutations;
 * it never calls a model, so it needs no API key.
 */
export const threadStore = new Agent(components.agent, {
  name: ASSISTANT_AGENT_NAME,
  // Placeholder model id: this agent is only used for storage helpers and approvals.
  languageModel: createOpenRouter({ apiKey: "unused" }).chat(
    "anthropic/claude-sonnet-5.5",
  ),
});
