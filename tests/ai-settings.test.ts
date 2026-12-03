import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_TRANSCRIPTION_MODEL_ID,
  isValidModelId,
  resolveChatModelId,
  resolveTranscriptionModelId,
  roleLabel,
  sanitizeTimeZone,
  toolCapableModels,
} from "../convex/ai/settings.lib.ts";
import { assistantInstructions, describeNow } from "../convex/ai/instructions.lib.ts";

test("model ids follow OpenRouter's vendor/model shape", () => {
  assert.equal(isValidModelId("anthropic/claude-sonnet-5.5"), true);
  assert.equal(isValidModelId("~anthropic/claude-sonnet-latest"), true);
  assert.equal(isValidModelId("openai/gpt-5:free"), true);
  assert.equal(isValidModelId("claude"), false);
  assert.equal(isValidModelId("a/b c"), false);
  assert.equal(isValidModelId(`a/${"x".repeat(200)}`), false);
});

test("company default is used unless admins allow users to pick their own", () => {
  assert.equal(resolveChatModelId(null, null), DEFAULT_CHAT_MODEL_ID);
  const company = { chatModelId: "openai/gpt-5", allowUserModelOverride: false };
  assert.equal(resolveChatModelId(company, "google/gemini-3"), "openai/gpt-5");
  assert.equal(
    resolveChatModelId({ ...company, allowUserModelOverride: true }, "google/gemini-3"),
    "google/gemini-3",
  );
  assert.equal(resolveChatModelId({ ...company, allowUserModelOverride: true }, null), "openai/gpt-5");
  assert.equal(resolveChatModelId({ chatModelId: "bad id" }, null), DEFAULT_CHAT_MODEL_ID);
});

test("only listed Whisper models are accepted for speech-to-text", () => {
  assert.equal(resolveTranscriptionModelId(null), DEFAULT_TRANSCRIPTION_MODEL_ID);
  assert.equal(resolveTranscriptionModelId({ transcriptionModelId: "openai/whisper-1" }), "openai/whisper-1");
  assert.equal(
    resolveTranscriptionModelId({ transcriptionModelId: "someone/else" }),
    DEFAULT_TRANSCRIPTION_MODEL_ID,
  );
});

test("model picker keeps only text models that can call tools, without batch variants", () => {
  const models = toolCapableModels({
    data: [
      { id: "b/tool-model", name: "B Tool", context_length: 1000, supported_parameters: ["tools"], pricing: { prompt: "0.000003", completion: "0.000015" } },
      { id: "a/tool-model:batch", name: "Batch", supported_parameters: ["tools"] },
      { id: "c/no-tools", name: "No tools", supported_parameters: ["temperature"] },
      { id: "d/image", name: "Image", supported_parameters: ["tools"], architecture: { output_modalities: ["image"] } },
      { id: "A Tool", name: "Bad id", supported_parameters: ["tools"] },
      { id: "a/tool-model", name: "A Tool", supported_parameters: ["tools"], pricing: { prompt: "x" } },
    ],
  });
  assert.deepEqual(
    models.map((model) => model.id),
    ["a/tool-model", "b/tool-model"],
  );
  assert.equal(models[1].inputPricePerMillion, 3);
  assert.equal(models[1].outputPricePerMillion, 15);
  assert.equal(models[0].inputPricePerMillion, null);
  assert.deepEqual(toolCapableModels(null), []);
});

test("role labels and time zones", () => {
  assert.equal(roleLabel("sales_only"), "Salesperson");
  assert.equal(roleLabel("admin"), "Administrator");
  assert.equal(sanitizeTimeZone("Africa/Johannesburg", "UTC"), "Africa/Johannesburg");
  assert.equal(sanitizeTimeZone("America/Argentina/Buenos_Aires", "UTC"), "America/Argentina/Buenos_Aires");
  assert.equal(sanitizeTimeZone("<script>", "UTC"), "UTC");
  assert.equal(sanitizeTimeZone(undefined, "Africa/Johannesburg"), "Africa/Johannesburg");
});

test("instructions carry the user's role, local date and available tools", () => {
  const { localDate, localNow } = describeNow(new Date("2026-12-03T22:30:00Z"), "Africa/Johannesburg");
  assert.equal(localDate, "2026-12-04");
  assert.match(localNow, /4 December 2026/);
  const text = assistantInstructions(
    {
      productName: "Cyphersoft CRM",
      companyName: "Cyphersoft",
      userName: "Lerato Molefe",
      roleLabel: "Salesperson",
      timeZone: "Africa/Johannesburg",
      localNow,
      localDate,
    },
    ["search_leads", "create_lead"],
  );
  assert.match(text, /Lerato Molefe \(role: Salesperson\)/);
  assert.match(text, /Today's date is 2026-12-04/);
  assert.match(text, /search_leads, create_lead/);
  assert.match(text, /Never try to work around a permission/);
  assert.match(assistantInstructions({ productName: "", companyName: "", userName: "", roleLabel: "", timeZone: "UTC", localNow: "", localDate: "" }, []), /no tools/);
});

import { MAX_AUDIO_BYTES, MAX_RECORDING_SECONDS, audioFileExtension, formatRecordingTime } from "../convex/ai/voice.lib.ts";

test("voice recordings: format detection, limits and timer", () => {
  assert.equal(audioFileExtension("audio/webm;codecs=opus"), "webm");
  assert.equal(audioFileExtension("audio/mp4"), "m4a");
  assert.equal(audioFileExtension("AUDIO/OGG"), "ogg");
  assert.equal(audioFileExtension("application/octet-stream"), "webm");
  assert.equal(formatRecordingTime(0), "0:00");
  assert.equal(formatRecordingTime(65.7), "1:05");
  assert.equal(formatRecordingTime(MAX_RECORDING_SECONDS), "2:00");
  assert.ok(MAX_AUDIO_BYTES >= 2 * 1024 * 1024);
});

import { mergeForEdit, requestedChanges, taskEditPlan } from "../convex/ai/edits.lib.ts";

test("edits keep stored values and change only what was asked", () => {
  const stored = { firstName: "Thandi", lastName: "Nkosi", company: "Testco", email: "t@x.co", phone: "011", mobile: null };
  const merged = mergeForEdit(stored, ["firstName", "lastName", "company", "email", "phone", "mobile", "tag"], { phone: "021", tag: undefined });
  assert.deepEqual(merged, { firstName: "Thandi", lastName: "Nkosi", company: "Testco", email: "t@x.co", phone: "021" });
  assert.deepEqual(requestedChanges({ a: 1, b: undefined, c: "" }), { a: 1, c: "" });
});

test("task edits use the details save, the schedule save, or both", () => {
  assert.deepEqual(taskEditPlan({ dueTime: "15:00" }), { details: false, schedule: true });
  assert.deepEqual(taskEditPlan({ priority: "High" }), { details: true, schedule: false });
  assert.deepEqual(taskEditPlan({ status: "Done", dueDate: "2026-12-05" }), { details: true, schedule: true });
  assert.deepEqual(taskEditPlan({ dueTime: "" }), { details: false, schedule: true });
  assert.deepEqual(taskEditPlan({}), { details: false, schedule: false });
});
