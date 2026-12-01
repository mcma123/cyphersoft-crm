import { getAuthUserId } from "@convex-dev/auth/server";
import { isRecordArchived } from "./recordArchive.lib";
import { ConvexError, v } from "convex/values";

import { query } from "./_generated/server";
import { canViewAccounts } from "./accountAccess";
import { canViewDeals } from "./dealAccess.lib";
import { isDealPipelineVisible } from "./dealVisibility.lib";
import { rankSearchRecords } from "./globalSearch.lib";
import { canViewLeads } from "./leadAccess.lib";
import { canViewProductCatalog } from "./productAccess.lib";
import {
  canAccessQuote,
  canViewQuotes,
  isDeliveryNoteVisible,
  isInvoiceVisible,
} from "./quoteAccess.lib";
import { canAccessOrganizationManagementModule } from "./organizationManagementAccess";

// App-shell search across the CRM. Each group uses the same view permission (and, for quote
// documents, the same per-record visibility) as its module's own list, never shows archived or
// cancelled records (except leads: archived leads are found, labelled "Archived" and listed after
// active matches, because reps still have demos with them), and returns at most PER_GROUP results
// ranked by globalSearch.lib.ts.

const EMPTY_RESULTS = {
  accounts: [],
  contacts: [],
  leads: [],
  deals: [],
  organizations: [],
  quotes: [],
  invoices: [],
  deliveryNotes: [],
  tasks: [],
  demos: [],
  products: [],
} as const;
const MAX_QUERY_LENGTH = 100;
const PER_GROUP = 5;

const join = (parts: Array<string | number | null | undefined>) =>
  parts.filter((part) => part !== null && part !== undefined && part !== "").join(" · ");
const zar = (value: number | undefined) =>
  value === undefined ? "" : `R ${Math.round(value).toLocaleString("en-ZA")}`;

