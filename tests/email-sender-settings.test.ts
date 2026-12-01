import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEmailFrom,
  buildEmailSenderAddress,
  EMAIL_SENDER_DOMAIN,
  normalizeEmailSenderLocalPart,
} from "../convex/emailSenderSettings.lib.ts";

test("normalizes a personal sender against the fixed company domain", () => {
  assert.equal(EMAIL_SENDER_DOMAIN, "cyphersoft.co.za");
  assert.equal(normalizeEmailSenderLocalPart("  Jane.Doe  "), "jane.doe");
  assert.equal(buildEmailSenderAddress("Jane.Doe"), "jane.doe@cyphersoft.co.za");
  assert.equal(
    buildEmailFrom("Jane Doe", "jane.doe@cyphersoft.co.za"),
    "Jane Doe <jane.doe@cyphersoft.co.za>",
  );
});

test("rejects full addresses and unsafe local parts", () => {
  for (const value of ["", "jane@example.com", ".jane", "jane.", "jane..doe", "jane doe"]) {
    assert.throws(() => normalizeEmailSenderLocalPart(value));
  }
});

test("sanitizes profile names before creating a From header", () => {
  assert.equal(
    buildEmailFrom("Jane\r\nBcc: attacker", "jane@cyphersoft.co.za"),
    "Jane Bcc: attacker <jane@cyphersoft.co.za>",
  );
});
