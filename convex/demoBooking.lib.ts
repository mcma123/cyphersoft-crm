// Demos-page booking rules: every demo is booked for exactly one Lead or Deal at an organization,
// and the Schedule demo dialog searches those records (optionally scoped to one organization).
import { rankSearchRecords, type SearchableRecord } from "./globalSearch.lib";

export type DemoSourceKind = "lead" | "deal";

export function requireSingleDemoSource(input: { sourceLeadId?: string; sourceDealId?: string }) {
  if (input.sourceLeadId && input.sourceDealId) {
    return { ok: false as const, error: "Choose either a lead or a deal for this demo, not both." };
  }
  if (input.sourceLeadId) return { ok: true as const, kind: "lead" as const, id: input.sourceLeadId };
  if (input.sourceDealId) return { ok: true as const, kind: "deal" as const, id: input.sourceDealId };
  return { ok: false as const, error: "Choose the lead or deal this demo is for." };
}

type OrganizationRef = { _id: string; name: string; archivedAt?: string };

export type DemoSourceLead = {
  _id: string;
  organizationId?: string;
  company: string;
  name: string;
  firstName?: string;
  lastName?: string;
  contactName?: string;
  email: string;
  status: string;
  ownerName: string;
  archivedAt?: string;
  updatedAt: string;
};

export type DemoSourceDeal = {
  _id: string;
  organizationId?: string;
  account: string;
  name: string;
  contactName: string;
  contactEmail: string;
  stage: string;
  status: string;
  ownerName: string;
  sourceLeadId?: string;
  archivedAt?: string;
  updatedAt: string;
};

// Leads that already became Deals, or were disqualified, are not offered for new demos.
export const DEMO_SOURCE_EXCLUDED_LEAD_STATUSES = ["Converted", "Disqualified"] as const;

function sameName(left: string | undefined, right: string | undefined) {
  const a = (left ?? "").trim().toLocaleLowerCase();
  return Boolean(a) && a === (right ?? "").trim().toLocaleLowerCase();
}

export function leadBelongsToOrganization(lead: Pick<DemoSourceLead, "organizationId" | "company">, organization: OrganizationRef) {
  return lead.organizationId ? String(lead.organizationId) === String(organization._id) : sameName(lead.company, organization.name);
}

export function dealBelongsToOrganization(
  deal: Pick<DemoSourceDeal, "organizationId" | "account">,
  organization: OrganizationRef,
  sourceLead?: Pick<DemoSourceLead, "organizationId"> | null,
) {
  if (deal.organizationId) return String(deal.organizationId) === String(organization._id);
  if (sourceLead?.organizationId) return String(sourceLead.organizationId) === String(organization._id);
  return sameName(deal.account, organization.name);
}

/**
 * A lead/deal with no organization link whose name matches no active organization ("No organization yet" in the
 * picker) may be booked at the organization the user chooses or creates; booking then links it there.
 * Records already linked, or named after another existing organization, must still belong to the organization.
 */
export function canLinkUnmatchedRecord(
  record: { organizationId?: string; name: string; sourceLeadOrganizationId?: string },
  organizations: readonly Pick<OrganizationRef, "name" | "archivedAt">[],
) {
  if (record.organizationId || record.sourceLeadOrganizationId) return false;
  return !organizations.some((organization) => !organization.archivedAt && sameName(organization.name, record.name));
}

export function isBookableLead(lead: Pick<DemoSourceLead, "archivedAt" | "status">) {
  return !lead.archivedAt && !(DEMO_SOURCE_EXCLUDED_LEAD_STATUSES as readonly string[]).includes(lead.status);
}

export function isBookableDeal(deal: Pick<DemoSourceDeal, "archivedAt" | "status">) {
  return !deal.archivedAt && deal.status !== "Closed Lost";
}

export type DemoOpportunityOption = {
  kind: DemoSourceKind;
  id: string;
  title: string;
  subtitle: string;
  organizationId: string | null;
  organizationName: string | null;
  /** The record's account/company name: suggested name when its organization must be created. */
  accountName: string;
  contactName: string;
  email: string | null;
};

