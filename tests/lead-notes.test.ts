import assert from "node:assert/strict";
import test from "node:test";
import { canEditLeadNote, isSameLeadNote, isSystemLeadNote } from "../convex/leadNotes.lib.ts";

const tubs = { id: "user-tubs", profileKey: "sales_only" };
const michael = { id: "user-michael", profileKey: "sales_only" };
const julie = { id: "user-julie", profileKey: "sales_manager" };
const admin = { id: "user-admin", profileKey: "admin" };
const tubsNote = { text: "Called, wants a quote", authorUserId: "user-tubs", authorName: "Tubs", createdAt: "2026-11-02T10:00:00Z" };

test("authors edit their own notes; managers and admins edit any user note", () => {
  assert.equal(canEditLeadNote(tubs, tubsNote), true);
  assert.equal(canEditLeadNote(michael, tubsNote), false);
  assert.equal(canEditLeadNote(julie, tubsNote), true);
  assert.equal(canEditLeadNote(admin, tubsNote), true);
});

test("system notes are read-only for everyone", () => {
  const meta = { text: "Meta lead form submission", authorUserId: "user-bucket", authorName: "Meta lead form" };
  const imported = { text: "Old Zoho note", authorName: "Previous note" };
  assert.equal(isSystemLeadNote(meta), true);
  assert.equal(isSystemLeadNote(imported), true);
  assert.equal(isSystemLeadNote(tubsNote), false);
  assert.equal(canEditLeadNote(admin, meta), false);
  assert.equal(canEditLeadNote(admin, imported), false);
  assert.equal(canEditLeadNote(admin, { ...meta, authorName: "Booking link" }), false);
});

test("an edit names the note by its createdAt", () => {
  assert.equal(isSameLeadNote(tubsNote, "2026-11-02T10:00:00Z"), true);
  assert.equal(isSameLeadNote(tubsNote, "2026-11-02T11:00:00Z"), false);
  assert.equal(isSameLeadNote(undefined, ""), false);
});

test("notes that mention WhatsApp count as contact", async () => {
  const { noteMentionsWhatsApp } = await import("../convex/leadActivity.lib.ts");
  for (const text of ["WhatsApped the operations manager", "sent a whats app", "Whats-App message", "WHATSAPP"]) {
    assert.equal(noteMentionsWhatsApp(text), true, text);
  }
  for (const text of ["Called, wants a quote", "what's up", "app demo booked"]) {
    assert.equal(noteMentionsWhatsApp(text), false, text);
  }
});
