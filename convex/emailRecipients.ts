import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { MAX_LARGE_BULK_EMAIL_RECIPIENTS } from "./bulkEmail.lib";
import { canEmailFromModule, resolveLinkedRecipient } from "./bulkEmails";
import { matchesDealFilters, type DealFilter } from "./dealFilters.lib";
import { mapDeal } from "./deals";
import { canViewDeals, isDealOwnedByActor } from "./dealAccess.lib";
import { isDealPipelineVisible } from "./dealVisibility.lib";
import { dateKeyInTimeZone } from "./activityCounters";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { zonedTimeToUtc } from "./bookingSlots.lib";
import { canAccessQuote, canViewQuotes } from "./quoteAccess.lib";
import {
  clampRecipientSearchLimit,
  markUploadedBatches,
  matchesQuoteFilters,
  matchRecipientCandidates,
  normalizeRecipientFilters,
  periodStart,
  QUOTE_EMAIL_STATUSES,
  quoteEmailStatus,
  recipientSortDate,
  recipientSortsFor,
  type EmailRecipientCandidate,
  type EmailRecipientFilter,
  type EmailRecipientModule,
  type EmailRecipientRecord,
  type EmailRecipientSort,
} from "./emailRecipients.lib";
import { canViewLeads, isLeadOwnedByActor } from "./leadAccess.lib";
import { hasProbabilityFilter, leadProbabilityMap } from "./leadProbability.lib";
import { hasRegionFilter, matchesFilterGroups } from "./region.lib";
import { hasEmailFollowUpFilter } from "./leadEmailFollowUp.lib";
import { hasWhatsAppFollowUpFilter } from "./leadWhatsAppFollowUp.lib";
import { loadLeadEmailFollowUps, loadLeadWhatsAppFollowUps } from "./leads";
import { allOrganizationRegions, loadOrganizationRegions } from "./organizationRegions";
import { hasNextFollowUpFilter, hasTagFilter, leadNextFollowUpMap, leadTaskTagsMap } from "./leadFollowUp.lib";
import { matchesLeadExactFilter } from "./leadViewCounts.lib";
import { normalizeOwnerName } from "./ownerMatching.lib";
import { isRecordArchived } from "./recordArchive.lib";
import { canAccessOrganizationManagementModule } from "./organizationManagementAccess";

// Emails > Send recipient picker. Returns only records the caller can see in that module's own list
// (and may bulk email from), never archived ones, with the address the bulk send would use.

const recipientModuleValidator = v.union(
  v.literal("leads"),
  v.literal("deals"),
  v.literal("contacts"),
  v.literal("organizations"),
  v.literal("demos"),
  v.literal("quotes"),
);

const LINKED_TYPE: Record<EmailRecipientModule, string> = {
  leads: "lead",
  deals: "deal",
  contacts: "contact",
  organizations: "organization",
  demos: "demo",
  quotes: "quote",
};

function canViewModule(profileKey: string, module: EmailRecipientModule) {
  if (module === "leads") return canViewLeads(profileKey);
  if (module === "deals") return canViewDeals(profileKey);
  if (module === "quotes") return canViewQuotes(profileKey);
  return canAccessOrganizationManagementModule(profileKey, module, "view");
}

function ownsByIdOrName(
  actor: Doc<"users">,
  ownerUserId: string | null | undefined,
  ...ownerNames: Array<string | null | undefined>
) {
  if (ownerUserId) return ownerUserId === actor._id;
  const identities = new Set(
    [actor.fullName, actor.username].map(normalizeOwnerName).filter((identity) => identity.length > 0),
  );
  return ownerNames.some((name) => identities.has(normalizeOwnerName(name)));
}

type Candidate = EmailRecipientCandidate & { mine: boolean; notUpload?: boolean; reassignKey?: string };

// Reassignment audits per module; only the most recent ones matter for "Recently reassigned".
const REASSIGN_EVENT: Partial<Record<EmailRecipientModule, "lead.reassigned" | "organization.reassigned">> = {
  leads: "lead.reassigned",
  deals: "lead.reassigned",
  organizations: "organization.reassigned",
};
const MAX_REASSIGN_EVENTS = 5000;

