// Pure helpers for AI assistant tool results. Import-free so Node tests can load it.

export type ToolFailure = { ok: false; error: string; hint?: string; link?: string };

export const GENERIC_TOOL_ERROR = "Something went wrong while doing that. Nothing was changed.";

/** Turn a server refusal message into a result the model can explain to the user. */
export function toolFailureFromMessage(message: string | null | undefined): ToolFailure {
  const text = message?.trim() || GENERIC_TOOL_ERROR;
  if (/Connect this calendar provider/i.test(text)) {
    return {
      ok: false,
      error: "Your Google Calendar isn't connected, so I can't create a Google Meet.",
      hint: "Connect Google Meet on the Calendar page (Integrations), then ask me again.",
      link: "/calendar",
    };
  }
  return { ok: false, error: text };
}

/**
 * Stable request key for a tool call, so a retried approval never books the same meeting twice.
 * Matches the calendar's requestKey rule: 8-120 characters of letters, digits, "_" or "-".
 */
export function requestKeyForToolCall(toolCallId: string) {
  const safe = toolCallId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
  return `ai-${safe.padEnd(8, "0")}`;
}
