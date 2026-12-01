import assert from "node:assert/strict";
import test from "node:test";
import {
  LOSS_REASONS,
  lossReasonOptions,
  normalizeLossReason,
} from "../convex/lossReasons.lib.ts";

test("the eleven default loss reasons are offered in order", () => {
  assert.deepEqual(LOSS_REASONS, [
    "Price too high",
    "Lost to competitor",
    "Budget constraints",
    "Timing / no decision made",
    "Chose an in-house solution",
    "Not a fit for our offering",
    "Already a customer",
    "Not interested - do not contact requested",
    "No response / lost contact",
    "Incorrect contact details/call blocked",
    "Other",
  ]);
});

test("only listed reasons or empty are accepted; an unchanged legacy reason survives edits", () => {
  assert.deepEqual(normalizeLossReason(" Budget constraints "), { ok: true, value: "Budget constraints" });
  assert.deepEqual(normalizeLossReason(""), { ok: true, value: "" });
  assert.equal(normalizeLossReason("Too expensive").ok, false);
  assert.deepEqual(normalizeLossReason("Too expensive", "Too expensive"), { ok: true, value: "Too expensive" });
  assert.equal(normalizeLossReason("Something else", "Too expensive").ok, false);
});

test("dropdown keeps a legacy reason visible ahead of the fixed list", () => {
  assert.deepEqual(lossReasonOptions(), [...LOSS_REASONS]);
  assert.deepEqual(lossReasonOptions("Lost to competitor"), [...LOSS_REASONS]);
  assert.deepEqual(lossReasonOptions("Too expensive"), ["Too expensive", ...LOSS_REASONS]);
});
