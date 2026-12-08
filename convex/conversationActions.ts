// AI processing for one conversation: a CRM-ready summary, key points, action items and (when a sales
// playbook is set up) a scorecard against it. Runs through conversationPool, so it is retried on
// failure and only a few run at once. The model is the company chat model from AI settings.
import { generateText, Output } from "ai";
import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { openRouter } from "./ai/agent";
import { CRITERION_MAX_SCORE, formatDuration, scorePlaybook, transcriptForPrompt } from "./conversations.lib";

const actionItemSchema = z.object({
  text: z.string().describe("What needs doing, in one sentence."),
  owner: z.string().nullable().describe("Who should do it, if said; otherwise null."),
  dueDate: z.string().nullable().describe("When, if a date or time frame was agreed; otherwise null."),
});

const baseSchema = {
  summary: z
    .string()
    .describe("A 120–200 word summary for the CRM: who met, what was discussed, decisions and the outcome."),
  keyPoints: z.array(z.string()).describe("3–8 short bullet points of the most important facts (needs, budget, timing, objections)."),
  actionItems: z.array(actionItemSchema).describe("Concrete follow-ups agreed in the conversation. Empty if none."),
  sentiment: z.enum(["positive", "neutral", "negative"]).describe("The customer's overall attitude."),
  nextSteps: z.string().nullable().describe("The agreed next step with the customer, or null if none was agreed."),
};

function scoringSchema(criterionIds: string[]) {
  return z.object({
    ...baseSchema,
    scorecard: z.object({
      criteria: z
        .array(
          z.object({
            criterionId: z.enum(criterionIds as [string, ...string[]]),
            score: z.number().describe(`0 to ${CRITERION_MAX_SCORE}.`),
            evidence: z.string().describe("A short quote or moment from the transcript that justifies the score; empty if not observed."),
            comment: z.string().describe("One sentence of coaching feedback for the salesperson."),
          }),
        )
        .describe("Exactly one entry per playbook criterion."),
      strengths: z.array(z.string()).describe("2–4 things the salesperson did well."),
      improvements: z.array(z.string()).describe("2–4 specific things to do better next time."),
    }),
  });
}

const summarySchema = z.object(baseSchema);

export const processConversation = internalAction({
  args: { conversationId: v.id("crm_conversations") },
  handler: async (ctx, args): Promise<null> => {
    const input = await ctx.runQuery(internal.conversations.getProcessingInput, args);
    if (!input) return null;
    const { conversation, segments, playbook, modelId } = input;
    if (segments.length === 0) throw new ConvexError("There is no transcript to summarise.");
    await ctx.runMutation(internal.conversations.markProcessing, args);

    const context = [
      `Title: ${conversation.title}`,
      `Date: ${new Date(conversation.startedAt).toISOString()}`,
      conversation.durationSec ? `Length: ${formatDuration(conversation.durationSec)}` : "",
      `Salesperson (recorded it): ${conversation.ownerName}`,
      conversation.linkedLabel ? `CRM record: ${conversation.linkedLabel}` : "",
      conversation.participants.length
        ? `Invited: ${conversation.participants
            .map((p) => `${p.name ?? p.email ?? "Guest"}${p.isExternal ? " (external)" : ""}`)
            .join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const playbookText = playbook
      ? [
          `Sales playbook "${playbook.name}" (version ${playbook.version}).`,
          playbook.instructions ? `Guidance from the sales manager: ${playbook.instructions}` : "",
          "Criteria (id — name — weight — what good looks like):",
          ...playbook.criteria.map((c) => `- ${c.id} — ${c.name} — weight ${c.weight} — ${c.description || "(no description)"}`),
          `Score each criterion from 0 to ${CRITERION_MAX_SCORE}: 0 = not done at all, 1 = barely, 3 = adequately, ${CRITERION_MAX_SCORE} = excellent.`,
          "Judge only what the salesperson actually said in the transcript. If a criterion does not apply to this conversation, score it 0 and say so in the comment.",
        ]
          .filter(Boolean)
          .join("\n")
      : "";

    const system = [
      "You analyse recorded sales meetings and calls for a CRM.",
      "Write in clear, plain English (use the meeting's language only if it was entirely in another language).",
      "Be factual: never invent details that are not in the transcript. Speaker labels may be imperfect.",
      playbook ? "Also coach the salesperson by scoring the conversation against the sales playbook below." : "",
    ]
      .filter(Boolean)
      .join(" ");

    const prompt = [
      context,
      playbookText,
      "Transcript:",
      transcriptForPrompt(segments),
    ]
      .filter(Boolean)
      .join("\n\n");

    const model = openRouter().chat(modelId);
    const nullToUndefined = (value: string | null) => value?.trim() || undefined;

    if (playbook) {
      const result = await generateText({
        model,
        system,
        prompt,
        maxOutputTokens: 6000,
        output: Output.object({ schema: scoringSchema(playbook.criteria.map((c) => c.id)), name: "conversation_analysis" }),
      });
      const analysis = result.output;
      const scored = scorePlaybook(playbook.criteria, analysis.scorecard.criteria);
      await ctx.runMutation(internal.conversations.saveAnalysis, {
        conversationId: args.conversationId,
        summary: analysis.summary.trim(),
        keyPoints: analysis.keyPoints.slice(0, 12),
        actionItems: analysis.actionItems.slice(0, 30).map((item) => ({
          text: item.text,
          owner: nullToUndefined(item.owner),
          dueDate: nullToUndefined(item.dueDate),
        })),
        sentiment: analysis.sentiment,
        nextSteps: nullToUndefined(analysis.nextSteps),
        scorecard: {
          playbookId: playbook._id,
          playbookName: playbook.name,
          playbookVersion: playbook.version,
          totalScore: scored.totalScore,
          criteria: scored.criteria,
          strengths: analysis.scorecard.strengths.slice(0, 6),
          improvements: analysis.scorecard.improvements.slice(0, 6),
        },
        aiModelId: modelId,
      });
      return null;
    }

    const result = await generateText({
      model,
      system,
      prompt,
      maxOutputTokens: 4000,
      output: Output.object({ schema: summarySchema, name: "conversation_summary" }),
    });
    const analysis = result.output;
    await ctx.runMutation(internal.conversations.saveAnalysis, {
      conversationId: args.conversationId,
      summary: analysis.summary.trim(),
      keyPoints: analysis.keyPoints.slice(0, 12),
      actionItems: analysis.actionItems.slice(0, 30).map((item) => ({
        text: item.text,
        owner: nullToUndefined(item.owner),
        dueDate: nullToUndefined(item.dueDate),
      })),
      sentiment: analysis.sentiment,
      nextSteps: nullToUndefined(analysis.nextSteps),
      aiModelId: modelId,
    });
    return null;
  },
});
