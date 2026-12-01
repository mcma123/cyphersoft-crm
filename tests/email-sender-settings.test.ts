import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEmailFrom,
  buildEmailSenderAddress,
  normalizeEmailSenderLocalPart,
} from "../convex/emailSenderSettings.lib.ts";

test("normalizes a personal sender against the company sender domain", () => {
  assert.equal(normalizeEmailSenderLocalPart("  Jane.Doe  "), "jane.doe");
  assert.equal(buildEmailSenderAddress("Jane.Doe", "cyphersoft.co.za"), "jane.doe@cyphersoft.co.za");
  assert.equal(
    buildEmailFrom("Jane Doe", "jane.doe@cyphersoft.co.za"),
    "Jane Doe <jane.doe@cyphersoft.co.za>",
  );
});

test("the sender address uses the domain it is given (the live Company Profile)", () => {
  assert.equal(buildEmailSenderAddress("Sales", "Acme.Example"), "sales@acme.example");
  assert.throws(
    () => normalizeEmailSenderLocalPart("sales@acme.example", "acme.example"),
    /Enter only the part before @acme\.example\./,
  );
});

test("a blank display name falls back to the given company name", () => {
  assert.equal(buildEmailFrom("  ", "sales@acme.example", "Acme Learning"), "Acme Learning <sales@acme.example>");
  assert.equal(buildEmailFrom("", "jane@cyphersoft.co.za"), "Cyphersoft <jane@cyphersoft.co.za>");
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
