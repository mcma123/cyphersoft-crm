// Contact drawer rules (dependency-free; also used by tests).

export const MAX_CONTACT_ACTIVITY_NOTE_LENGTH = 10_000;
const MAX_ACTIVITY_COUNT = 1_000;

export function validateContactActivityInput(input: {
  callsMade: number;
  demosGiven: number;
  note: string;
  hasDemoBooking: boolean;
}) {
  for (const [label, value] of [
    ["Calls made", input.callsMade],
    ["Demos given", input.demosGiven],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_ACTIVITY_COUNT) {
      return { ok: false as const, error: `${label} must be a whole number from 0 to ${MAX_ACTIVITY_COUNT}.` };
    }
  }
  if (input.note.length > MAX_CONTACT_ACTIVITY_NOTE_LENGTH) {
    return { ok: false as const, error: "Notes must be 10,000 characters or fewer." };
  }
  const note = input.note.trim();
  if (!input.callsMade && !input.demosGiven && !input.hasDemoBooking && !note) {
    return { ok: false as const, error: "Enter activity, book a demo, or add a note before saving." };
  }
  return { ok: true as const, callsMade: input.callsMade, demosGiven: input.demosGiven, note };
}

// A demo booked from a contact links to that contact's open Deal (sourceContactId), otherwise
// to the single open Lead at the same organization with the same email. Ambiguous matches stay unlinked.
export function chooseContactDemoSource(input: {
  deals: ReadonlyArray<{ _id: string }>;
  leads: ReadonlyArray<{ _id: string }>;
}) {
  if (input.deals.length === 1) return { sourceDealId: input.deals[0]._id };
  if (input.deals.length === 0 && input.leads.length === 1) return { sourceLeadId: input.leads[0]._id };
  return {};
}

// WhatsApp uses the mobile number first, then the WhatsApp field, then the phone number.
export function contactWhatsAppNumbers(contact: {
  mobile?: string | null;
  whatsapp?: string | null;
  phone?: string | null;
}) {
  const primary = contact.mobile?.trim() || contact.whatsapp?.trim() || "";
  return { mobile: primary, phone: contact.phone?.trim() || "" };
}