export const search = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("Not authenticated.");
    const viewer = await ctx.db.get(userId);
    if (!viewer) throw new ConvexError("Authenticated user not found.");
    if (viewer.status !== "active") throw new ConvexError("This account is not active.");

    const search = args.query.trim();
    if (search.length < 2) return EMPTY_RESULTS;
    if (search.length > MAX_QUERY_LENGTH) {
      throw new ConvexError(`Search must be ${MAX_QUERY_LENGTH} characters or fewer.`);
    }

    const profileKey = viewer.profileKey;
    const can = {
      accounts: canViewAccounts(profileKey),
      contacts: canAccessOrganizationManagementModule(profileKey, "contacts", "view"),
      leads: canViewLeads(profileKey),
      deals: canViewDeals(profileKey),
      organizations: canAccessOrganizationManagementModule(profileKey, "organizations", "view"),
      quotes: canViewQuotes(profileKey),
      tasks: canAccessOrganizationManagementModule(profileKey, "tasks", "view"),
      demos: canAccessOrganizationManagementModule(profileKey, "demos", "view"),
      products: canViewProductCatalog(profileKey),
    };
    const needOrganizations = can.organizations || can.contacts || can.demos;
    const [accounts, contacts, organizations, leads, deals, quotes, invoices, deliveryNotes, tasks, demos, products] =
      await Promise.all([
        can.accounts || can.contacts ? ctx.db.query("crm_accounts").collect() : [],
        can.contacts || can.demos ? ctx.db.query("crm_contacts").collect() : [],
        needOrganizations ? ctx.db.query("crm_organizations").collect() : [],
        can.leads ? ctx.db.query("crm_leads").collect() : [],
        can.deals ? ctx.db.query("crm_deals").collect() : [],
        can.quotes ? ctx.db.query("crm_quotes").collect() : [],
        can.quotes ? ctx.db.query("crm_invoices").collect() : [],
        can.quotes ? ctx.db.query("crm_delivery_notes").collect() : [],
        can.tasks ? ctx.db.query("crm_tasks").collect() : [],
        can.demos ? ctx.db.query("crm_demos").collect() : [],
        can.products ? ctx.db.query("crm_products").collect() : [],
      ]);

    const accountNames = new Map(accounts.map((account) => [String(account._id), account.name]));
    const organizationNames = new Map(organizations.map((organization) => [String(organization._id), organization.name]));
    const contactNames = new Map(contacts.map((contact) => [String(contact._id), contact.fullName]));

    // Quote documents: the same per-record visibility as the Quotes workspace.
    const visibleQuotes = quotes.filter((quote) => canAccessQuote(viewer, quote));
    const visibleQuoteIds = new Set(visibleQuotes.map((quote) => String(quote._id)));

    const contactResults = can.contacts
      ? rankSearchRecords(
          contacts.filter((contact) => !isRecordArchived(contact)).map((contact) => {
            const accountName = contact.accountId ? (accountNames.get(String(contact.accountId)) ?? "") : "";
            const organizationName = contact.organizationId ? (organizationNames.get(String(contact.organizationId)) ?? "") : "";
            return {
              value: {
                id: contact._id,
                type: "contact" as const,
                title: contact.fullName,
                subtitle: join([contact.email, contact.phone || contact.mobile, accountName || organizationName]),
              },
              primary: contact.fullName,
              fields: [
                contact.fullName,
                contact.email,
                contact.phone,
                contact.mobile,
                contact.whatsapp,
                contact.title,
                contact.position,
                accountName,
                organizationName,
                contact.ownerName,
              ],
              phones: [contact.phone, contact.mobile, contact.whatsapp],
              updatedAt: contact.updatedAt,
            };
          }),
          search,
          PER_GROUP,
        )
      : [];
    const leadResults = rankSearchRecords(
      leads.map((lead) => {
        const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.name;
        const archived = isRecordArchived(lead);
        return {
          value: {
            id: lead._id,
            type: "lead" as const,
            title: lead.company || person,
            subtitle: join([person, lead.email, archived ? "Archived" : "", lead.leadStatus ?? lead.status]),
          },
          archived,
          primary: lead.company || person,
          fields: [
            lead.company,
            lead.name,
            person,
            lead.contactName,
            lead.email,
            lead.phone,
            lead.mobile,
            lead.leadOwner,
            lead.ownerName,
            lead.tag,
          ],
          phones: [lead.phone, lead.mobile],
          updatedAt: lead.updatedAt,
        };
      }),
      search,
      PER_GROUP,
    );

    // Records linked to the leads and contacts found (by name, email or phone number): their
    // deals, demos, tasks, quotes and invoices are listed too, after the direct matches.
    const linkedTo = {
      leads: new Map(leadResults.map((lead) => [String(lead.id), lead.title])),
      contacts: new Map(contactResults.map((contact) => [String(contact.id), contact.title])),
      deals: new Map<string, string>(),
      demos: new Map<string, string>(),
      quotes: new Map<string, string>(),
    };
    for (const deal of deals) {
      const label =
        (deal.sourceLeadId && linkedTo.leads.get(String(deal.sourceLeadId))) ||
        (deal.sourceContactId && linkedTo.contacts.get(String(deal.sourceContactId)));
      if (label) linkedTo.deals.set(String(deal._id), label);
    }
    for (const demo of demos) {
      const label =
        (demo.sourceLeadId && linkedTo.leads.get(String(demo.sourceLeadId))) ||
        (demo.sourceDealId && linkedTo.deals.get(String(demo.sourceDealId))) ||
        (demo.contactId && linkedTo.contacts.get(String(demo.contactId)));
      if (label) linkedTo.demos.set(String(demo._id), label);
    }
    for (const quote of quotes) {
      const label = quote.sourceDealId && linkedTo.deals.get(String(quote.sourceDealId));
      if (label) linkedTo.quotes.set(String(quote._id), label);
    }
    const taskLink = (task: (typeof tasks)[number]) => {
      const id = task.linkedEntityId ?? "";
      if (!id) return undefined;
      if (task.linkedEntityType === "lead") return linkedTo.leads.get(id);
      if (task.linkedEntityType === "contact") return linkedTo.contacts.get(id);
      if (task.linkedEntityType === "deal") return linkedTo.deals.get(id);
      if (task.linkedEntityType === "demo") return linkedTo.demos.get(id);
      return undefined;
    };
    const linkedNote = (label: string | undefined) => (label ? `Linked to ${label}` : "");

    return {
      accounts: can.accounts
        ? rankSearchRecords(
            accounts.filter((account) => !isRecordArchived(account)).map((account) => ({
              value: {
                id: account._id,
                type: "account" as const,
                title: account.name,
                subtitle: join([account.contactName, account.city, account.ownerName]),
              },
              primary: account.name,
              fields: [account.name, account.contactName, account.city, account.website, account.ownerName, account.industry],
              updatedAt: account.updatedAt,
            })),
            search,
            PER_GROUP,
          )
        : [],
      contacts: contactResults,
      leads: leadResults,
      deals: rankSearchRecords(
        deals
          .filter((deal) => !isRecordArchived(deal) && isDealPipelineVisible(deal))
          .map((deal) => {
            const link = linkedTo.deals.get(String(deal._id));
            return {
              value: {
                id: deal._id,
                type: "deal" as const,
                title: deal.name,
                subtitle: join([deal.account, deal.contactName, deal.stage, linkedNote(link)]),
              },
              primary: deal.name,
              fields: [deal.name, deal.account, deal.contactName, deal.contactEmail, deal.ownerName, deal.stage, deal.status],
              related: Boolean(link),
              updatedAt: deal.updatedAt,
            };
          }),
        search,
        PER_GROUP,
      ),
      organizations: can.organizations
        ? rankSearchRecords(
            organizations.filter((organization) => !isRecordArchived(organization)).map((organization) => ({
              value: {
                id: organization._id,
                type: "organization" as const,
                title: organization.name,
                subtitle: join([organization.contactName, organization.region || organization.location, organization.status]),
              },
              primary: organization.name,
              fields: [
                organization.name,
                organization.contactName,
                organization.email,
                organization.phone,
                organization.region,
                organization.location,
                organization.city,
                organization.ownerName,
              ],
              phones: [organization.phone],
              updatedAt: organization.updatedAt,
            })),
            search,
            PER_GROUP,
          )
        : [],
      quotes: rankSearchRecords(
        visibleQuotes
          .filter((quote) => !isRecordArchived(quote))
          .map((quote) => {
            const number = quote.quoteNumber ?? String(quote._id).toUpperCase();
            const link = linkedTo.quotes.get(String(quote._id));
            return {
              value: {
                id: quote._id,
                type: "quote" as const,
                title: join([number, quote.organizationName]),
                subtitle: join([zar(quote.totalZar), quote.status, quote.ownerName, linkedNote(link)]),
              },
              primary: number,
              fields: [number, quote.legacyQuoteNumber, quote.organizationName, quote.ownerName],
              related: Boolean(link),
              updatedAt: quote.updatedAt,
            };
          }),
        search,
        PER_GROUP,
      ),
      invoices: rankSearchRecords(
        invoices
          .filter((invoice) => isInvoiceVisible(viewer, invoice, visibleQuoteIds))
          .map((invoice) => {
            const link = invoice.sourceQuoteId ? linkedTo.quotes.get(String(invoice.sourceQuoteId)) : undefined;
            return {
              value: {
                id: invoice._id,
                type: "invoice" as const,
                title: join([invoice.invoiceNumber, invoice.organizationName]),
                // Unpaid invoices are proforma invoices.
                subtitle: join([
                  zar(invoice.totalZar),
                  invoice.status === "Paid" || invoice.status === "Cancelled"
                    ? invoice.status
                    : invoice.status === "Partially Paid"
                      ? "Partially paid proforma invoice"
                      : "Proforma invoice",
                  invoice.ownerName,
                  linkedNote(link),
                ]),
              },
              primary: invoice.invoiceNumber,
              fields: [invoice.invoiceNumber, invoice.organizationName, invoice.ownerName],
              related: Boolean(link),
              updatedAt: invoice.updatedAt,
            };
          }),
        search,
        PER_GROUP,
      ),
      deliveryNotes: rankSearchRecords(
        deliveryNotes
          .filter((note) => isDeliveryNoteVisible(viewer, note, visibleQuoteIds))
          .map((note) => ({
            value: {
              id: note._id,
              type: "deliveryNote" as const,
              title: join([note.deliveryNoteNumber, note.organizationName]),
              subtitle: join([note.invoiceNumber, note.deliveryDate, note.ownerName]),
            },
            primary: note.deliveryNoteNumber,
            fields: [note.deliveryNoteNumber, note.invoiceNumber, note.organizationName, note.ownerName],
            updatedAt: note.updatedAt,
          })),
        search,
        PER_GROUP,
      ),
      tasks: rankSearchRecords(
        tasks
          .filter((task) => !isRecordArchived(task))
          .map((task) => {
            const link = taskLink(task);
            return {
              value: {
                id: task._id,
                type: "task" as const,
                title: task.title,
                subtitle: join([
                  task.dueDate ? `Due ${task.dueDate}` : "",
                  task.linkedEntityLabel,
                  task.status,
                  task.tag,
                ]),
              },
              primary: task.title,
              fields: [task.title, task.contactName, task.linkedEntityLabel, task.ownerName, task.tag],
              related: Boolean(link),
              updatedAt: task.updatedAt,
            };
          }),
        search,
        PER_GROUP,
      ),
      demos: rankSearchRecords(
        demos
          .filter((demo) => demo.status !== "Cancelled")
          .map((demo) => {
            const organizationName = organizationNames.get(String(demo.organizationId)) ?? "";
            const contactName = demo.contactId ? (contactNames.get(String(demo.contactId)) ?? "") : "";
            const link = linkedTo.demos.get(String(demo._id));
            return {
              value: {
                id: demo._id,
                type: "demo" as const,
                title: join([organizationName || "Demo", demo.productLabel]),
                subtitle: join([
                  `${demo.scheduledDate} ${demo.scheduledTime}`.trim(),
                  demo.status,
                  demo.salespersonName,
                  linkedNote(link),
                ]),
              },
              primary: organizationName,
              fields: [organizationName, contactName, demo.productLabel, demo.salespersonName, ...demo.attendees],
              related: Boolean(link),
              updatedAt: demo.updatedAt,
            };
          }),
        search,
        PER_GROUP,
      ),
      products: rankSearchRecords(
        products
          .filter((product) => product.status !== "Archived")
          .map((product) => ({
            value: {
              id: product._id,
              type: "product" as const,
              title: product.name,
              subtitle: join([product.sku, product.category, zar(product.priceZar)]),
            },
            primary: product.name,
            fields: [product.name, product.sku, product.category],
            updatedAt: product.updatedAt,
          })),
        search,
        PER_GROUP,
      ),
    };
  },
});
