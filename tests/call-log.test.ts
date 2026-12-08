import assert from "node:assert/strict";
import test from "node:test";
import { CALL_OUTCOMES, callLogNote, callOutcomeLabel, dialableNumbers, telHref } from "../convex/callLog.lib.ts";

test("telHref turns SA numbers into international tel links", () => {
  assert.equal(telHref("082 555 1234"), "tel:+27825551234");
  assert.equal(telHref("+27 (0)21 555 1234"), "tel:+27215551234");
  assert.equal(telHref("0027 82 555 1234"), "tel:+27825551234");
  assert.equal(telHref(""), null);
  assert.equal(telHref(undefined), null);
  assert.equal(telHref("n/a"), null);
});

test("dialableNumbers keeps usable numbers once, in the given order", () => {
  assert.deepEqual(
    dialableNumbers([
      { label: "Mobile", value: "082 555 1234" },
      { label: "Phone", value: "+27825551234" },
      { label: "Office", value: "" },
      { label: "Other", value: "021 555 9999" },
    ]),
    [
      { label: "Mobile", value: "082 555 1234", href: "tel:+27825551234" },
      { label: "Other", value: "021 555 9999", href: "tel:+27215559999" },
    ],
  );
});

test("callLogNote puts the outcome and number first, then the notes", () => {
  assert.equal(callLogNote({ outcome: "no_answer", number: "082 555 1234" }), "Call · No answer · 082 555 1234");
  assert.equal(
    callLogNote({ outcome: "connected", note: "  Wants a demo next week. " }),
    "Call · Spoke to them\nWants a demo next week.",
  );
  assert.equal(callOutcomeLabel("call_back"), "Asked to call back");
  assert.equal(new Set(CALL_OUTCOMES.map((o) => o.value)).size, CALL_OUTCOMES.length);
});
