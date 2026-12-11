import assert from "node:assert/strict";
import test from "node:test";
import { ConvexError } from "convex/values";

import { readableErrorMessage } from "../src/lib/archive-error-toast.ts";

test("production ConvexError shows its data, not the redacted 'Server Error' message", () => {
  const error = new ConvexError(
    "Booking links need your Google Calendar connected with booking permission. Open Calendar → Integrations and connect (or reconnect) Google.",
  );
  error.message = "[CONVEX A(bulkEmailActions:sendBulkEmail)] [Request ID: 98bdf3f4870bb733] Server Error Called by client";
  assert.equal(
    readableErrorMessage(error, "The emails could not be sent."),
    "Booking links need your Google Calendar connected with booking permission. Open Calendar → Integrations and connect (or reconnect) Google.",
  );
});

test("development error text is reduced to the thrown message", () => {
  const error = new Error(
    "[CONVEX A(x:y)] [Request ID: abc] Server Error\nUncaught ConvexError: Choose who to email first.\n    at handler (../convex/x.ts:1:1)",
  );
  assert.equal(readableErrorMessage(error, "fallback"), "Choose who to email first.");
});

test("non-errors use the fallback", () => {
  assert.equal(readableErrorMessage("nope", "The emails could not be sent."), "The emails could not be sent.");
});
