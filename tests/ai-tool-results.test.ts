import assert from "node:assert/strict";
import test from "node:test";
import {
  GENERIC_TOOL_ERROR,
  requestKeyForToolCall,
  toolFailureFromMessage,
} from "../convex/ai/toolResults.lib.ts";

test("permission refusals reach the model word for word", () => {
  assert.deepEqual(toolFailureFromMessage("You do not have permission to change leads."), {
    ok: false,
    error: "You do not have permission to change leads.",
  });
});

test("unknown failures never leak internals", () => {
  assert.deepEqual(toolFailureFromMessage(null), { ok: false, error: GENERIC_TOOL_ERROR });
  assert.deepEqual(toolFailureFromMessage("   "), { ok: false, error: GENERIC_TOOL_ERROR });
});

test("a missing Google connection points the user to the Calendar page", () => {
  const result = toolFailureFromMessage("Connect this calendar provider before creating a meeting.");
  assert.equal(result.link, "/calendar");
  assert.match(result.error, /Google Calendar isn't connected/);
});

test("meeting request keys are stable and match the calendar's key rule", () => {
  const key = requestKeyForToolCall("toolu_01AbC:xyz/123");
  assert.equal(key, requestKeyForToolCall("toolu_01AbC:xyz/123"));
  assert.match(key, /^[a-zA-Z0-9_-]{8,120}$/);
  assert.match(requestKeyForToolCall("x"), /^[a-zA-Z0-9_-]{8,120}$/);
  assert.match(requestKeyForToolCall("y".repeat(500)), /^[a-zA-Z0-9_-]{8,120}$/);
  assert.notEqual(requestKeyForToolCall("call-a"), requestKeyForToolCall("call-b"));
});
