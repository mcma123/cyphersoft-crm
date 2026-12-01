import { rankSearchRecords, type SearchableRecord } from "./globalSearch.lib";

type Recipient = {
  id: string; kind: "lead" | "deal"; name: string;
  company: string; contactName: string; email: string | null;
};

export function validRecipientEmail(value: string | null | undefined) {
  const email = value?.trim().toLowerCase() ?? "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const MAX_DOCUMENT_EMAIL_RECIPIENTS = 20;
const RECIPIENT_SEPARATOR = /[;,\s]+/;

// Quote/invoice "To" accepts several addresses separated by ";", "," or spaces.
// Returns de-duplicated valid addresses (lowercased, input order) and the entries that are not emails.
export function parseRecipientEmails(value: string | null | undefined) {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const part of (value ?? "").split(RECIPIENT_SEPARATOR)) {
    const entry = part.trim();
    if (!entry) continue;
    const email = validRecipientEmail(entry);
    if (!email) invalid.push(entry);
    else if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

export function recipientListError(parsed: { emails: string[]; invalid: string[] }) {
  if (parsed.invalid.length) {
    const shown = parsed.invalid.slice(0, 3).join(", ");
    return `Not a valid email address: ${shown}${parsed.invalid.length > 3 ? "…" : ""}`;
  }
  if (!parsed.emails.length) return "Choose a recipient or enter a valid email address.";
  if (parsed.emails.length > MAX_DOCUMENT_EMAIL_RECIPIENTS)
    return `Send to at most ${MAX_DOCUMENT_EMAIL_RECIPIENTS} recipients at once.`;
  return null;
}

// The search term is the entry being typed after the last separator.
export function currentRecipientEntry(value: string) {
  const parts = value.split(/[;,]/);
  return (parts[parts.length - 1] ?? "").trim();
}

// Replaces the entry being typed with the chosen address and leaves the input ready for another.
export function appendRecipientEmail(value: string, email: string) {
  const parts = value.split(/[;,]/).map((part) => part.trim());
  parts[parts.length - 1] = email;
  const unique = parts.filter(Boolean).filter((part, index, all) =>
    all.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index);
  return `${unique.join("; ")}; `;
}

/**
 * The address the Send quote dialog starts with: the linked deal's contact email, then the deal's
 * source contact, then its source lead (the same order the recipient search uses).
 */
export function quoteLinkedRecipientEmail(sources: {
  deal?: { contactEmail?: string | null } | null;
  contact?: { email?: string | null } | null;
  lead?: { email?: string | null } | null;
}) {
  return validRecipientEmail(sources.deal?.contactEmail)
    ?? validRecipientEmail(sources.contact?.email)
    ?? validRecipientEmail(sources.lead?.email);
}

type Lead = {
  _id: string; name: string; company: string; email: string;
  firstName?: string; lastName?: string; contactName?: string; updatedAt: string;
};
type Deal = {
  _id: string; name: string; account: string; contactName: string; contactEmail: string;
  sourceLeadId?: string; sourceContactId?: string; updatedAt: string;
};

export function searchQuoteEmailRecipients(
  leads: Lead[], deals: Deal[], contacts: Array<{ _id: string; email: string }>, search: string,
) {
  if (!search.trim()) return [];
  const leadById = new Map(leads.map(lead => [String(lead._id), lead]));
  const contactById = new Map(contacts.map(contact => [String(contact._id), contact]));
  const records: SearchableRecord<Recipient>[] = [
    ...leads.map(lead => {
      const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.name;
      const email = validRecipientEmail(lead.email);
      const value = { id: String(lead._id), kind: "lead" as const, name: person,
        company: lead.company, contactName: lead.contactName ?? "", email };
      return { value, primary: person, fields: [person, lead.name, lead.company, lead.contactName, lead.email], updatedAt: lead.updatedAt };
    }),
    ...deals.map(deal => {
      const lead = deal.sourceLeadId ? leadById.get(String(deal.sourceLeadId)) : undefined;
      const contact = deal.sourceContactId ? contactById.get(String(deal.sourceContactId)) : undefined;
      const email = validRecipientEmail(deal.contactEmail) ?? validRecipientEmail(contact?.email) ?? validRecipientEmail(lead?.email);
      const value = { id: String(deal._id), kind: "deal" as const, name: deal.name,
        company: deal.account, contactName: deal.contactName || lead?.name || "", email };
      return { value, primary: deal.name, fields: [deal.name, deal.account, deal.contactName, lead?.name, lead?.firstName, lead?.lastName, lead?.contactName, email], updatedAt: deal.updatedAt };
    }),
  ];
  return rankSearchRecords(records, search, 20);
}

/**
 * The person's name for each address on a quote/invoice email, so {{first_name}} and {{name}} can be
 * filled in: an Organization Contact first, then a Lead, then a Deal contact. Unknown addresses get "".
 */
export function recipientNamesByEmail(
  emails: string[],
  leads: Lead[],
  deals: Deal[],
  contacts: Array<{ email: string; fullName: string }>,
) {
  const names = new Map<string, string>();
  const remember = (email: string | null | undefined, name: string | null | undefined) => {
    const key = validRecipientEmail(email);
    const value = name?.trim();
    if (key && value && emails.includes(key) && !names.has(key)) names.set(key, value);
  };
  for (const contact of contacts) remember(contact.email, contact.fullName);
  for (const lead of leads) {
    remember(lead.email, [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name);
  }
  for (const deal of deals) remember(deal.contactEmail, deal.contactName);
  return emails.map((email) => ({ email, name: names.get(email) ?? "" }));
}
