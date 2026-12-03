// Voice input for the AI assistant: the browser records a short clip and sends the bytes here; we pass
// them to OpenRouter's speech-to-text endpoint (a Whisper model from AI settings) and return the text.
// The audio is never stored.

import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalQuery } from "../_generated/server";
import { AssistantNotConfiguredError } from "./agent";
import { RATE_LIMIT_MESSAGE, assistantRateLimiter } from "./rateLimits";
import { requireActiveUserById } from "./settings";
import { resolveTranscriptionModelId } from "./settings.lib";
import { audioFileExtension, MAX_AUDIO_BYTES } from "./voice.lib";

const OPENROUTER_TRANSCRIPTIONS_URL = "https://openrouter.ai/api/v1/audio/transcriptions";

export const getTranscriptionModel = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    await requireActiveUserById(ctx, userId);
    const company = await ctx.db.query("ai_settings").first();
    return resolveTranscriptionModelId(company);
  },
});

export const transcribe = action({
  args: { audio: v.bytes(), mimeType: v.string() },
  handler: async (ctx, args): Promise<{ text: string }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const model: string = await ctx.runQuery(internal.ai.voice.getTranscriptionModel, { userId });
    if (args.audio.byteLength === 0) throw new ConvexError("The recording was empty. Please try again.");
    if (args.audio.byteLength > MAX_AUDIO_BYTES) {
      throw new ConvexError("That recording is too long. Keep voice messages under 2 minutes.");
    }
    const { ok } = await assistantRateLimiter.limit(ctx, "transcribe", { key: userId });
    if (!ok) throw new ConvexError(RATE_LIMIT_MESSAGE);

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new AssistantNotConfiguredError();

    const mimeType = args.mimeType.split(";")[0].trim().toLowerCase() || "audio/webm";
    const form = new FormData();
    form.append("model", model);
    form.append("file", new Blob([args.audio], { type: mimeType }), `voice.${audioFileExtension(mimeType)}`);

    const response = await fetch(OPENROUTER_TRANSCRIPTIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "X-Title": "Cyphersoft CRM" },
      body: form,
    });
    if (!response.ok) {
      console.error("Transcription failed", { status: response.status, model });
      throw new ConvexError("Couldn't turn that recording into text. Please try again or type your message.");
    }
    const payload = (await response.json()) as { text?: unknown };
    const text = typeof payload.text === "string" ? payload.text.trim() : "";
    if (!text) throw new ConvexError("I couldn't hear anything in that recording. Please try again.");
    return { text: text.slice(0, 4000) };
  },
});
