import assert from "node:assert/strict";
import test from "node:test";
import { isManualProformaChange, PROFORMA_PROBABILITY } from "../convex/proformaRule.lib.ts";

test("80% (Proforma invoice) can't be chosen by hand, but a deal already there may stay", () => {
  assert.equal(PROFORMA_PROBABILITY, 80);
  assert.ok(isManualProformaChange(80, 50));
  assert.ok(isManualProformaChange(80, undefined));
  assert.ok(!isManualProformaChange(80, 80));
  assert.ok(!isManualProformaChange(50, 80));
  assert.ok(!isManualProformaChange(100, 80));
});

test("100% (Closed won) can't be chosen by hand either; lower steps stay free", async () => {
  const { isManualClosedWonChange, isManualProbabilityChoice } = await import("../convex/proformaRule.lib.ts");
  assert.ok(isManualClosedWonChange(100, 80));
  assert.ok(!isManualClosedWonChange(100, 100));
  assert.deepEqual(
    [0, 10, 20, 40, 50, 80, 100].filter((value) => isManualProbabilityChoice(value, 50)),
    [0, 10, 20, 40, 50],
  );
  assert.ok(isManualProbabilityChoice(100, 100));
  assert.ok(isManualProbabilityChoice(80, 80));
});
