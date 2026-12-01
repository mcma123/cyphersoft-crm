import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseContactDemoSource,
  contactWhatsAppNumbers,
  MAX_CONTACT_ACTIVITY_NOTE_LENGTH,
  validateContactActivityInput,
} from "../convex/contactActivity.lib.ts";

test("contact activity needs something to save and valid counts", () => {
  const base = { callsMade: 0, demosGiven: 0, note: "", hasDemoBooking: false };
  assert.equal(validateContactActivityInput(base).ok, false);
  assert.deepEqual(validateContactActivityInput({ ...base, note: "  Spoke to the operations manager  " }), {
    ok: true,
    callsMade: 0,
    demosGiven: 0,
    note: "Spoke to the operations manager",
  });
  assert.equal(validateContactActivityInput({ ...base, hasDemoBooking: true }).ok, true);
  assert.equal(validateContactActivityInput({ ...base, callsMade: 2 }).ok, true);
  assert.equal(validateContactActivityInput({ ...base, callsMade: -1 }).ok, false);
  assert.equal(validateContactActivityInput({ ...base, demosGiven: 1.5 }).ok, false);
  assert.equal(
    validateContactActivityInput({ ...base, note: "x".repeat(MAX_CONTACT_ACTIVITY_NOTE_LENGTH + 1) }).ok,
    false,
  );
});

test("demos booked from a contact link to its deal, else a single matching lead", () => {
  assert.deepEqual(chooseContactDemoSource({ deals: [{ _id: "d1" }], leads: [{ _id: "l1" }] }), {
    sourceDealId: "d1",
  });
  assert.deepEqual(chooseContactDemoSource({ deals: [], leads: [{ _id: "l1" }] }), { sourceLeadId: "l1" });
  assert.deepEqual(chooseContactDemoSource({ deals: [{ _id: "d1" }, { _id: "d2" }], leads: [] }), {});
  assert.deepEqual(chooseContactDemoSource({ deals: [], leads: [{ _id: "l1" }, { _id: "l2" }] }), {});
  assert.deepEqual(chooseContactDemoSource({ deals: [], leads: [] }), {});
});

test("WhatsApp prefers mobile, then the WhatsApp field, then phone", () => {
  assert.deepEqual(contactWhatsAppNumbers({ mobile: "082 111 2222", whatsapp: "083", phone: "011" }), {
    mobile: "082 111 2222",
    phone: "011",
  });
  assert.deepEqual(contactWhatsAppNumbers({ mobile: "", whatsapp: "083 444 5555", phone: "011" }), {
    mobile: "083 444 5555",
    phone: "011",
  });
  assert.deepEqual(contactWhatsAppNumbers({ phone: "011 222 3333" }), { mobile: "", phone: "011 222 3333" });
});