function validEmail(value: string | null | undefined) {
  const email = value?.trim().toLowerCase() ?? "";
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const DEMO_OPPORTUNITY_LIMIT = 20;

export function searchDemoOpportunityOptions(input: {
  leads: readonly DemoSourceLead[];
  deals: readonly DemoSourceDeal[];
  organizations: readonly OrganizationRef[];
  search: string;
  organizationId?: string;
  limit?: number;
}): DemoOpportunityOption[] {
  const search = input.search.trim();
  const limit = input.limit ?? DEMO_OPPORTUNITY_LIMIT;
  const activeOrganizations = input.organizations.filter((organization) => !organization.archivedAt);
  const organizationById = new Map(activeOrganizations.map((organization) => [String(organization._id), organization]));
  const organizationByName = new Map(activeOrganizations.map((organization) => [organization.name.trim().toLocaleLowerCase(), organization]));
  const scopedOrganization = input.organizationId ? organizationById.get(String(input.organizationId)) : undefined;
  if (input.organizationId && !scopedOrganization) return [];
  if (!scopedOrganization && search.length < 2) return [];
  const leadById = new Map(input.leads.map((lead) => [String(lead._id), lead]));

  const organizationFor = (organizationId: string | undefined, name: string) =>
    (organizationId ? organizationById.get(String(organizationId)) : undefined) ??
    (organizationId ? undefined : organizationByName.get(name.trim().toLocaleLowerCase()));

  const records: SearchableRecord<DemoOpportunityOption>[] = [];
  for (const lead of input.leads) {
    if (!isBookableLead(lead)) continue;
    if (scopedOrganization && !leadBelongsToOrganization(lead, scopedOrganization)) continue;
    // A record whose organization isn't in Organizations yet is still offered (organization: null); the dialog then
    // asks for the organization to be chosen or created, and booking checks it belongs to that organization.
    const organization = scopedOrganization ?? organizationFor(lead.organizationId, lead.company);
    const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.name;
    records.push({
      value: {
        kind: "lead",
        id: String(lead._id),
        title: person,
        subtitle: `Lead · ${lead.status} · ${lead.ownerName}${organization ? "" : " · No organization yet"}`,
        organizationId: organization ? String(organization._id) : null,
        organizationName: organization ? organization.name : null,
        accountName: lead.company,
        contactName: lead.contactName || person,
        email: validEmail(lead.email),
      },
      primary: person,
      fields: [person, lead.name, lead.company, lead.contactName, lead.email, organization?.name],
      updatedAt: lead.updatedAt,
    });
  }
  for (const deal of input.deals) {
    if (!isBookableDeal(deal)) continue;
    const sourceLead = deal.sourceLeadId ? leadById.get(String(deal.sourceLeadId)) : undefined;
    if (scopedOrganization && !dealBelongsToOrganization(deal, scopedOrganization, sourceLead)) continue;
    const organization =
      scopedOrganization ?? organizationFor(deal.organizationId ?? sourceLead?.organizationId, deal.account);
    records.push({
      value: {
        kind: "deal",
        id: String(deal._id),
        title: deal.name,
        subtitle: `Deal · ${deal.stage} · ${deal.ownerName}${organization ? "" : " · No organization yet"}`,
        organizationId: organization ? String(organization._id) : null,
        organizationName: organization ? organization.name : null,
        accountName: deal.account,
        contactName: deal.contactName || sourceLead?.name || "",
        email: validEmail(deal.contactEmail) ?? validEmail(sourceLead?.email),
      },
      primary: deal.name,
      fields: [deal.name, deal.account, deal.contactName, sourceLead?.name, organization?.name],
      updatedAt: deal.updatedAt,
    });
  }

  if (!search) {
    return records
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, limit)
      .map((record) => record.value);
  }
  return rankSearchRecords(records, search, limit);
}

// Calendar: an Online demo with an active linked provider meeting is represented by that
// meeting (which carries the join link), so the plain demo projection is skipped.
export function shouldProjectDemo(
  demo: { status: string; calendarEventId?: string },
  activeCalendarEventIds: ReadonlySet<string>,
) {
  if (demo.status === "Cancelled") return false;
  return !(demo.calendarEventId && activeCalendarEventIds.has(String(demo.calendarEventId)));
}

// A demo can receive a new online meeting while it is upcoming and has no active one.
export function canAttachDemoMeeting(
  demo: { status: string },
  linkedEvent: { eventStatus?: string } | null,
) {
  if (demo.status !== "Scheduled" && demo.status !== "Rescheduled") {
    return { ok: false as const, error: "Online meetings can only be added to scheduled demos." };
  }
  if (linkedEvent && linkedEvent.eventStatus !== "cancelled") {
    return { ok: false as const, error: "This demo already has an online meeting." };
  }
  return { ok: true as const };
}
