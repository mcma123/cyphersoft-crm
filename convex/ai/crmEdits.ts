// Server functions behind the AI assistant's search_tasks, update_task and update_lead tools.
// Each takes the server-derived user id and re-checks permission before reading or writing. Edits go
// through the same helpers as the CRM pop-ups, so validation, reminders, owner rules and audit match.

import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, internalQuery } from "../_generated/server";
import { isTaskOwnedByActor } from "../taskAccess.lib";
import { rankSearchRecords } from "../globalSearch.lib";
import {
  leadFieldValidators,
  requireLeadEditorByUserId,
  updateLeadAsActor,
  type UpdateLeadInput,
} from "../leads";
import { requireOrganizationManagementAccessByUserId } from "../organizationManagementAccess";
import { isRecordArchived } from "../recordArchive.lib";
import { updateTaskAsActor, updateTaskScheduleAsActor } from "../tasks";
import { SEARCH_LIMIT, SEARCH_SCAN_LIMIT, leadSummary, recordAssistantAction } from "./crmTools";
import { mergeForEdit, requestedChanges, taskEditPlan } from "./edits.lib";
import { requireAssistantTool } from "./toolAccess";

function taskSummary(task: Doc<"crm_tasks">) {
  return {
    taskId: task._id,
    title: task.title,
    type: task.type,
    priority: task.priority,
    status: task.status,
    dueDate: task.dueDate,
    dueTime: task.dueTime ?? "",
    owner: task.ownerName,
    linkedTo: task.linkedEntityType === "internal" ? "" : task.linkedEntityLabel,
    link: `/tasks?task=${task._id}`,
  };
}

export const searchTasks = internalQuery({
  args: {
    userId: v.id("users"),
    query: v.string(),
    scope: v.optional(v.union(v.literal("mine"), v.literal("team"), v.literal("all"))),
  },
  handler: async (ctx, args) => {
    const user = await requireAssistantTool(ctx, args.userId, "search_tasks");
    const query = args.query.trim().slice(0, 120);
    // Same as the Tasks page tabs: My tasks (default), Team tasks (others'), or All.
    const actor = { id: user._id, fullName: user.fullName, username: user.username, profileKey: user.profileKey };
    const scope = args.scope ?? "mine";
    const tasks = (await ctx.db.query("crm_tasks").order("desc").take(SEARCH_SCAN_LIMIT)).filter((task) => {
      if (isRecordArchived(task)) return false;
      const mine = isTaskOwnedByActor(actor, task);
      return scope === "all" || (scope === "mine" ? mine : !mine);
    });
    if (query.length < 2) {
      // No search words: the most recently updated open tasks.
      return {
        tasks: tasks
          .filter((task) => task.status !== "Done")
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, SEARCH_LIMIT)
          .map(taskSummary),
      };
    }
    const ranked = rankSearchRecords(
      tasks.map((task) => ({
        value: task,
        primary: task.title,
        fields: [task.title, task.description, task.linkedEntityLabel, task.contactName, task.ownerName, task.type],
        phones: [],
        updatedAt: task.updatedAt,
      })),
      query,
      SEARCH_LIMIT,
    );
    return { tasks: ranked.map(taskSummary) };
  },
});

