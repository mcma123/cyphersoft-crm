// Demos-page booking rules: every demo is booked for exactly one Lead or Deal at a school,
// and the Schedule demo dialog searches those records (optionally scoped to one school).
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

type SchoolRef = { _id: string; name: string; archivedAt?: string };

export type DemoSourceLead = {
  _id: string;
  schoolId?: string;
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
  schoolId?: string;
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

export function leadBelongsToSchool(lead: Pick<DemoSourceLead, "schoolId" | "company">, school: SchoolRef) {
  return lead.schoolId ? String(lead.schoolId) === String(school._id) : sameName(lead.company, school.name);
}

export function dealBelongsToSchool(
  deal: Pick<DemoSourceDeal, "schoolId" | "account">,
  school: SchoolRef,
  sourceLead?: Pick<DemoSourceLead, "schoolId"> | null,
) {
  if (deal.schoolId) return String(deal.schoolId) === String(school._id);
  if (sourceLead?.schoolId) return String(sourceLead.schoolId) === String(school._id);
  return sameName(deal.account, school.name);
}

/**
 * A lead/deal with no school link whose name matches no active school ("No school yet" in the
 * picker) may be booked at the school the user chooses or creates; booking then links it there.
 * Records already linked, or named after another existing school, must still belong to the school.
 */
export function canLinkUnmatchedRecord(
  record: { schoolId?: string; name: string; sourceLeadSchoolId?: string },
  schools: readonly Pick<SchoolRef, "name" | "archivedAt">[],
) {
  if (record.schoolId || record.sourceLeadSchoolId) return false;
  return !schools.some((school) => !school.archivedAt && sameName(school.name, record.name));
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
  schoolId: string | null;
  schoolName: string | null;
  /** The record's account/company name: suggested name when its school must be created. */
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
  schools: readonly SchoolRef[];
  search: string;
  schoolId?: string;
  limit?: number;
}): DemoOpportunityOption[] {
  const search = input.search.trim();
  const limit = input.limit ?? DEMO_OPPORTUNITY_LIMIT;
  const activeSchools = input.schools.filter((school) => !school.archivedAt);
  const schoolById = new Map(activeSchools.map((school) => [String(school._id), school]));
  const schoolByName = new Map(activeSchools.map((school) => [school.name.trim().toLocaleLowerCase(), school]));
  const scopedSchool = input.schoolId ? schoolById.get(String(input.schoolId)) : undefined;
  if (input.schoolId && !scopedSchool) return [];
  if (!scopedSchool && search.length < 2) return [];
  const leadById = new Map(input.leads.map((lead) => [String(lead._id), lead]));

  const schoolFor = (schoolId: string | undefined, name: string) =>
    (schoolId ? schoolById.get(String(schoolId)) : undefined) ??
    (schoolId ? undefined : schoolByName.get(name.trim().toLocaleLowerCase()));

  const records: SearchableRecord<DemoOpportunityOption>[] = [];
  for (const lead of input.leads) {
    if (!isBookableLead(lead)) continue;
    if (scopedSchool && !leadBelongsToSchool(lead, scopedSchool)) continue;
    // A record whose school isn't in Schools yet is still offered (school: null); the dialog then
    // asks for the school to be chosen or created, and booking checks it belongs to that school.
    const school = scopedSchool ?? schoolFor(lead.schoolId, lead.company);
    const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.name;
    records.push({
      value: {
        kind: "lead",
        id: String(lead._id),
        title: person,
        subtitle: `Lead · ${lead.status} · ${lead.ownerName}${school ? "" : " · No school yet"}`,
        schoolId: school ? String(school._id) : null,
        schoolName: school ? school.name : null,
        accountName: lead.company,
        contactName: lead.contactName || person,
        email: validEmail(lead.email),
      },
      primary: person,
      fields: [person, lead.name, lead.company, lead.contactName, lead.email, school?.name],
      updatedAt: lead.updatedAt,
    });
  }
  for (const deal of input.deals) {
    if (!isBookableDeal(deal)) continue;
    const sourceLead = deal.sourceLeadId ? leadById.get(String(deal.sourceLeadId)) : undefined;
    if (scopedSchool && !dealBelongsToSchool(deal, scopedSchool, sourceLead)) continue;
    const school =
      scopedSchool ?? schoolFor(deal.schoolId ?? sourceLead?.schoolId, deal.account);
    records.push({
      value: {
        kind: "deal",
        id: String(deal._id),
        title: deal.name,
        subtitle: `Deal · ${deal.stage} · ${deal.ownerName}${school ? "" : " · No school yet"}`,
        schoolId: school ? String(school._id) : null,
        schoolName: school ? school.name : null,
        accountName: deal.account,
        contactName: deal.contactName || sourceLead?.name || "",
        email: validEmail(deal.contactEmail) ?? validEmail(sourceLead?.email),
      },
      primary: deal.name,
      fields: [deal.name, deal.account, deal.contactName, sourceLead?.name, school?.name],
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
