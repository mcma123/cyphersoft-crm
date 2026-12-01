import { normalizeWhatsAppNumber } from "../../../../convex/whatsapp.lib";

// Number rules are shared with the WhatsApp module (convex/whatsapp.lib.ts).
export { normalizeWhatsAppNumber };

export function getLeadWhatsAppUrl({
  mobile,
  phone,
}: {
  mobile?: string | null;
  phone?: string | null;
}) {
  for (const candidate of [mobile, phone]) {
    const number = normalizeWhatsAppNumber(candidate);
    if (number) return `https://wa.me/${number}`;
  }

  return null;
}
