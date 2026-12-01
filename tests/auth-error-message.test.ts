import assert from "node:assert/strict";
import test from "node:test";
import { getAuthErrorMessage } from "../src/lib/auth-error-message.ts";

test("hides credential-provider account and secret error codes", () => {
  assert.equal(getAuthErrorMessage(new Error("InvalidAccountId")), "Invalid username or password.");
  assert.equal(getAuthErrorMessage(new Error("InvalidSecret")), "Invalid username or password.");
  assert.equal(
    getAuthErrorMessage(new Error("Uncaught Error: InvalidSecret Called by client")),
    "Invalid username or password.",
  );
});

test("turns the provider rate-limit code into readable feedback", () => {
  assert.equal(
    getAuthErrorMessage(new Error("TooManyFailedAttempts")),
    "Too many failed sign-in attempts. Please try again later.",
  );
});