async function latestReassignments(ctx: QueryCtx, eventType: "lead.reassigned" | "organization.reassigned") {
  const latest = new Map<string, string>();
  const events = await ctx.db
    .query("audit_events")
    .withIndex("by_eventType", (index) => index.eq("eventType", eventType))
    .order("desc")
    .take(MAX_REASSIGN_EVENTS);
  for (const event of events) {
    if (!latest.has(event.aggregateId)) latest.set(event.aggregateId, event.occurredAt);
  }
  return latest;
}

const sortValidator = v.union(
  v.literal("name"),
  v.literal("added"),
  v.literal("uploaded"),
  v.literal("reassigned"),
  v.literal("updated"),
);
const periodValidator = v.union(v.literal("any"), v.literal("today"), v.literal("7d"), v.literal("30d"));

function personName(lead: Doc<"crm_leads">) {
  const fromParts = [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim();
  return lead.contactName?.trim() || fromParts || lead.name.trim();
}

type Loader = (ctx: QueryCtx, actor: Doc<"users">, filters: EmailRecipientFilter[]) => Promise<Candidate[]>;

async function leadCandidates(
  ctx: QueryCtx,
  actor: Doc<"users">,
  filters: EmailRecipientFilter[],
): Promise<Candidate[]> {
  const access = { id: actor._id, fullName: actor.fullName, username: actor.username, profileKey: actor.profileKey };
  const leads = (await ctx.db.query("crm_leads").collect()).filter((lead) => !isRecordArchived(lead));
  // Probability and next follow-up live on other records; load them only when filtering by them.
  const probabilities = hasProbabilityFilter(filters)
    ? leadProbabilityMap(leads, await ctx.db.query("crm_deals").collect())
    : null;
  // Next follow-up and task tags (Tag also matches follow-up batch tags) both come from lead tasks.
  const leadTasks =
    hasNextFollowUpFilter(filters) || hasTagFilter(filters)
      ? await ctx.db
          .query("crm_tasks")
          .withIndex("by_linkedEntity", (index) => index.eq("linkedEntityType", "lead"))
          .collect()
      : [];
  const followUps = hasNextFollowUpFilter(filters) ? leadNextFollowUpMap(leadTasks) : null;
  const taskTags = hasTagFilter(filters) ? leadTaskTagsMap(leadTasks) : null;
  const organizationRegions = hasRegionFilter(filters)
    ? await loadOrganizationRegions(ctx, leads.map((lead) => lead.organizationId))
    : null;
  // Bulk-emailed 10% leads that have not booked (leadEmailFollowUp.lib.ts).
  const emailFollowUps = hasEmailFollowUpFilter(filters)
    ? await loadLeadEmailFollowUps(ctx, leads, probabilities ?? undefined)
    : null;
  // Bulk-emailed 10% leads with no demo, booking, WhatsApp reply or recent WhatsApp (leadWhatsAppFollowUp.lib.ts).
  const whatsAppFollowUps = hasWhatsAppFollowUpFilter(filters)
    ? await loadLeadWhatsAppFollowUps(ctx, leads, probabilities ?? undefined)
    : null;
  return leads
    // Same exact-value rules as the Leads page filters.
    .filter((lead) => {
      const record = {
        ...lead,
        probability: probabilities?.get(String(lead._id)),
        nextFollowUp: followUps?.get(String(lead._id)),
        followUpTags: taskTags?.get(String(lead._id)),
        organizationRegion: lead.organizationId ? organizationRegions?.get(String(lead.organizationId)) : undefined,
        emailFollowUp: emailFollowUps?.get(String(lead._id)),
        whatsAppFollowUp: whatsAppFollowUps?.get(String(lead._id)),
      };
      // A repeated Region matches any of its values; every other column must match.
      return matchesFilterGroups(filters, (filter) => matchesLeadExactFilter(record, filter));
    })
    .map((lead) => ({
      id: lead._id,
      name: personName(lead) || lead.company,
      company: lead.company,
      searchText: `${lead.email} ${lead.name}`,
      ownerName: lead.ownerName || lead.leadOwner || null,
      mine: isLeadOwnedByActor(access, lead),
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
      // Google Ads form leads arrive in batches too, but they are not spreadsheet uploads.
      notUpload: lead.dataSource === "Google Ads lead form" || lead.dataSource === "Meta lead form",
    }));
}

async function dealCandidates(
  ctx: QueryCtx,
  actor: Doc<"users">,
  filters: EmailRecipientFilter[],
): Promise<Candidate[]> {
  const leads = new Map((await ctx.db.query("crm_leads").collect()).map((lead) => [String(lead._id), lead]));
  const organizationRegions = hasRegionFilter(filters) ? await allOrganizationRegions(ctx) : undefined;
  const access = { id: actor._id, fullName: actor.fullName, username: actor.username };
  return (await ctx.db.query("crm_deals").collect())
    .filter((deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal))
    // Deals page filters match the mapped deal (owner, account, and source come from its Lead).
    .filter(
      (deal) =>
        !filters.length ||
        matchesDealFilters(
          mapDeal(deal, deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined, organizationRegions),
          filters as DealFilter[],
        ),
    )
    .map((deal) => {
      const lead = deal.sourceLeadId ? leads.get(String(deal.sourceLeadId)) : undefined;
      return {
        id: deal._id,
        name: deal.contactName?.trim() || deal.name,
        company: deal.account || deal.name,
        searchText: `${deal.contactEmail} ${deal.name} ${lead?.email ?? ""}`,
        ownerName: lead?.ownerName || deal.ownerName || null,
        mine: isDealOwnedByActor(access, deal, lead),
        createdAt: deal.createdAt,
        updatedAt: deal.updatedAt,
        // A Deal's owner is its Lead's, so reassignment history is read from the Lead.
        reassignKey: deal.sourceLeadId ? String(deal.sourceLeadId) : undefined,
      };
    });
}

async function contactCandidates(ctx: QueryCtx, actor: Doc<"users">): Promise<Candidate[]> {
  const [contacts, organizations, accounts] = await Promise.all([
    ctx.db.query("crm_contacts").collect(),
    ctx.db.query("crm_organizations").collect(),
    ctx.db.query("crm_accounts").collect(),
  ]);
  const organizationNames = new Map(organizations.map((organization) => [String(organization._id), organization.name]));
  const accountNames = new Map(accounts.map((account) => [String(account._id), account.name]));
  return contacts
    .filter((contact) => !isRecordArchived(contact))
    .map((contact) => ({
      id: contact._id,
      name: contact.fullName,
      company:
        (contact.organizationId ? organizationNames.get(String(contact.organizationId)) : undefined) ??
        (contact.accountId ? accountNames.get(String(contact.accountId)) : undefined) ??
        "",
      searchText: contact.email,
      ownerName: contact.ownerName || null,
      mine: ownsByIdOrName(actor, contact.ownerUserId, contact.ownerName),
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    }));
}

async function organizationCandidates(ctx: QueryCtx, actor: Doc<"users">): Promise<Candidate[]> {
  return (await ctx.db.query("crm_organizations").collect())
    .filter((organization) => !isRecordArchived(organization))
    .map((organization) => ({
      id: organization._id,
      name: organization.name,
      company: organization.contactName?.trim() ?? "",
      searchText: organization.email,
      ownerName: organization.ownerName || null,
      mine: ownsByIdOrName(actor, organization.ownerUserId, organization.ownerName),
      createdAt: organization.createdAt,
      updatedAt: organization.updatedAt,
    }));
}

async function demoCandidates(ctx: QueryCtx, actor: Doc<"users">): Promise<Candidate[]> {
  const [demos, organizations, contacts] = await Promise.all([
    ctx.db.query("crm_demos").collect(),
    ctx.db.query("crm_organizations").collect(),
    ctx.db.query("crm_contacts").collect(),
  ]);
  const organizationMap = new Map(organizations.map((organization) => [String(organization._id), organization]));
  const contactMap = new Map(contacts.map((contact) => [String(contact._id), contact]));
  return demos
    .filter((demo) => !isRecordArchived(demo as { archivedAt?: string }))
    .map((demo) => {
      const organization = organizationMap.get(String(demo.organizationId));
      const contact = demo.contactId ? contactMap.get(String(demo.contactId)) : undefined;
      const organizationName = organization?.name ?? "Demo";
      return {
        id: demo._id,
        name: contact?.fullName?.trim() || organizationName,
        company: `${organizationName} · ${demo.scheduledDate}`,
        searchText: `${contact?.email ?? ""} ${organization?.email ?? ""} ${organizationName}`,
        ownerName: demo.salespersonName || null,
        mine: ownsByIdOrName(actor, demo.salespersonUserId, demo.salespersonName),
        createdAt: demo.createdAt,
        updatedAt: demo.updatedAt,
      };
    });
}

/** Quotes the actor can see (own quotes for salespeople, all for managers/admins), not archived. */
async function visibleQuotes(ctx: QueryCtx, actor: Doc<"users">) {
  const [quotes, items] = await Promise.all([
    ctx.db.query("crm_quotes").collect(),
    ctx.db.query("crm_quote_items").collect(),
  ]);
  const itemsByQuote = new Map<string, Doc<"crm_quote_items">[]>();
  for (const item of items) {
    const list = itemsByQuote.get(String(item.quoteId));
    if (list) list.push(item);
    else itemsByQuote.set(String(item.quoteId), [item]);
  }
  return quotes
    .filter((quote) => !isRecordArchived(quote) && canAccessQuote(actor, quote))
    .map((quote) => ({ quote, items: itemsByQuote.get(String(quote._id)) ?? [] }));
}

async function quoteCandidates(
  ctx: QueryCtx,
  actor: Doc<"users">,
  filters: EmailRecipientFilter[],
): Promise<Candidate[]> {
  const deals = new Map((await ctx.db.query("crm_deals").collect()).map((deal) => [String(deal._id), deal]));
  return (await visibleQuotes(ctx, actor))
    .filter(({ quote, items }) =>
      matchesQuoteFilters(quote, new Set(items.map((item) => String(item.productId))), filters),
    )
    .map(({ quote, items }) => {
      const deal = quote.sourceDealId ? deals.get(String(quote.sourceDealId)) : undefined;
      const number = quote.quoteNumber || quote.legacyQuoteNumber || "Quote";
      const products = Array.from(new Set(items.map((item) => item.productName))).join(", ");
      return {
        id: quote._id,
        name: deal?.contactName?.trim() || quote.organizationName,
        company: [number, quote.organizationName, products].filter(Boolean).join(" · "),
        searchText: `${number} ${deal?.contactEmail ?? ""} ${quoteEmailStatus(quote)}`,
        ownerName: quote.ownerName || null,
        mine: quote.createdByUserId === actor._id,
        createdAt: quote.createdAt,
        updatedAt: quote.updatedAt,
      };
    });
}

const LOADERS: Record<EmailRecipientModule, Loader> = {
  leads: leadCandidates,
  deals: dealCandidates,
  contacts: contactCandidates,
  organizations: organizationCandidates,
  demos: demoCandidates,
  quotes: quoteCandidates,
};

const filterValidator = v.array(v.object({ column: v.string(), value: v.string() }));

export const matchArgs = {
  module: recipientModuleValidator,
  search: v.optional(v.string()),
  onlyMine: v.optional(v.boolean()),
  sort: v.optional(sortValidator),
  period: v.optional(periodValidator),
  filters: v.optional(filterValidator),
};

export type MatchArgs = {
  module: EmailRecipientModule;
  search?: string;
  onlyMine?: boolean;
  sort?: EmailRecipientSort;
  period?: "any" | "today" | "7d" | "30d";
  filters?: EmailRecipientFilter[];
};

/** Every record matching the picker's module, filters, Only mine, period, and search, in display order. */
export async function loadMatches(ctx: QueryCtx, args: MatchArgs) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const actor = await ctx.db.get(userId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  if (!canViewModule(actor.profileKey, args.module) || !canEmailFromModule(actor.profileKey, args.module)) {
    throw new ConvexError(`You do not have permission to email from ${args.module}.`);
  }
  const filters = normalizeRecipientFilters(args.module, args.filters);
  if (!filters.ok) throw new ConvexError(filters.error);

  const sort: EmailRecipientSort = recipientSortsFor(args.module).some((option) => option.value === args.sort)
    ? (args.sort as EmailRecipientSort)
    : "name";
  const all = await LOADERS[args.module](ctx, actor, filters.filters);
  if (sort === "uploaded") {
    // Batches are detected across the module, before "Only mine" narrows the list.
    markUploadedBatches(all.filter((candidate) => !candidate.notUpload));
  }
  const reassignEvent = REASSIGN_EVENT[args.module];
  if (sort === "reassigned" && reassignEvent) {
    const latest = await latestReassignments(ctx, reassignEvent);
    for (const candidate of all) candidate.reassignedAt = latest.get(candidate.reassignKey ?? candidate.id);
  }
  const candidates = all.filter((candidate) => (args.onlyMine ? candidate.mine : true));
  const now = Date.now();
  const timeZone = await getWorkspaceTimeZone(ctx);
  const [year, month, day] = dateKeyInTimeZone(new Date(now), timeZone).split("-").map(Number);
  const since = sort === "name" ? null : periodStart(args.period, now, zonedTimeToUtc(year, month, day, 0, timeZone));
  return { sort, matches: matchRecipientCandidates(candidates, args.search, { sort, since }) };
}

export const searchRecipients = query({
  args: { ...matchArgs, limit: v.optional(v.number()) },
  handler: async (
    ctx,
    args,
  ): Promise<{ records: EmailRecipientRecord[]; truncated: boolean; total: number }> => {
    const { sort, matches } = await loadMatches(ctx, args);
    const shown = matches.slice(0, clampRecipientSearchLimit(args.limit));

    // Resolve the address exactly as the bulk send would (suppressed or missing -> null).
    const resolved = await Promise.all(
      shown.map(async (record) => {
        const outcome = await resolveLinkedRecipient(ctx, LINKED_TYPE[args.module], record.id);
        return {
          id: record.id,
          name: record.name,
          company: record.company,
          email: outcome.kind === "resolved" ? outcome.email : null,
          ownerName: record.ownerName,
          sortedAt: sort === "name" ? null : recipientSortDate(record, sort),
        };
      }),
    );
    return { records: resolved, truncated: matches.length > shown.length, total: matches.length };
  },
});

/**
 * Ids of every matching record that has a sendable address, for "Select all matching".
 * Above MAX_LARGE_BULK_EMAIL_RECIPIENTS matches nothing is resolved and `tooMany` is set.
 */
export const listRecipientIds = query({
  args: matchArgs,
  handler: async (ctx, args): Promise<{ total: number; ids: string[]; skipped: number; tooMany: boolean }> => {
    const { matches } = await loadMatches(ctx, args);
    if (matches.length > MAX_LARGE_BULK_EMAIL_RECIPIENTS) {
      return { total: matches.length, ids: [], skipped: 0, tooMany: true };
    }
    const outcomes = await Promise.all(
      matches.map((record) => resolveLinkedRecipient(ctx, LINKED_TYPE[args.module], record.id)),
    );
    const ids = matches.filter((_, index) => outcomes[index].kind === "resolved").map((record) => record.id);
    return { total: matches.length, ids, skipped: matches.length - ids.length, tooMany: false };
  },
});

/** Emails > Send Quotes filters: products found on the quotes the user can see, and the statuses. */
export const listQuoteFilterOptions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const actor = await ctx.db.get(userId);
    if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
    if (!canViewModule(actor.profileKey, "quotes") || !canEmailFromModule(actor.profileKey, "quotes")) {
      throw new ConvexError("You do not have permission to email from quotes.");
    }
    const products = new Map<string, { id: string; name: string; count: number }>();
    for (const { items } of await visibleQuotes(ctx, actor)) {
      // Count each quote once per product, even when the product is on several lines.
      for (const item of new Map(items.map((line) => [String(line.productId), line])).values()) {
        const id = String(item.productId);
        const current = products.get(id) ?? { id, name: item.productName, count: 0 };
        current.count += 1;
        products.set(id, current);
      }
    }
    return {
      products: Array.from(products.values()).sort((left, right) =>
        left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
      ),
      statuses: [...QUOTE_EMAIL_STATUSES],
    };
  },
});
