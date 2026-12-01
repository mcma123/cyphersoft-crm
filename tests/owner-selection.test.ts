import assert from "node:assert/strict";
import test from "node:test";
import {
  externalDisplayName,
  matchOwnerByName,
  matchesOwnerVariant,
  normalizeOwnerName,
} from "../convex/ownerMatching.lib.ts";

const variants = ["nthabiseng", "Nthabiseng Mokoena", "Nthabseng", "Ntabiseng", "Tubs"];

test("owner variants match regardless of case and spacing, and nothing else does", () => {
  for (const value of ["nthabiseng", "Nthabiseng", "  NTHABISENG  ", "Nthabiseng   Mokoena", "Nthabseng", "Ntabiseng", "tubs"]) {
    assert.equal(matchesOwnerVariant(value, variants), true, value);
  }
  for (const value of ["", null, undefined, "Michael", "Ntabiseng Mokoena Jr", "bucket", "Nthabiseng M."]) {
    assert.equal(matchesOwnerVariant(value, variants), false, String(value));
  }
  assert.equal(normalizeOwnerName("  A   B "), "a b");
});

test("typed owners resolve only to an exact CRM user by full name or username", () => {
  const users = [
    { id: "u1", fullName: "Tubs", username: "nthabiseng" },
    { id: "u2", fullName: "Michael", username: "mike" },
  ];
  assert.equal(matchOwnerByName(users, "tubs")?.id, "u1");
  assert.equal(matchOwnerByName(users, "Nthabiseng")?.id, "u1");
  assert.equal(matchOwnerByName(users, " MIKE ")?.id, "u2");
  assert.equal(matchOwnerByName(users, "Nthabseng"), null);
  assert.equal(matchOwnerByName(users, ""), null);
});

test("emails use the external name and fall back to the CRM name", () => {
  assert.equal(externalDisplayName({ fullName: "Tubs", emailDisplayName: "Nthabiseng Mokoena" }), "Nthabiseng Mokoena");
  assert.equal(externalDisplayName({ fullName: "Michael", emailDisplayName: "  " }), "Michael");
  assert.equal(externalDisplayName({ fullName: "Michael" }), "Michael");
});