export const updateTask = internalMutation({
  args: {
    userId: v.id("users"),
    taskId: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    type: v.optional(v.string()),
    priority: v.optional(v.string()),
    status: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    dueTime: v.optional(v.string()),
    ownerName: v.optional(v.string()),
  },
  handler: async (ctx, { userId, taskId: rawTaskId, ...requested }) => {
    await requireAssistantTool(ctx, userId, "update_task");
    const actor = await requireOrganizationManagementAccessByUserId(ctx, userId, "tasks", "edit");
    const taskId = ctx.db.normalizeId("crm_tasks", rawTaskId);
    const before = taskId ? await ctx.db.get(taskId) : null;
    if (!taskId || !before) throw new ConvexError("Task not found.");
    const changes = requestedChanges(requested);
    const plan = taskEditPlan(changes);
    if (!plan.details && !plan.schedule) throw new ConvexError("Tell me what to change on the task.");

    if (plan.details) {
      await updateTaskAsActor(ctx, actor, {
        taskId,
        title: changes.title ?? before.title,
        description: changes.description ?? before.description,
        type: changes.type ?? before.type,
        status: changes.status ?? before.status,
        priority: changes.priority ?? before.priority,
        dueDate: before.dueDate,
        // A new owner is matched by name with the form's rules; otherwise the stored owner stays.
        ownerName: changes.ownerName ?? before.ownerName,
        ownerUserId: changes.ownerName ? undefined : before.ownerUserId,
        contactName: before.contactName,
        linkedEntityType: before.linkedEntityType,
        linkedEntityId: before.linkedEntityId,
        linkedEntityLabel: before.linkedEntityLabel,
        isRecurring: before.isRecurring,
        recurrenceRule: before.recurrenceRule,
      });
    }
    if (plan.schedule) {
      const current = (await ctx.db.get(taskId)) ?? before;
      await updateTaskScheduleAsActor(ctx, actor, {
        taskId,
        dueDate: changes.dueDate ?? current.dueDate,
        // An empty string clears the time.
        dueTime: changes.dueTime !== undefined ? changes.dueTime || undefined : current.dueTime,
        reminderMinutesBefore: current.reminderMinutesBefore,
      });
    }
    const after = await ctx.db.get(taskId);
    if (!after) throw new ConvexError("The task could not be saved.");
    await recordAssistantAction(ctx, actor, {
      aggregateType: "task",
      aggregateId: taskId,
      detail: `Edited task ${after.title} with the AI assistant.`,
      data: { changedFields: Object.keys(changes) },
    });
    return { task: taskSummary(after), changed: Object.keys(changes) };
  },
});

const LEAD_FORM_FIELDS = Object.keys(leadFieldValidators) as Array<keyof typeof leadFieldValidators>;
type LeadFormField = (typeof LEAD_FORM_FIELDS)[number];

export const updateLead = internalMutation({
  args: {
    userId: v.id("users"),
    leadId: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    company: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    mobile: v.optional(v.string()),
    title: v.optional(v.string()),
    leadSource: v.optional(v.string()),
    leadStatus: v.optional(v.string()),
    industry: v.optional(v.string()),
    state: v.optional(v.string()),
    streetAddress: v.optional(v.string()),
    tag: v.optional(v.string()),
    leadOwner: v.optional(v.string()),
  },
  handler: async (ctx, { userId, leadId: rawLeadId, ...requested }) => {
    await requireAssistantTool(ctx, userId, "update_lead");
    const actor = await requireLeadEditorByUserId(ctx, userId);
    const leadId = ctx.db.normalizeId("crm_leads", rawLeadId);
    const before = leadId ? await ctx.db.get(leadId) : null;
    if (!leadId || !before) throw new ConvexError("Lead not found.");
    const changes = requestedChanges(requested);
    if (!Object.keys(changes).length) throw new ConvexError("Tell me what to change on the lead.");

    // The Lead pop-up saves the whole lead (omitted fields are cleared), so start from the stored lead.
    const merged = mergeForEdit(before as Partial<Record<LeadFormField, unknown>>, LEAD_FORM_FIELDS, changes);
    await updateLeadAsActor(ctx, actor, {
      ...(merged as Omit<UpdateLeadInput, "leadId" | "ownerUserId">),
      leadId,
      // Keep the stored owner unless a new Lead Owner name was asked for.
      ownerUserId: changes.leadOwner ? undefined : before.ownerUserId,
    });
    const after = await ctx.db.get(leadId);
    if (!after) throw new ConvexError("The lead could not be saved.");
    await recordAssistantAction(ctx, actor, {
      aggregateType: "lead",
      aggregateId: leadId,
      detail: `Edited lead ${after.company} with the AI assistant.`,
      data: { changedFields: Object.keys(changes) },
    });
    return { lead: leadSummary(after), changed: Object.keys(changes) };
  },
});
