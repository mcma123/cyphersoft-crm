// Server functions behind the AI assistant's CRM tools. Each takes the server-derived user id and
// re-checks permission (requireAssistantTool, then the module's own by-user-id check) before reading
// or writing; writes reuse the exact helpers the CRM forms use.

import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import { appendAdminAuditEvent, type AdminAuditAggregateType } from "../adminAudit.lib";
import { rankSearchRecords } from "../globalSearch.lib";
import {
  addLeadNoteAsActor,
  createLeadArgs,
  createLeadAsActor,
  requireLeadEditorByUserId,
} from "../leads";
import { requireOrganizationManagementAccessByUserId, requireTaskCreatorByUserId } from "../organizationManagementAccess";
import { isRecordArchived } from "../recordArchive.lib";
import { createTaskArgs, createTaskAsActor } from "../tasks";
import { requireAssistantTool } from "./toolAccess";

export const SEARCH_LIMIT = 5;
/** Upper bound on leads scanned per search; search ranking happens in memory like global search. */
export const SEARCH_SCAN_LIMIT = 5000;

function personName(lead: Doc<"crm_leads">) {
  return [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.name || "";
}

export function leadSummary(lead: Doc<"crm_leads">) {
  return {
    leadId: lead._id,
    company: lead.company,
    contact: personName(lead) || lead.contactName || "",
    email: lead.email,
    phone: lead.mobile || lead.phone || "",
    status: lead.leadStatus ?? lead.status,
    owner: lead.ownerName || lead.leadOwner || "",
    archived: isRecordArchived(lead),
    link: `/leads?lead=${lead._id}`,
  };
}

export type AssistantLeadSummary = ReturnType<typeof leadSummary>;

export async function recordAssistantAction(
  ctx: MutationCtx,
  actor: Doc<"users">,
  input: { aggregateType: AdminAuditAggregateType; aggregateId: string; detail: string; data?: Record<string, unknown> },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "assistant.action",
    aggregateType: input.aggregateType,
    aggregateId: input.aggregateId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "ai_assistant" },
  });
}

export const searchLeads = internalQuery({
  args: { userId: v.id("users"), query: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "search_leads");
    const query = args.query.trim().slice(0, 120);
    if (query.length < 2) return { leads: [], note: "Search needs at least 2 characters." };
    const leads = await ctx.db.query("crm_leads").order("desc").take(SEARCH_SCAN_LIMIT);
    const ranked = rankSearchRecords(
      leads.map((lead) => ({
        value: lead,
        archived: isRecordArchived(lead),
        primary: lead.company || personName(lead),
        fields: [
          lead.company,
          lead.name,
          personName(lead),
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
      })),
      query,
      SEARCH_LIMIT,
    );
    return { leads: ranked.map(leadSummary) };
  },
});

export const getLead = internalQuery({
  args: { userId: v.id("users"), leadId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "get_lead");
    const leadId = ctx.db.normalizeId("crm_leads", args.leadId);
    const lead = leadId ? await ctx.db.get(leadId) : null;
    if (!lead) throw new ConvexError("Lead not found.");
    const recentNotes = lead.notes.slice(-5).map((note) => ({ date: note.date, text: note.text?.slice(0, 500) }));
    return {
      ...leadSummary(lead),
      title: lead.title ?? "",
      source: lead.leadSource ?? "",
      tag: lead.tag ?? "",
      region: lead.state ?? "",
      productsInterested: lead.productsInterested ?? [],
      lastContactDate: lead.lastContactDate ?? "",
      recentNotes,
    };
  },
});

const { ownerUserId: _ownerUserId, ...leadFields } = createLeadArgs;

export const createLead = internalMutation({
  args: { userId: v.id("users"), ...leadFields },
  handler: async (ctx, { userId, ...fields }) => {
    await requireAssistantTool(ctx, userId, "create_lead");
    const actor = await requireLeadEditorByUserId(ctx, userId);
    // The assistant always makes the user the owner unless they named a CRM user as Lead Owner,
    // which createLeadAsActor resolves with the same rules as the form.
    const { id } = await createLeadAsActor(ctx, actor, fields);
    const lead = await ctx.db.get(id);
    if (!lead) throw new ConvexError("The lead could not be saved.");
    await recordAssistantAction(ctx, actor, {
      aggregateType: "lead",
      aggregateId: id,
      detail: `Created lead ${lead.company} with the AI assistant.`,
    });
    return leadSummary(lead);
  },
});

const { ownerUserId: _taskOwnerUserId, reminderAt: _reminderAt, ...taskFields } = createTaskArgs;

export const createTask = internalMutation({
  args: { userId: v.id("users"), ...taskFields },
  handler: async (ctx, { userId, ...fields }) => {
    await requireAssistantTool(ctx, userId, "create_task");
    const actor = await requireTaskCreatorByUserId(ctx, userId);
    // A task linked to a lead requires permission to view that lead as well.
    if (fields.linkedEntityType === "lead" && fields.linkedEntityId) {
      await requireAssistantTool(ctx, userId, "get_lead");
      const leadId = ctx.db.normalizeId("crm_leads", fields.linkedEntityId);
      const lead = leadId ? await ctx.db.get(leadId) : null;
      if (!lead) throw new ConvexError("The lead for this task was not found.");
      fields.linkedEntityLabel ||= lead.company;
    }
    const { taskId } = await createTaskAsActor(ctx, actor, fields);
    const task = await ctx.db.get(taskId);
    if (!task) throw new ConvexError("The task could not be saved.");
    await recordAssistantAction(ctx, actor, {
      aggregateType: "task",
      aggregateId: taskId,
      detail: `Created task ${task.title} with the AI assistant.`,
    });
    return {
      taskId,
      title: task.title,
      type: task.type,
      priority: task.priority,
      status: task.status,
      dueDate: task.dueDate,
      dueTime: task.dueTime ?? "",
      owner: task.ownerName,
      linkedTo: task.linkedEntityLabel,
      link: `/tasks?task=${taskId}`,
    };
  },
});

/** Lead details for booking a meeting; checks calendar edit and lead access first. */
export const getLeadForMeeting = internalQuery({
  args: { userId: v.id("users"), leadId: v.string() },
  handler: async (ctx, args) => {
    await requireAssistantTool(ctx, args.userId, "schedule_meeting");
    await requireOrganizationManagementAccessByUserId(ctx, args.userId, "calendar", "edit");
    const leadId = ctx.db.normalizeId("crm_leads", args.leadId);
    const lead = leadId ? await ctx.db.get(leadId) : null;
    if (!lead) throw new ConvexError("Lead not found.");
    if (isRecordArchived(lead)) throw new ConvexError("This lead is archived. Restore it before booking a meeting.");
    const person = personName(lead);
    return {
      leadId: lead._id,
      company: lead.company,
      email: lead.email.trim().toLowerCase(),
      attendeeLabel: person ? `${person} · ${lead.company}` : lead.company,
    };
  },
});

/** After a meeting is booked: the standard attributed lead note, plus the assistant audit entry. */
export const recordLeadMeeting = internalMutation({
  args: {
    userId: v.id("users"),
    leadId: v.id("crm_leads"),
    calendarEventId: v.string(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireLeadEditorByUserId(ctx, args.userId, "add notes to leads");
    await addLeadNoteAsActor(ctx, actor, args.leadId, args.note);
    await recordAssistantAction(ctx, actor, {
      aggregateType: "calendar",
      aggregateId: args.calendarEventId,
      detail: `Booked a meeting for a lead with the AI assistant.`,
      data: { leadId: args.leadId },
    });
    return null;
  },
});

