// Single-demo detail edits (dependency-free; also used by tests/browser).
// Notes are one editable text field on the demo; status changes from the board or the
// details view use the same side-effect-free allowlist as bulk updates.

export const DEMO_NOTES_MAX_LENGTH = 5000;

export function normalizeDemoNotes(rawValue: string) {
  const value = rawValue.trim();
  if (value.length > DEMO_NOTES_MAX_LENGTH) {
    return {
      ok: false as const,
      error: `Demo notes can be at most ${DEMO_NOTES_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true as const, value };
}

// Statuses a single demo can move to without extra input (no outcome, no new time).
// Same set as DEMO_BULK_STATUSES; kept import-free so tests can load this file directly.
export const DEMO_DIRECT_STATUSES = ["Cancelled", "No-show"] as const;

export function validateDemoDirectStatus(rawValue: string) {
  const value = rawValue.trim();
  return (DEMO_DIRECT_STATUSES as readonly string[]).includes(value)
    ? { ok: true as const, value: value as (typeof DEMO_DIRECT_STATUSES)[number] }
    : {
        ok: false as const,
        error: "Only Cancelled or No-show can be set directly. Complete or reschedule the demo instead.",
      };
}

// Who to contact for a demo, shown at the bottom of the Demos details sheet: the demo's lead
// (its own source lead, else its source deal's lead), else the source deal's contact.
type DemoLeadSource = {
  _id: string;
  archivedAt?: string;
  firstName?: string;
  lastName?: string;
  contactName?: string;
  name?: string;
  company: string;
  title?: string;
  email: string;
  phone: string;
  mobile?: string;
  ownerName: string;
  status: string;
  leadStatus?: string;
};
type DemoDealSource = {
  name: string;
  account?: string;
  contactName: string;
  contactEmail: string;
  ownerName: string;
};

const text = (value: string | undefined | null) => value?.trim() || null;

export function demoLeadContact(lead: DemoLeadSource | null, deal: DemoDealSource | null) {
  if (lead) {
    const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ");
    return {
      leadId: lead._id,
      name: text(lead.contactName) ?? text(person) ?? text(lead.name) ?? lead.company,
      company: text(lead.company),
      title: text(lead.title),
      email: text(lead.email),
      phone: text(lead.phone),
      mobile: text(lead.mobile),
      ownerName: text(lead.ownerName),
      status: text(lead.leadStatus) ?? text(lead.status),
      archived: Boolean(lead.archivedAt),
    };
  }
  if (deal) {
    return {
      leadId: null,
      name: text(deal.contactName) ?? deal.name,
      company: text(deal.account) ?? text(deal.name),
      title: null,
      email: text(deal.contactEmail),
      phone: null,
      mobile: null,
      ownerName: text(deal.ownerName),
      status: null,
      archived: false,
    };
  }
  return null;
}
