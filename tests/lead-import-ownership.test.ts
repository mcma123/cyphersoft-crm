import assert from "node:assert/strict";
import test from "node:test";
import { resolveLeadOwner } from "../convex/leadOwnership.lib.ts";

test("assigns imported leads to the authenticated actor", () => {
  assert.equal(resolveLeadOwner("Another User", "Importing User", "actor"), "Importing User");
  assert.equal(resolveLeadOwner(undefined, "Importing User", "actor"), "Importing User");
});

test("preserves manual lead owner selection and actor fallback", () => {
  assert.equal(
    resolveLeadOwner("Selected Owner", "Creating User", "requested-or-actor"),
    "Selected Owner",
  );
  assert.equal(resolveLeadOwner("  ", "Creating User", "requested-or-actor"), "Creating User");
});
