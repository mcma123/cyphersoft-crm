import { ConvexError, v } from "convex/values";
import { query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { recordDealActivity, recordLeadActivity } from "./crmActivity.lib";
import { isDealPipelineVisible } from "./dealVisibility.lib";
import { canViewDeals } from "./dealAccess.lib";
import { rankSearchRecords } from "./globalSearch.lib";
import { canViewLeads } from "./leadAccess.lib";
import { isRecordArchived } from "./recordArchive.lib";
import {
  canAccessOrganizationManagementModule,
  requireOrganizationManagementAccess,
} from "./organizationManagementAccess";

// Record past meeting (calendar.recordPastMeeting): the lead, deal or contact the meeting was with.
// The meeting is logged on that record's activity history.

export const meetingRecordKindValidator = v.union(
  v.literal("lead"),
  v.literal("deal"),
  v.literal("contact"),
);
export type MeetingRecordKind = "lead" | "deal" | "contact";

const PER_GROUP = 8;
const MAX_QUERY_LENGTH = 100;
const MAX_NOTE_LENGTH = 10_000;

const join = (parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" · ");

function leadPerson(lead: Doc<"crm_leads">) {
  return [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name;
}

/** "Who was it with" search: leads, deals and contacts the user can see, archived ones left out. */
export const searchMeetingRecords = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationManagementAccess(ctx, "calendar", "edit");
    const search = args.query.trim();
    if (search.length < 2) return [];
    if (search.length > MAX_QUERY_LENGTH) {
      throw new ConvexError(`Search must be ${MAX_QUERY_LENGTH} characters or fewer.`);
    }
    const can = {
      leads: canViewLeads(actor.profileKey),
      deals: canViewDeals(actor.profileKey),
      contacts: canAccessOrganizationManagementModule(actor.profileKey, "contacts", "view"),
    };
    const [leads, deals, contacts, organizations] = await Promise.all([
      can.leads ? ctx.db.query("crm_leads").collect() : [],
      can.deals ? ctx.db.query("crm_deals").collect() : [],
      can.contacts ? ctx.db.query("crm_contacts").collect() : [],
      can.contacts ? ctx.db.query("crm_organizations").collect() : [],
    ]);
    const organizationNames = new Map(organizations.map((organization) => [String(organization._id), organization.name]));

    const leadResults = rankSearchRecords(
      leads
        .filter((lead) => !isRecordArchived(lead))
        .map((lead) => {
          const person = leadPerson(lead);
          return {
            value: {
              kind: "lead" as const,
              id: String(lead._id),
              title: lead.company || person,
              subtitle: join([person !== (lead.company || person) ? person : "", lead.email]),
            },
            primary: lead.company || person,
            fields: [lead.company, lead.name, person, lead.contactName, lead.email, lead.phone, lead.mobile],
            phones: [lead.phone, lead.mobile],
            updatedAt: lead.updatedAt,
          };
        }),
      search,
      PER_GROUP,
    );
    const dealResults = rankSearchRecords(
      deals
        .filter((deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal))
        .map((deal) => ({
          value: {
            kind: "deal" as const,
            id: String(deal._id),
            title: deal.name,
            subtitle: join([deal.account, deal.contactName, deal.stage]),
          },
          primary: deal.name,
          fields: [deal.name, deal.account, deal.contactName, deal.contactEmail],
          updatedAt: deal.updatedAt,
        })),
      search,
      PER_GROUP,
    );
    const contactResults = rankSearchRecords(
      contacts
        .filter((contact) => !isRecordArchived(contact))
        .map((contact) => {
          const organizationName = contact.organizationId ? (organizationNames.get(String(contact.organizationId)) ?? "") : "";
          return {
            value: {
              kind: "contact" as const,
              id: String(contact._id),
              title: contact.fullName,
              subtitle: join([organizationName, contact.email]),
            },
            primary: contact.fullName,
            fields: [contact.fullName, contact.email, contact.phone, contact.mobile, organizationName],
            phones: [contact.phone, contact.mobile],
            updatedAt: contact.updatedAt,
          };
        }),
      search,
      PER_GROUP,
    );
    return [...leadResults, ...dealResults, ...contactResults];
  },
});

export type ResolvedMeetingRecord =
  | { kind: "lead"; id: Id<"crm_leads">; label: string; leadId: Id<"crm_leads"> }
  | { kind: "deal"; id: Id<"crm_deals">; label: string; leadId: Id<"crm_leads"> | null }
  | { kind: "contact"; id: Id<"crm_contacts">; label: string; leadId: null };

