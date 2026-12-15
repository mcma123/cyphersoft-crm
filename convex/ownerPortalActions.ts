// Owner Portal AI summary: a short plain-English read of the period's numbers, written by the
// company chat model (AI settings). It gets totals only, never customer or contact details.
import { getAuthUserId } from "@convex-dev/auth/server";
import { generateText } from "ai";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { openRouter } from "./ai/agent";
import { ownerPresetValidator } from "./ownerPortal";

const SYSTEM = [
  "You write a short business update for the owner of a small South African business.",
  "Use only the numbers given. Do not invent causes you cannot see in them.",
  "Write 2 or 3 plain sentences (at most 70 words) in British English, amounts in rand as given.",
  "Say what grew or shrank, the single most important thing needing attention, and one practical next step.",
  "No headings, lists, greetings or emojis.",
].join(" ");

export const generateSummary = action({
  args: { preset: ownerPresetValidator },
  handler: async (ctx, args): Promise<{ text: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId || !(await ctx.runQuery(internal.ownerPortal.checkAdmin, { userId }))) {
      throw new ConvexError("Administrator access is required.");
    }
    const input = await ctx.runQuery(internal.ownerPortal.summaryInput, { preset: args.preset });
    let text: string;
    try {
      const result = await generateText({
        model: openRouter().chat(input.modelId),
        system: SYSTEM,
        prompt: input.facts,
        maxOutputTokens: 400,
      });
      text = result.text.trim();
    } catch (error) {
      console.warn("Owner summary failed", { error: String(error) });
      throw new ConvexError(
        "The AI summary couldn't be written right now. Check the AI settings, or try again in a minute.",
      );
    }
    if (!text) throw new ConvexError("The AI model returned an empty summary. Try again.");
    await ctx.runMutation(internal.ownerPortal.saveSummary, {
      periodKey: input.periodKey,
      text: text.slice(0, 1200),
      modelId: input.modelId,
    });
    return { text };
  },
});
