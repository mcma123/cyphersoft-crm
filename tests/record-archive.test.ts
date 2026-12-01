import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_ARCHIVE_BATCH,
  archivePatch,
  archiveSummary,
  canActorArchiveRecord,
  canArchiveAnyRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch,
} from "../convex/recordArchive.lib.ts";

test("only managers and administrators may archive records they do not own", () => {
  assert.equal(canArchiveAnyRecord("admin"), true);
  assert.equal(canArchiveAnyRecord("sales_manager"), true);
  assert.equal(canArchiveAnyRecord("sales_only"), false);
  assert.equal(canActorArchiveRecord("sales_only", true), true);
  assert.equal(canActorArchiveRecord("sales_only", false), false);
  assert.equal(canActorArchiveRecord("sales_plus_development", false), false);
  assert.equal(canActorArchiveRecord("sales_manager", false), true);
});

test("archive scope separates active and archived records", () => {
  const active = { archivedAt: undefined };
  const archived = { archivedAt: "2026-10-08T10:00:00.000Z" };
  assert.equal(isRecordArchived(active), false);
  assert.equal(isRecordArchived(archived), true);
  assert.equal(matchesArchiveScope(active), true);
  assert.equal(matchesArchiveScope(archived), false);
  assert.equal(matchesArchiveScope(archived, "archived"), true);
  assert.equal(normalizeArchiveScope("archived"), "archived");
  assert.equal(normalizeArchiveScope("anything"), "active");
  assert.equal(normalizeArchiveScope(undefined), "active");
});

test("archive batches are unique, non-empty, and capped", () => {
  assert.deepEqual(uniqueArchiveBatch(["a", "a", "b"]), { ids: ["a", "b"], error: null });
  assert.match(uniqueArchiveBatch([]).error ?? "", /at least one/);
  const tooMany = Array.from({ length: MAX_ARCHIVE_BATCH + 1 }, (_, index) => `id-${index}`);
  assert.match(uniqueArchiveBatch(tooMany).error ?? "", /limited to 100/);
});

test("archive patches set and clear metadata, and summaries report each outcome", () => {
  assert.deepEqual(archivePatch(true, "user-1", "now"), { archivedAt: "now", archivedByUserId: "user-1" });
  assert.deepEqual(archivePatch(false, "user-1", "now"), { archivedAt: undefined, archivedByUserId: undefined });
  assert.equal(archiveSummary({ affected: 3, unchanged: 1, forbidden: 2 }, true), "3 archived, 1 already archived, 2 not yours to archive.");
  assert.equal(archiveSummary({ affected: 2, unchanged: 0, forbidden: 0 }, false), "2 restored.");
});

test("ownership refusals name the blocked records, their owners, and what to do", async () => {
  const { ownershipRefusalMessage } = await import("../convex/recordArchive.lib.ts");
  const noun = { singular: "deal", plural: "deals" };
  assert.equal(
    ownershipRefusalMessage({ noun, archived: true, selectedCount: 5, blocked: [{ label: "Sunrise Traders", owner: "Jane Doe" }, { label: "Hill Holdings", owner: "" }] }),
    'Nothing was archived. 2 of the 5 selected deals belong to someone else: "Sunrise Traders" (owner: Jane Doe), "Hill Holdings" (no owner set). Sales users can only archive deals they own. Deselect them and try again, or ask a sales manager or administrator to archive them.',
  );
  assert.match(
    ownershipRefusalMessage({ noun, archived: false, selectedCount: 1, blocked: [{ label: "Sunrise", owner: "Jane" }] }),
    /^Nothing was restored\. The selected deal belongs to someone else: "Sunrise" \(owner: Jane\)\..*Deselect it/,
  );
  const many = Array.from({ length: 5 }, (_, index) => ({ label: `S${index}`, owner: "Jane" }));
  assert.match(ownershipRefusalMessage({ noun, archived: true, selectedCount: 5, blocked: many }), /All 5 selected deals.*and 2 more\./);
});