/** Loads the chosen record; it must exist, be visible to the actor and not be archived. */
export async function resolveMeetingRecord(
  ctx: MutationCtx,
  actor: Doc<"users">,
  related: { kind: MeetingRecordKind; id: string },
): Promise<ResolvedMeetingRecord> {
  const missing = "Choose the lead, deal or contact the meeting was with.";
  if (related.kind === "lead") {
    const id = ctx.db.normalizeId("crm_leads", related.id);
    const lead = id && canViewLeads(actor.profileKey) ? await ctx.db.get(id) : null;
    if (!lead) throw new ConvexError(missing);
    if (isRecordArchived(lead)) throw new ConvexError("That lead is archived.");
    const person = leadPerson(lead);
    const label = lead.company && person !== lead.company ? `${person} · ${lead.company}` : lead.company || person;
    return { kind: "lead", id: lead._id, label, leadId: lead._id };
  }
  if (related.kind === "deal") {
    const id = ctx.db.normalizeId("crm_deals", related.id);
    const deal = id && canViewDeals(actor.profileKey) ? await ctx.db.get(id) : null;
    if (!deal) throw new ConvexError(missing);
    if (isRecordArchived(deal)) throw new ConvexError("That deal is archived.");
    return { kind: "deal", id: deal._id, label: deal.name, leadId: deal.sourceLeadId ?? null };
  }
  const id = ctx.db.normalizeId("crm_contacts", related.id);
  const contact =
    id && canAccessOrganizationManagementModule(actor.profileKey, "contacts", "view") ? await ctx.db.get(id) : null;
  if (!contact) throw new ConvexError(missing);
  if (isRecordArchived(contact)) throw new ConvexError("That contact is archived.");
  const organization = contact.organizationId ? await ctx.db.get(contact.organizationId) : null;
  return {
    kind: "contact",
    id: contact._id,
    label: organization ? `${contact.fullName} · ${organization.name}` : contact.fullName,
    leadId: null,
  };
}

// Same format as leads.formatLeadNoteDate (e.g. "23 Nov, 10:00").
function leadNoteDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Leaves the meeting on the record's activity history (a note entry with no calls or demos, under
 * the salesperson, on the day it was held) and moves the record's last activity.
 */
export async function logMeetingOnRecord(
  ctx: MutationCtx,
  record: ResolvedMeetingRecord,
  input: {
    salesperson: { userId: Id<"users">; name: string };
    activityDate: string;
    note: string;
    occurredAt: string;
    timeZone: string;
    auditEventId?: Id<"audit_events">;
  },
) {
  const note = input.note.slice(0, MAX_NOTE_LENGTH);
  const now = new Date().toISOString();
  const entry = {
    userId: input.salesperson.userId,
    userName: input.salesperson.name,
    activityDate: input.activityDate,
    callsMade: 0,
    demosBooked: 0,
    demosGiven: 0,
    note,
    createdAt: now,
  };
  if (record.kind === "lead") {
    await ctx.db.insert("crm_lead_activity_entries", {
      ...entry,
      leadId: record.id,
      sourceAuditEventId: input.auditEventId,
    });
    // Also a lead note (as a logged lead activity with a note is), so it shows in the lead's notes.
    const lead = await ctx.db.get(record.id);
    if (lead) {
      await ctx.db.patch(record.id, {
        notes: [
          ...lead.notes,
          {
            date: leadNoteDate(new Date(input.occurredAt), input.timeZone),
            text: note,
            authorUserId: input.salesperson.userId,
            authorName: input.salesperson.name,
            createdAt: now,
          },
        ],
      });
    }
    await recordLeadActivity(ctx, record.id, input.occurredAt);
    return;
  }
  if (record.kind === "deal") {
    await ctx.db.insert("crm_deal_activity_entries", {
      ...entry,
      dealId: record.id,
      sourceAuditEventId: input.auditEventId,
    });
    await recordDealActivity(ctx, record.id, input.occurredAt);
    return;
  }
  await ctx.db.insert("crm_contact_activity_entries", { ...entry, contactId: record.id });
  const contact = await ctx.db.get(record.id);
  if (contact && (!contact.lastActivityAt || contact.lastActivityAt < input.occurredAt)) {
    await ctx.db.patch(record.id, { lastActivityAt: input.occurredAt });
  }
}
