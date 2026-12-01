// Contact → Lead conversion rules (import-free so node tests and the browser can load it).
// The mutations live in leads.ts (`convertContactToLead`, `convertContactsToLeads`).

export const CONTACT_LEAD_SOURCE = "Existing Contact";
export const CONTACT_LEAD_DATA_SOURCE = "Contacts module";

export type ContactLeadSkipReason = "archived" | "no-email";

export type ContactForLead = {
  fullName: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone: string;
  mobile?: string;
  title: string;
  position: string;
  mailingStateProvince?: string;
  archivedAt?: string;
};

export type ContactLeadInput = {
  firstName: string;
  lastName: string;
  contactName: string;
  company: string;
  email: string;
  phone: string;
  mobile: string;
  title: string;
  state: string;
  leadSource: string;
  leadStatus: "New";
  rating: string;
  dataSource: string;
};

const clean = (value: string | undefined | null) => (value ?? "").replace(/\s+/g, " ").trim();

/** First and last name: the stored ones, else the full name split into first word + the rest. */
export function contactLeadName(contact: Pick<ContactForLead, "fullName" | "firstName" | "lastName">) {
  const first = clean(contact.firstName);
  const last = clean(contact.lastName);
  if (first && last) return { firstName: first, lastName: last };
  const parts = clean(contact.fullName).split(" ").filter(Boolean);
  return { firstName: first || parts[0] || "", lastName: last || parts.slice(1).join(" ") };
}

export function contactToLeadInput(
  contact: ContactForLead,
  links: { organizationName?: string | null; accountName?: string | null; organizationRegion?: string | null } = {},
): { ok: true; input: ContactLeadInput } | { ok: false; reason: ContactLeadSkipReason } {
  if (contact.archivedAt) return { ok: false, reason: "archived" };
  const email = clean(contact.email);
  if (!email) return { ok: false, reason: "no-email" };
  const { firstName, lastName } = contactLeadName(contact);
  const contactName = clean(contact.fullName) || [firstName, lastName].filter(Boolean).join(" ");
  return {
    ok: true,
    input: {
      firstName,
      // Leads require a last name; a single-word contact repeats it rather than failing.
      lastName: lastName || firstName,
      contactName,
      company: clean(links.organizationName) || clean(links.accountName) || contactName,
      email,
      phone: clean(contact.phone),
      mobile: clean(contact.mobile),
      title: clean(contact.title) || clean(contact.position),
      state: clean(contact.mailingStateProvince) || clean(links.organizationRegion),
      leadSource: CONTACT_LEAD_SOURCE,
      leadStatus: "New",
      rating: "Unrated",
      dataSource: CONTACT_LEAD_DATA_SOURCE,
    },
  };
}

const nameKey = (value: string | undefined | null) => clean(value).toLowerCase();
const emailKey = (value: string | undefined | null) => clean(value).toLowerCase();

export type LeadForMatch = {
  email: string;
  name: string;
  contactName?: string;
  leadStatus?: string;
  archivedAt?: string;
};

/** An open lead (not archived, Converted, or Disqualified) with the contact's email or name. */
export function matchesOpenLead(contact: Pick<ContactForLead, "email" | "fullName">, lead: LeadForMatch) {
  if (lead.archivedAt) return false;
  if (lead.leadStatus === "Converted" || lead.leadStatus === "Disqualified") return false;
  const email = emailKey(contact.email);
  const name = nameKey(contact.fullName);
  return Boolean(
    (email && emailKey(lead.email) === email) || (name && nameKey(lead.contactName || lead.name) === name),
  );
}

export type ContactLeadBulkResult = {
  created: number;
  existing: number;
  skippedNoEmail: number;
  skippedArchived: number;
  failed: number;
};

export function emptyContactLeadResult(): ContactLeadBulkResult {
  return { created: 0, existing: 0, skippedNoEmail: 0, skippedArchived: 0, failed: 0 };
}

export function addContactLeadResults(a: ContactLeadBulkResult, b: ContactLeadBulkResult): ContactLeadBulkResult {
  return {
    created: a.created + b.created,
    existing: a.existing + b.existing,
    skippedNoEmail: a.skippedNoEmail + b.skippedNoEmail,
    skippedArchived: a.skippedArchived + b.skippedArchived,
    failed: a.failed + b.failed,
  };
}

export function contactLeadSummary(result: ContactLeadBulkResult) {
  const parts = [`${result.created} lead${result.created === 1 ? "" : "s"} created`];
  if (result.existing) parts.push(`${result.existing} already lead${result.existing === 1 ? "" : "s"}`);
  if (result.skippedNoEmail) parts.push(`${result.skippedNoEmail} skipped (no email)`);
  if (result.skippedArchived) parts.push(`${result.skippedArchived} skipped (archived)`);
  if (result.failed) parts.push(`${result.failed} failed`);
  return parts.join(" · ");
}
