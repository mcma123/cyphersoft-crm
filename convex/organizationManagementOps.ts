import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";

async function requireAdminViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.profileKey !== "admin" || user.status !== "active") {
    throw new ConvexError("Administrator access is required.");
  }

  return user;
}

export const exportOrganizationManagementSnapshot = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireAdminViewer(ctx);
    const [
      organizations,
      contacts,
      decisionProcesses,
      organizationActivityEntries,
      tasks,
      taskNotes,
      demos,
      calendarEvents,
      leads,
      deals,
      quotes,
      invoices,
    ] = await Promise.all([
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_organization_decision_processes").collect(),
      ctx.db.query("crm_organization_activity_entries").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_task_notes").collect(),
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_calendar_events").collect(),
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_quotes").collect(),
      ctx.db.query("crm_invoices").collect(),
    ]);

    const organizationLinkedLeads = leads.filter((lead) => Boolean(lead.organizationId));
    const organizationLinkedDeals = deals.filter((deal) => Boolean(deal.organizationId));
    const organizationLinkedQuotes = quotes.filter((quote) => Boolean(quote.organizationId));
    const organizationLinkedInvoices = invoices.filter((invoice) => Boolean(invoice.organizationId));

    return {
      generatedAt: new Date().toISOString(),
      generatedBy: {
        userId: actor._id,
        username: actor.username,
        fullName: actor.fullName,
      },
      counts: {
        organizations: organizations.length,
        contacts: contacts.length,
        decisionProcesses: decisionProcesses.length,
        organizationActivityEntries: organizationActivityEntries.length,
        tasks: tasks.length,
        taskNotes: taskNotes.length,
        demos: demos.length,
        calendarEvents: calendarEvents.length,
        organizationLinkedLeads: organizationLinkedLeads.length,
        organizationLinkedDeals: organizationLinkedDeals.length,
        organizationLinkedQuotes: organizationLinkedQuotes.length,
        organizationLinkedInvoices: organizationLinkedInvoices.length,
      },
      organizations,
      contacts,
      decisionProcesses,
      organizationActivityEntries,
      tasks,
      taskNotes,
      demos,
      calendarEvents,
      organizationLinkedLeads,
      organizationLinkedDeals,
      organizationLinkedQuotes,
      organizationLinkedInvoices,
    };
  },
});

export const purgeOrganizationManagementSmokeArtifacts = mutation({
  args: {
    organizationIds: v.optional(v.array(v.id("crm_organizations"))),
    contactIds: v.optional(v.array(v.id("crm_contacts"))),
    decisionProcessIds: v.optional(v.array(v.id("crm_organization_decision_processes"))),
    taskIds: v.optional(v.array(v.id("crm_tasks"))),
    demoIds: v.optional(v.array(v.id("crm_demos"))),
    calendarEventIds: v.optional(v.array(v.id("crm_calendar_events"))),
    leadIds: v.optional(v.array(v.id("crm_leads"))),
    dealIds: v.optional(v.array(v.id("crm_deals"))),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);

    let deletedOrganizations = 0;
    let deletedContacts = 0;
    let deletedDecisionProcesses = 0;
    let deletedTasks = 0;
    let deletedDemos = 0;
    let deletedCalendarEvents = 0;
    let deletedLeads = 0;
    let deletedDeals = 0;

    for (const dealId of args.dealIds ?? []) {
      const existing = await ctx.db.get(dealId);
      if (!existing) {
        continue;
      }

      if (existing.sourceLeadId) {
        const lead = await ctx.db.get(existing.sourceLeadId);
        if (lead) {
          await ctx.db.patch(existing.sourceLeadId, {
            status: "Qualified",
            convertedDealId: undefined,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const linkedQuotes = await ctx.db
        .query("crm_quotes")
        .withIndex("by_sourceDealId", (index) => index.eq("sourceDealId", dealId))
        .collect();
      for (const quote of linkedQuotes) await ctx.db.patch(quote._id, { sourceDealId: undefined });

      await ctx.db.delete(dealId);
      deletedDeals += 1;
    }

    for (const taskId of args.taskIds ?? []) {
      if (await ctx.db.get(taskId)) {
        const taskNotes = await ctx.db
          .query("crm_task_notes")
          .withIndex("by_task_createdAt", (index) => index.eq("taskId", taskId))
          .collect();
        for (const taskNote of taskNotes) {
          await ctx.db.delete(taskNote._id);
        }
        await ctx.db.delete(taskId);
        deletedTasks += 1;
      }
    }

    for (const demoId of args.demoIds ?? []) {
      if (await ctx.db.get(demoId)) {
        await ctx.db.delete(demoId);
        deletedDemos += 1;
      }
    }

    for (const calendarEventId of args.calendarEventIds ?? []) {
      if (await ctx.db.get(calendarEventId)) {
        await ctx.db.delete(calendarEventId);
        deletedCalendarEvents += 1;
      }
    }

    for (const contactId of args.contactIds ?? []) {
      if (await ctx.db.get(contactId)) {
        await ctx.db.delete(contactId);
        deletedContacts += 1;
      }
    }

    for (const decisionProcessId of args.decisionProcessIds ?? []) {
      if (await ctx.db.get(decisionProcessId)) {
        await ctx.db.delete(decisionProcessId);
        deletedDecisionProcesses += 1;
      }
    }

    for (const leadId of args.leadIds ?? []) {
      if (await ctx.db.get(leadId)) {
        await ctx.db.delete(leadId);
        deletedLeads += 1;
      }
    }

    for (const organizationId of args.organizationIds ?? []) {
      if (await ctx.db.get(organizationId)) {
        const activityEntries = await ctx.db
          .query("crm_organization_activity_entries")
          .withIndex("by_organization_createdAt", (index) => index.eq("organizationId", organizationId))
          .collect();
        for (const entry of activityEntries) {
          await ctx.db.delete(entry._id);
        }
        await ctx.db.delete(organizationId);
        deletedOrganizations += 1;
      }
    }

    return {
      deletedOrganizations,
      deletedContacts,
      deletedDecisionProcesses,
      deletedTasks,
      deletedDemos,
      deletedCalendarEvents,
      deletedLeads,
      deletedDeals,
    };
  },
});
