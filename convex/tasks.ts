import { ConvexError, v, type ObjectType } from "convex/values";
import { distinctRegions, matchesAnyRegion, pickedRegions } from "./region.lib";
import { loadTaskRegions } from "./taskRegions";
import { resolveOwnerSelection } from "./ownerSelection.lib";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import { validateTaskBulkUpdate, type NormalizedTaskBulkUpdate } from "./taskBulkUpdate.lib";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { loadOptions } from "./dropdownOptions";
import { normalizeListedOption } from "./dropdownOptions.lib";
import { listUserModuleViews } from "./savedViews";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import { buildTaskImportKey } from "./taskImport.lib";
import { completionTimestampForStatus, validateTaskNote } from "./taskDetails.lib";
import { getWorkspaceTimeZone, localDateTimeToUtc } from "./demoScheduling";
import { isTaskReminderPreset, isValidDueTime, reminderInstant, TASK_REMINDER_WINDOW_MS } from "./taskSchedule.lib";
import { matchesTaskDueFilter, parseTaskDueFilter, taskDueBucket } from "./taskDueFilter.lib";
import { dateKeyInTimeZone } from "./activityCounters";
import { canActorDeleteTask, isTaskOwnedByActor } from "./taskAccess.lib";
import {
  buildFollowUpTaskTitle,
  isOpenFollowUpTask,
  isTaskOverdue,
  isValidTaskDueDate,
  leadFollowUpTaskFields,
  uniqueTaskBatch,
  validateFollowUpDueDate,
} from "./taskFollowUp.lib";
import { canViewLeads } from "./leadAccess.lib";
import {
  archivePatch,
  canActorArchiveRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch, ownershipRefusalMessage } from "./recordArchive.lib";
import {
  requireTaskCreator,
  requireTaskDeleter,
  requireTaskEditor,
  requireTaskViewer,
} from "./organizationManagementAccess";

const taskTypes = [
  "Call",
  "Email",
  "WhatsApp",
  "Meeting",
  "Admin",
  "Proposal",
  "Follow-up",
] as const;
const taskStatuses = ["To Do", "In Progress", "Waiting", "Done", "Overdue"] as const;
const taskPriorities = ["Low", "Medium", "High", "Urgent"] as const;
const linkedEntityTypes = [
  "organization",
  "contact",
  "lead",
  "deal",
  "demo",
  "calendar_event",
  "internal",
] as const;

type TaskStatus = (typeof taskStatuses)[number];
type TaskType = (typeof taskTypes)[number];
type TaskPriority = (typeof taskPriorities)[number];
type LinkedEntityType = (typeof linkedEntityTypes)[number];

function taskAccessActor(actor: Doc<"users">) {
  return {
    id: actor._id,
    fullName: actor.fullName,
    username: actor.username,
    profileKey: actor.profileKey,
  };
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeOptionalText(value: string | undefined) {
  return value?.trim() ?? "";
}

function normalizeMatchText(value: string) {
  return value.trim().toLowerCase();
}

function normalizeTaskType(value: string | undefined): TaskType {
  return taskTypes.includes((value ?? "") as TaskType) ? (value as TaskType) : "Follow-up";
}

function normalizeTaskStatus(value: string | undefined): TaskStatus {
  return taskStatuses.includes((value ?? "") as TaskStatus) ? (value as TaskStatus) : "To Do";
}

function normalizeTaskPriority(value: string | undefined): TaskPriority {
  return taskPriorities.includes((value ?? "") as TaskPriority)
    ? (value as TaskPriority)
    : "Medium";
}

function requireTaskStatus(value: string): TaskStatus {
  if (!taskStatuses.includes(value as TaskStatus)) {
    throw new ConvexError("Task status is invalid.");
  }
  return value as TaskStatus;
}

function requireTaskPriority(value: string): TaskPriority {
  if (!taskPriorities.includes(value as TaskPriority)) {
    throw new ConvexError("Task priority is invalid.");
  }
  return value as TaskPriority;
}

function normalizeLinkedEntityType(value: string | undefined): LinkedEntityType {
  if (!value) {
    return "internal";
  }

  if (!linkedEntityTypes.includes(value as LinkedEntityType)) {
    throw new ConvexError("Linked entity type is invalid.");
  }

  return value as LinkedEntityType;
}

function normalizeOptionalBoolean(value: boolean | undefined) {
  return value ?? false;
}

type TaskScheduleInput = { dueDate: string; dueTime?: string | null; reminderMinutesBefore?: number | null };

/**
 * Validates a due day, optional HH:mm due time and reminder preset, and computes the reminder instant
 * in the workspace time zone. A reminder needs both a due date and a due time.
 */
async function resolveTaskSchedule(ctx: QueryCtx | MutationCtx, input: TaskScheduleInput) {
  const dueDate = input.dueDate.trim();
  const dueTime = (input.dueTime ?? "").trim();
  const minutes = input.reminderMinutesBefore ?? null;
  if (dueDate && !isValidTaskDueDate(dueDate)) {
    throw new ConvexError("Due date must be a valid date.");
  }
  if (dueTime && !isValidDueTime(dueTime)) {
    throw new ConvexError("Due time must use HH:mm format.");
  }
  if (dueTime && !dueDate) {
    throw new ConvexError("Choose a due date for the due time.");
  }
  if (minutes !== null && !isTaskReminderPreset(minutes)) {
    throw new ConvexError("Choose a reminder from the list.");
  }
  if (minutes !== null && (!dueDate || !dueTime)) {
    throw new ConvexError("A reminder needs a due date and time.");
  }
  const reminderAt =
    minutes !== null
      ? reminderInstant(localDateTimeToUtc(dueDate, dueTime, await getWorkspaceTimeZone(ctx)), minutes)
      : "";
  return {
    dueDate,
    dueTime: dueTime || undefined,
    reminderMinutesBefore: minutes ?? undefined,
    reminderAt,
  };
}

/** Keeps a preset reminder in step when another path changes the due date. */
async function rescheduledReminderPatch(ctx: MutationCtx, task: Doc<"crm_tasks">, nextDueDate: string) {
  if (task.reminderMinutesBefore === undefined || !task.dueTime || nextDueDate === task.dueDate) return {};
  const schedule = await resolveTaskSchedule(ctx, {
    dueDate: nextDueDate,
    dueTime: nextDueDate ? task.dueTime : "",
    reminderMinutesBefore: nextDueDate ? task.reminderMinutesBefore : null,
  });
  return {
    dueTime: schedule.dueTime,
    reminderAt: schedule.reminderAt,
    reminderMinutesBefore: schedule.reminderMinutesBefore,
    reminderEmailSentFor: undefined,
  };
}

function mapTask(document: Doc<"crm_tasks">) {
  return {
    id: document._id,
    title: document.title,
    description: document.description || null,
    type: document.type,
    status: document.status,
    priority: document.priority,
    dueDate: document.dueDate || null,
    dueTime: document.dueTime ?? null,
    reminderAt: document.reminderAt || null,
    reminderMinutesBefore: document.reminderMinutesBefore ?? null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    contactName: document.contactName || null,
    linkedEntityType: document.linkedEntityType,
    linkedEntityId: document.linkedEntityId || null,
    linkedEntityLabel: document.linkedEntityLabel,
    isRecurring: document.isRecurring,
    recurrenceRule: document.recurrenceRule || null,
    completedAt: document.completedAt || null,
    tag: document.tag || null,
    archivedAt: document.archivedAt ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function assertTaskNotArchived(task: Pick<Doc<"crm_tasks">, "archivedAt">) {
  if (isRecordArchived(task)) {
    throw new ConvexError("Restore this task before editing it.");
  }
}

async function validateLinkedEntity(
  ctx: MutationCtx,
  linkedEntityType: LinkedEntityType,
  linkedEntityId: string,
) {
  if (linkedEntityType === "internal") {
    return;
  }

  if (!linkedEntityId) {
    throw new ConvexError("A linked record is required for this task type.");
  }

  switch (linkedEntityType) {
    case "organization":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_organizations">))) {
        throw new ConvexError("Linked organization was not found.");
      }
      break;
    case "contact":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_contacts">))) {
        throw new ConvexError("Linked contact was not found.");
      }
      break;
    case "lead":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_leads">))) {
        throw new ConvexError("Linked lead was not found.");
      }
      break;
    case "deal":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_deals">))) {
        throw new ConvexError("Linked deal was not found.");
      }
      break;
    case "demo":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_demos">))) {
        throw new ConvexError("Linked demo was not found.");
      }
      break;
    case "calendar_event":
      if (!(await ctx.db.get(linkedEntityId as Id<"crm_calendar_events">))) {
        throw new ConvexError("Linked calendar event was not found.");
      }
      break;
  }
}

function matchesTaskSearch(task: ReturnType<typeof mapTask>, search: string) {
  if (!search) {
    return true;
  }

  const haystack = [
    task.title,
    task.description,
    task.type,
    task.status,
    task.priority,
    task.ownerName,
    task.contactName,
    task.linkedEntityType,
    task.linkedEntityLabel,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(search);
}

/**
 * Tasks are reminders: completing one archives it straight away (restore it from the Archived view).
 * Called after a status change; only a task that just became Done is archived.
 */
async function archiveCompletedTask(
  ctx: MutationCtx,
  actor: Doc<"users">,
  task: Doc<"crm_tasks">,
  nextStatus: string,
  now: string,
) {
  if (nextStatus !== "Done" || task.status === "Done" || task.archivedAt) return;
  await ctx.db.patch(task._id, { archivedAt: now, archivedByUserId: actor._id });
  await appendTaskAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "task.archived",
    taskId: task._id,
    detail: `Archived task ${task.title} when it was completed.`,
    data: { automatic: true },
  });
}

async function appendTaskAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    taskId: Id<"crm_tasks">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "task",
    aggregateId: input.taskId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "tasks" },
  });
}

async function deleteTaskNotes(ctx: MutationCtx, taskId: Id<"crm_tasks">) {
  const notes = await ctx.db
    .query("crm_task_notes")
    .withIndex("by_task_createdAt", (index) => index.eq("taskId", taskId))
    .collect();
  for (const note of notes) {
    await ctx.db.delete(note._id);
  }
}

type TaskListCriteria = {
  search?: string;
  scope?: string;
  ownerName?: string;
  status?: string;
  priority?: string;
  type?: string;
  linkedEntityType?: string;
  tag?: string;
  // Region of the linked record (taskRegions.ts), matched ignoring case; any of `regions` matches
  // (`region` is the older single-value argument).
  region?: string;
  regions?: readonly string[];
  // Due date filter (taskDueFilter.lib.ts) and the workspace-local day it is read against.
  due?: string;
  dueToday?: string;
  // "yes" keeps only recurring tasks (the Recurring summary card).
  recurring?: string;
  archiveScope?: string;
};

/** Today's date key in the workspace time zone, for the Due date filter. */
async function workspaceTodayKey(ctx: QueryCtx | MutationCtx) {
  return dateKeyInTimeZone(new Date(), await getWorkspaceTimeZone(ctx));
}

type ListedTask = ReturnType<typeof mapTask> & { isOverdue: boolean; region: string };

function withOverdue(task: ReturnType<typeof mapTask>, today: string, region: string): ListedTask {
  return { ...task, isOverdue: isTaskOverdue(task, today), region };
}

async function loadListedTasks(ctx: QueryCtx) {
  // Overdue, Due today and the board columns all use the workspace-local day.
  const today = await workspaceTodayKey(ctx);
  const documents = await ctx.db.query("crm_tasks").collect();
  const regionOf = await loadTaskRegions(ctx, documents);
  const tasks = documents.map((task) => ({
    archivedAt: task.archivedAt,
    task: withOverdue(mapTask(task), today, regionOf(task)),
  }));
  return { today, tasks };
}

// Shared by listTasks and saved-view counts so both always agree.
function selectTasks(
  loaded: Array<{ archivedAt?: string; task: ListedTask }>,
  viewerAccess: ReturnType<typeof taskAccessActor>,
  criteria: TaskListCriteria,
) {
  const archiveScope = normalizeArchiveScope(criteria.archiveScope);
  const search = criteria.search?.trim().toLowerCase() ?? "";
  const scope = criteria.scope?.trim() || "mine";
  const ownerName = criteria.ownerName?.trim() ?? "";
  const status = criteria.status?.trim() ?? "";
  const priority = criteria.priority?.trim() ?? "";
  const type = criteria.type?.trim() ?? "";
  const linkedEntityType = criteria.linkedEntityType?.trim() ?? "";
  const tag = criteria.tag?.trim() ?? "";
  const regions = pickedRegions(criteria.region, criteria.regions);
  const due = parseTaskDueFilter(criteria.due);
  const recurringOnly = criteria.recurring?.trim() === "yes";
  const dueToday = criteria.dueToday ?? new Date().toISOString().slice(0, 10);
  const isOwnedByViewer = (task: ListedTask) => isTaskOwnedByActor(viewerAccess, task);
  const scopedTasks = loaded
    .filter((item) => matchesArchiveScope(item, archiveScope))
    .map((item) => item.task)
    .filter((task) => (scope === "mine" ? isOwnedByViewer(task) : scope === "team" ? !isOwnedByViewer(task) : true));
  const tasks = scopedTasks
    .filter((task) => (ownerName ? task.ownerName === ownerName : true))
    .filter((task) => (status ? (status === "Overdue" ? task.isOverdue : task.status === status) : true))
    .filter((task) => (priority ? task.priority === priority : true))
    .filter((task) => (type ? task.type === type : true))
    .filter((task) => (linkedEntityType ? task.linkedEntityType === linkedEntityType : true))
    .filter((task) => (tag ? task.tag === tag : true))
    .filter((task) => matchesAnyRegion(task.region, regions))
    .filter((task) => matchesTaskDueFilter(task, due, dueToday))
    .filter((task) => (recurringOnly ? task.isRecurring : true))
    .filter((task) => matchesTaskSearch(task, search));
  return { scopedTasks, tasks, isOwnedByViewer };
}

function savedViewCriteria(view: {
  filters: Array<{ column: string; value: string }>;
  searchText: string;
  options: Record<string, string>;
}): TaskListCriteria {
  const filter = (column: string) => view.filters.find((item) => item.column === column)?.value;
  return {
    search: view.searchText,
    scope: view.options.scope,
    archiveScope: view.options.archiveScope,
    ownerName: filter("ownerName"),
    status: filter("status"),
    priority: filter("priority"),
    type: filter("type"),
    linkedEntityType: filter("linkedEntityType"),
    tag: filter("tag"),
    regions: view.filters.filter((item) => item.column === "region").map((item) => item.value),
    due: filter("due"),
    recurring: filter("recurring"),
  };
}

// "All Tasks" counts the default workspace (My tasks, active, no filters); each saved view uses its own configuration.
export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireTaskViewer(ctx);
    const viewerAccess = taskAccessActor(viewer);
    const [{ tasks: loaded }, views, dueToday] = await Promise.all([
      loadListedTasks(ctx),
      listUserModuleViews(ctx, viewer._id, "tasks"),
      workspaceTodayKey(ctx),
    ]);
    return {
      total: selectTasks(loaded, viewerAccess, { scope: "mine", archiveScope: "active" }).tasks.length,
      views: views.map((view) => ({
        viewId: view._id,
        total: selectTasks(loaded, viewerAccess, { ...savedViewCriteria(view), dueToday }).tasks.length,
      })),
    };
  },
});

export const listTasks = query({
  args: {
    search: v.optional(v.string()),
    scope: v.optional(v.string()),
    ownerName: v.optional(v.string()),
    status: v.optional(v.string()),
    priority: v.optional(v.string()),
    type: v.optional(v.string()),
    linkedEntityType: v.optional(v.string()),
    tag: v.optional(v.string()),
    region: v.optional(v.string()),
    regions: v.optional(v.array(v.string())),
    due: v.optional(v.string()),
    recurring: v.optional(v.string()),
    archiveScope: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireTaskViewer(ctx);
    const viewerAccess = taskAccessActor(viewer);
    const { today, tasks: loaded } = await loadListedTasks(ctx);
    const selection = selectTasks(loaded, viewerAccess, { ...args, dueToday: today });
    const { scopedTasks, isOwnedByViewer } = selection;
    const tasks = selection.tasks
      .sort((left, right) => {
        const leftDue = left.dueDate ?? "9999-12-31";
        const rightDue = right.dueDate ?? "9999-12-31";
        return leftDue.localeCompare(rightDue) || right.updatedAt.localeCompare(left.updatedAt);
      })
      .map((task) => ({
        ...task,
        dueBucket: taskDueBucket(task, today),
        canDelete: canActorDeleteTask(viewerAccess, task),
        canArchive: canActorArchiveRecord(viewer.profileKey, isOwnedByViewer(task)),
      }));

    return {
      tasks,
      summary: {
        totalTasks: tasks.length,
        overdue: tasks.filter((task) => task.isOverdue).length,
        dueToday: tasks.filter((task) => task.dueBucket === "today").length,
        next7Days: tasks.filter((task) => task.dueBucket === "next_7_days").length,
        myOpen: tasks.filter((task) => isOwnedByViewer(task) && task.status !== "Done").length,
        recurring: tasks.filter((task) => task.isRecurring).length,
      },
      filters: {
        owners: Array.from(new Set(scopedTasks.map((task) => task.ownerName).filter(Boolean))).sort(
          (a, b) => a.localeCompare(b),
        ),
        statuses: taskStatuses,
        priorities: taskPriorities,
        types: taskTypes,
        linkedEntityTypes,
        tags: Array.from(new Set(scopedTasks.map((task) => task.tag).filter((tag): tag is string => Boolean(tag)))).sort(
          (a, b) => a.localeCompare(b),
        ),
        regions: distinctRegions(scopedTasks.map((task) => task.region)),
      },
    };
  },
});

/**
 * One task in the same shape as listTasks rows, for deep links (`/tasks?task=<id>` from global
 * search) that must open even when the task is outside the current scope or filters.
 */
export const getTask = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireTaskViewer(ctx);
    const taskId = ctx.db.normalizeId("crm_tasks", args.taskId);
    const task = taskId ? await ctx.db.get(taskId) : null;
    if (!task) return null;
    const viewerAccess = taskAccessActor(viewer);
    const regionOf = await loadTaskRegions(ctx, [task]);
    const today = await workspaceTodayKey(ctx);
    const listed = withOverdue(mapTask(task), today, regionOf(task));
    return {
      ...listed,
      dueBucket: taskDueBucket(listed, today),
      canDelete: canActorDeleteTask(viewerAccess, listed),
      canArchive: canActorArchiveRecord(viewer.profileKey, isTaskOwnedByActor(viewerAccess, listed)),
    };
  },
});

/**
 * The lead a task is about, for the Task pop-up's lead section: the linked Lead, or the source Lead of a linked
 * Deal. Null when there is none or the viewer can't see Leads. The Leads queries then enforce their own rules.
 */
export const getTaskLead = query({
  args: { taskId: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireTaskViewer(ctx);
    if (!canViewLeads(viewer.profileKey)) return null;
    const taskId = ctx.db.normalizeId("crm_tasks", args.taskId);
    const task = taskId ? await ctx.db.get(taskId) : null;
    if (!task?.linkedEntityId) return null;
    if (task.linkedEntityType === "lead") {
      const leadId = ctx.db.normalizeId("crm_leads", task.linkedEntityId);
      return leadId && (await ctx.db.get(leadId)) ? { leadId } : null;
    }
    if (task.linkedEntityType === "deal") {
      const dealId = ctx.db.normalizeId("crm_deals", task.linkedEntityId);
      const deal = dealId ? await ctx.db.get(dealId) : null;
      return deal?.sourceLeadId && (await ctx.db.get(deal.sourceLeadId)) ? { leadId: deal.sourceLeadId } : null;
    }
    return null;
  },
});

export const listTaskNotes = query({
  args: { taskId: v.id("crm_tasks") },
  handler: async (ctx, args) => {
    await requireTaskViewer(ctx);
    if (!(await ctx.db.get(args.taskId))) {
      throw new ConvexError("Task not found.");
    }

    const notes = await ctx.db
      .query("crm_task_notes")
      .withIndex("by_task_createdAt", (index) => index.eq("taskId", args.taskId))
      .order("desc")
      .take(101);

    return {
      entries: notes.slice(0, 100).map((note) => ({
        id: note._id,
        authorUserId: note.authorUserId,
        authorName: note.authorName,
        body: note.body,
        createdAt: note.createdAt,
      })),
      hasMore: notes.length > 100,
    };
  },
});

export const createTaskArgs = {
  title: v.string(),
  description: v.optional(v.string()),
  type: v.optional(v.string()),
  status: v.optional(v.string()),
  priority: v.optional(v.string()),
  dueDate: v.optional(v.string()),
  dueTime: v.optional(v.string()),
  reminderMinutesBefore: v.optional(v.number()),
  reminderAt: v.optional(v.string()),
  ownerName: v.optional(v.string()),
  ownerUserId: v.optional(v.id("users")),
  contactName: v.optional(v.string()),
  linkedEntityType: v.optional(v.string()),
  linkedEntityId: v.optional(v.string()),
  linkedEntityLabel: v.optional(v.string()),
  isRecurring: v.optional(v.boolean()),
  recurrenceRule: v.optional(v.string()),
};
export type CreateTaskInput = ObjectType<typeof createTaskArgs>;

export const createTask = mutation({
  args: createTaskArgs,
  handler: async (ctx, args) => {
    const actor = await requireTaskCreator(ctx);
    return createTaskAsActor(ctx, actor, args);
  },
});

/**
 * Create a task as an already-authorized actor (the Create Task form and the AI assistant share this,
 * so both get the same owner, schedule and linked-record rules and the same audit entry).
 */
export async function createTaskAsActor(ctx: MutationCtx, actor: Doc<"users">, args: CreateTaskInput) {
  const schedule = await resolveTaskSchedule(ctx, {
    dueDate: args.dueDate ?? "",
    dueTime: args.dueTime,
    reminderMinutesBefore: args.reminderMinutesBefore,
  });
  const now = new Date().toISOString();
  const owner = await resolveOwnerSelection(ctx, {
    ownerUserId: args.ownerUserId,
    ownerName: args.ownerName,
    actor,
  });
  const linkedEntityType = normalizeLinkedEntityType(args.linkedEntityType);
  const linkedEntityId = normalizeOptionalText(args.linkedEntityId);

  await validateLinkedEntity(ctx, linkedEntityType, linkedEntityId);

  const id = await ctx.db.insert("crm_tasks", {
    title: normalizeRequiredText(args.title, "Title"),
    description: normalizeOptionalText(args.description),
    type: normalizeTaskType(args.type),
    status: normalizeTaskStatus(args.status),
    priority: normalizeTaskPriority(args.priority),
    dueDate: schedule.dueDate,
    dueTime: schedule.dueTime,
    // A preset wins; otherwise keep a caller-supplied instant (older clients).
    reminderAt: schedule.reminderMinutesBefore !== undefined ? schedule.reminderAt : normalizeOptionalText(args.reminderAt),
    reminderMinutesBefore: schedule.reminderMinutesBefore,
    ownerUserId: owner.ownerUserId ?? undefined,
    ownerName: owner.ownerName,
    contactName: normalizeOptionalText(args.contactName),
    linkedEntityType,
    linkedEntityId,
    linkedEntityLabel:
      normalizeOptionalText(args.linkedEntityLabel) ||
      (linkedEntityType === "internal" ? "Internal" : "Linked record"),
    isRecurring: normalizeOptionalBoolean(args.isRecurring),
    recurrenceRule: normalizeOptionalText(args.recurrenceRule),
    completedAt: normalizeTaskStatus(args.status) === "Done" ? now : "",
    createdAt: now,
    updatedAt: now,
    createdByUserId: actor._id,
    updatedByUserId: actor._id,
  });

  await appendTaskAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "task.created",
    taskId: id,
    detail: `Created task ${args.title.trim()}.`,
    data: {
      linkedEntityType,
      linkedEntityId: linkedEntityId || null,
      ownerName: owner.ownerName,
    },
  });

  return { taskId: id };
}

const taskImportRowValidator = v.object({
  title: v.string(),
  description: v.optional(v.string()),
  type: v.optional(v.string()),
  status: v.optional(v.string()),
  priority: v.optional(v.string()),
  dueDate: v.optional(v.string()),
  reminderAt: v.optional(v.string()),
  ownerName: v.optional(v.string()),
  contactName: v.optional(v.string()),
  linkedEntityLabel: v.optional(v.string()),
  isRecurring: v.boolean(),
  recurrenceRule: v.optional(v.string()),
  completedAt: v.optional(v.string()),
  sourceCreatedAt: v.optional(v.string()),
  sourceUpdatedAt: v.optional(v.string()),
});

function importedTimestamp(value: string | undefined, fallback: string) {
  const normalized = normalizeOptionalText(value);
  if (!normalized) return fallback;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString();
}

export const importTasks = mutation({
  args: { tasks: v.array(taskImportRowValidator) },
  handler: async (ctx, args) => {
    const actor = await requireTaskCreator(ctx);
    if (args.tasks.length === 0 || args.tasks.length > 100) {
      throw new ConvexError("Task import batches must contain between 1 and 100 rows.");
    }

    const [existingTasks, organizations, contacts, leads, deals] = await Promise.all([
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_deals").collect(),
    ]);

    const knownKeys = new Set(existingTasks.map(buildTaskImportKey));

    type ImportedLink = { type: LinkedEntityType; id: string; label: string };
    const relatedByLabel = new Map<string, ImportedLink>();
    const addRelated = (label: string, link: ImportedLink) => {
      const key = normalizeMatchText(label);
      if (key && !relatedByLabel.has(key)) relatedByLabel.set(key, link);
    };
    for (const organization of organizations) {
      addRelated(organization.name, { type: "organization", id: organization._id, label: organization.name });
    }
    for (const deal of deals) {
      addRelated(deal.name, { type: "deal", id: deal._id, label: deal.name });
    }
    for (const lead of leads) {
      addRelated(lead.name, { type: "lead", id: lead._id, label: lead.name });
      addRelated(lead.company, { type: "lead", id: lead._id, label: lead.company });
    }
    const contactByName = new Map(
      contacts.map((contact) => [normalizeMatchText(contact.fullName), contact] as const),
    );

    let created = 0;
    let duplicates = 0;
    let skipped = 0;
    const now = new Date().toISOString();

    for (const row of args.tasks) {
      const title = normalizeOptionalText(row.title);
      if (!title) {
        skipped += 1;
        continue;
      }

      const owner = { ownerUserId: actor._id, ownerName: actor.fullName };
      const contactName = normalizeOptionalText(row.contactName);
      const relatedLabel = normalizeOptionalText(row.linkedEntityLabel);
      const related = relatedByLabel.get(normalizeMatchText(relatedLabel));
      const contact = contactByName.get(normalizeMatchText(contactName));
      const link: ImportedLink = related
        ? related
        : !relatedLabel && contact
          ? { type: "contact", id: contact._id, label: contact.fullName }
          : { type: "internal", id: "", label: relatedLabel || "Imported task" };
      const dueDate = normalizeOptionalText(row.dueDate);
      const key = buildTaskImportKey({
        title,
        dueDate,
        ownerName: owner.ownerName,
        linkedEntityLabel: link.label,
        contactName,
      });
      if (knownKeys.has(key)) {
        duplicates += 1;
        continue;
      }

      const status = normalizeTaskStatus(row.status);
      const createdAt = importedTimestamp(row.sourceCreatedAt, now);
      const updatedAt = importedTimestamp(row.sourceUpdatedAt, createdAt);
      const completedAt = status === "Done" ? importedTimestamp(row.completedAt, updatedAt) : "";
      const taskId = await ctx.db.insert("crm_tasks", {
        title,
        description: normalizeOptionalText(row.description),
        type: normalizeTaskType(row.type),
        status,
        priority: normalizeTaskPriority(row.priority),
        dueDate,
        reminderAt: importedTimestamp(row.reminderAt, ""),
        ownerUserId: owner.ownerUserId,
        ownerName: owner.ownerName,
        contactName,
        linkedEntityType: link.type,
        linkedEntityId: link.id,
        linkedEntityLabel: link.label,
        isRecurring: row.isRecurring,
        recurrenceRule: normalizeOptionalText(row.recurrenceRule),
        completedAt,
        createdAt,
        updatedAt,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      await appendTaskAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "task.created",
        taskId,
        detail: `Imported task ${title}.`,
        data: {
          ownerName: owner.ownerName,
          contactName: contactName || null,
          source: "spreadsheet",
        },
      });
      knownKeys.add(key);
      created += 1;
    }

    return { created, updated: 0, duplicates, skipped, total: args.tasks.length };
  },
});

export const updateTaskArgs = {
  taskId: v.id("crm_tasks"),
  title: v.string(),
  description: v.optional(v.string()),
  type: v.optional(v.string()),
  status: v.optional(v.string()),
  priority: v.optional(v.string()),
  dueDate: v.optional(v.string()),
  reminderAt: v.optional(v.string()),
  ownerName: v.optional(v.string()),
  ownerUserId: v.optional(v.id("users")),
  contactName: v.optional(v.string()),
  linkedEntityType: v.optional(v.string()),
  linkedEntityId: v.optional(v.string()),
  linkedEntityLabel: v.optional(v.string()),
  isRecurring: v.optional(v.boolean()),
  recurrenceRule: v.optional(v.string()),
};
export type UpdateTaskInput = ObjectType<typeof updateTaskArgs>;

export const updateTask = mutation({
  args: updateTaskArgs,
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    return updateTaskAsActor(ctx, actor, args);
  },
});

/** Save a task edit as an already-authorized actor (the task pop-up and the AI assistant). */
export async function updateTaskAsActor(ctx: MutationCtx, actor: Doc<"users">, args: UpdateTaskInput) {
  const existing = await ctx.db.get(args.taskId);
  if (!existing) {
    throw new ConvexError("Task not found.");
  }
  assertTaskNotArchived(existing);

  const owner = await resolveOwnerSelection(ctx, {
    ownerUserId: args.ownerUserId,
    ownerName: args.ownerName,
    actor,
    existing: { ownerUserId: existing.ownerUserId, ownerName: existing.ownerName },
  });
  const linkedEntityType = normalizeLinkedEntityType(args.linkedEntityType);
  const linkedEntityId = normalizeOptionalText(args.linkedEntityId);
  const status = normalizeTaskStatus(args.status);

  await validateLinkedEntity(ctx, linkedEntityType, linkedEntityId);
  const dueDate = normalizeOptionalText(args.dueDate);
  // dueTime and the reminder preset are kept (updateTaskSchedule owns them); an explicit
  // reminderAt replaces the preset.
  const reminderPatch =
    args.reminderAt === undefined
      ? await rescheduledReminderPatch(ctx, existing, dueDate)
      : {
          reminderAt: normalizeOptionalText(args.reminderAt),
          reminderMinutesBefore: undefined,
          reminderEmailSentFor: undefined,
        };

  await ctx.db.patch(args.taskId, {
    title: normalizeRequiredText(args.title, "Title"),
    description: normalizeOptionalText(args.description),
    type: normalizeTaskType(args.type),
    status,
    priority: normalizeTaskPriority(args.priority),
    dueDate,
    ...reminderPatch,
    ownerUserId: owner.ownerUserId ?? undefined,
    ownerName: owner.ownerName,
    contactName: normalizeOptionalText(args.contactName),
    linkedEntityType,
    linkedEntityId,
    linkedEntityLabel:
      normalizeOptionalText(args.linkedEntityLabel) ||
      (linkedEntityType === "internal" ? "Internal" : existing.linkedEntityLabel),
    isRecurring: normalizeOptionalBoolean(args.isRecurring),
    recurrenceRule: normalizeOptionalText(args.recurrenceRule),
    completedAt: status === "Done" ? existing.completedAt || new Date().toISOString() : "",
    updatedAt: new Date().toISOString(),
    updatedByUserId: actor._id,
  });

  await archiveCompletedTask(ctx, actor, existing, status, new Date().toISOString());

  await appendTaskAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "task.updated",
    taskId: args.taskId,
    detail: `Updated task ${args.title.trim()}.`,
    data: {
      previousStatus: existing.status,
      nextStatus: status,
      previousOwnerName: existing.ownerName,
      nextOwnerName: owner.ownerName,
    },
  });

  return { taskId: args.taskId };
}

export const updateTaskStatusAndPriority = mutation({
  args: {
    taskId: v.id("crm_tasks"),
    status: v.string(),
    priority: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const existing = await ctx.db.get(args.taskId);
    if (!existing) {
      throw new ConvexError("Task not found.");
    }
    assertTaskNotArchived(existing);

    const status = requireTaskStatus(args.status);
    const priority = requireTaskPriority(args.priority);
    const updatedAt = new Date().toISOString();
    await ctx.db.patch(args.taskId, {
      status,
      priority,
      completedAt: completionTimestampForStatus(status, existing.completedAt, updatedAt),
      updatedAt,
      updatedByUserId: actor._id,
    });
    await archiveCompletedTask(ctx, actor, existing, status, updatedAt);

    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.updated",
      taskId: args.taskId,
      detail: `Updated task ${existing.title}.`,
      data: {
        previousStatus: existing.status,
        nextStatus: status,
        previousPriority: existing.priority,
        nextPriority: priority,
      },
    });

    return { taskId: args.taskId };
  },
});

export const addTaskNote = mutation({
  args: {
    taskId: v.id("crm_tasks"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const task = await ctx.db.get(args.taskId);
    if (!task) {
      throw new ConvexError("Task not found.");
    }
    assertTaskNotArchived(task);

    const note = validateTaskNote(args.body);
    if (note.error) {
      throw new ConvexError(note.error);
    }
    const body = note.body;

    const createdAt = new Date().toISOString();
    const noteId = await ctx.db.insert("crm_task_notes", {
      taskId: args.taskId,
      authorUserId: actor._id,
      authorName: actor.fullName,
      body,
      createdAt,
    });

    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.note_added",
      taskId: args.taskId,
      detail: `Added a note to task ${task.title}.`,
      data: { noteId },
    });

    return { noteId, createdAt };
  },
});

export const completeTask = mutation({
  args: {
    taskId: v.id("crm_tasks"),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const existing = await ctx.db.get(args.taskId);
    if (!existing) {
      throw new ConvexError("Task not found.");
    }
    assertTaskNotArchived(existing);

    const completedAt = new Date().toISOString();
    await ctx.db.patch(args.taskId, {
      status: "Done",
      completedAt,
      updatedAt: completedAt,
      updatedByUserId: actor._id,
    });
    await archiveCompletedTask(ctx, actor, existing, "Done", completedAt);

    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.completed",
      taskId: args.taskId,
      detail: `Completed task ${existing.title}.`,
      data: {
        linkedEntityType: existing.linkedEntityType,
        linkedEntityId: existing.linkedEntityId || null,
      },
    });

    return { taskId: args.taskId };
  },
});

type TaskStateChange = { status?: TaskStatus; priority?: TaskPriority; dueDate?: string };

// Shared status/priority/due-date rules for every bulk task state change: Done/reopen completion
// semantics, `task.completed` when newly Done, otherwise `task.updated`. Callers skip archived tasks.
async function applyTaskStateChange(
  ctx: MutationCtx,
  actor: Doc<"users">,
  existing: Doc<"crm_tasks">,
  change: TaskStateChange,
  updatedAt: string,
  auditData: Record<string, unknown> = {},
): Promise<"unchanged" | "changed" | "completed"> {
  const nextStatus = change.status ?? existing.status;
  const nextPriority = change.priority ?? existing.priority;
  const nextDueDate = change.dueDate ?? existing.dueDate;
  if (
    nextStatus === existing.status &&
    nextPriority === existing.priority &&
    nextDueDate === existing.dueDate
  ) {
    return "unchanged";
  }

  await ctx.db.patch(existing._id, {
    status: nextStatus,
    priority: nextPriority,
    dueDate: nextDueDate,
    ...(await rescheduledReminderPatch(ctx, existing, nextDueDate)),
    completedAt: completionTimestampForStatus(nextStatus, existing.completedAt, updatedAt),
    updatedAt,
    updatedByUserId: actor._id,
  });
  await archiveCompletedTask(ctx, actor, existing, nextStatus, updatedAt);

  const completed = nextStatus === "Done" && existing.status !== "Done";
  await appendTaskAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: completed ? "task.completed" : "task.updated",
    taskId: existing._id,
    detail: `${completed ? "Completed" : "Updated"} task ${existing.title}.`,
    data: {
      bulk: true,
      ...auditData,
      previousStatus: existing.status,
      nextStatus,
      previousPriority: existing.priority,
      nextPriority,
      previousDueDate: existing.dueDate,
      nextDueDate,
    },
  });
  return completed ? "completed" : "changed";
}

export const updateTasksState = mutation({
  args: {
    taskIds: v.array(v.id("crm_tasks")),
    status: v.optional(v.string()),
    priority: v.optional(v.string()),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const batch = uniqueTaskBatch(args.taskIds, "Select at least one task to update.");
    if (batch.error) {
      throw new ConvexError(batch.error);
    }
    if (args.status === undefined && args.priority === undefined && args.dueDate === undefined) {
      throw new ConvexError("Choose a status, priority, or due date to apply.");
    }
    const dueDate = args.dueDate?.trim();
    if (dueDate !== undefined && !isValidTaskDueDate(dueDate)) {
      throw new ConvexError("Choose a valid due date.");
    }

    const status = args.status === undefined ? undefined : requireTaskStatus(args.status);
    const priority = args.priority === undefined ? undefined : requireTaskPriority(args.priority);
    const tasks = await Promise.all(batch.ids.map((taskId) => ctx.db.get(taskId)));
    const updatedAt = new Date().toISOString();
    let changed = 0;
    let unchanged = 0;
    const completedTaskIds: Id<"crm_tasks">[] = [];

    for (const existing of tasks) {
      if (!existing) continue;
      if (isRecordArchived(existing)) {
        unchanged += 1;
        continue;
      }
      const outcome = await applyTaskStateChange(
        ctx,
        actor,
        existing,
        { status, priority, dueDate },
        updatedAt,
      );
      if (outcome === "unchanged") {
        unchanged += 1;
        continue;
      }
      if (outcome === "completed") {
        completedTaskIds.push(existing._id);
      }
      changed += 1;
    }

    return { changed, unchanged, completedTaskIds };
  },
});

// Applies one validated bulk field update to the given tasks (archived/missing tasks skipped).
// Status and priority reuse the `updateTasksState` rules through `applyTaskStateChange`.
async function applyTaskFieldUpdate(
  ctx: MutationCtx,
  actor: Doc<"users">,
  taskIds: readonly Id<"crm_tasks">[],
  update: NormalizedTaskBulkUpdate,
  updatedAt: string,
  completedTaskIds: Set<Id<"crm_tasks">>,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let owner: { ownerUserId: Id<"users"> | undefined; ownerName: string } | null = null;
  if (update.field === "owner") {
    const ownerUserId = ctx.db.normalizeId("users", update.value);
    if (!ownerUserId) throw new ConvexError("Choose an owner from the list of CRM users.");
    owner = await resolveOwnerSelection(ctx, { ownerUserId, actor });
  }

  for (const taskId of taskIds) {
    const task = await ctx.db.get(taskId);
    if (!task || isRecordArchived(task)) {
      outcomes.mark(taskId, "skipped");
      continue;
    }
    if (update.field === "status" || update.field === "priority") {
      const change: TaskStateChange =
        update.field === "status"
          ? { status: requireTaskStatus(update.value) }
          : { priority: requireTaskPriority(update.value) };
      const outcome = await applyTaskStateChange(ctx, actor, task, change, updatedAt, {
        field: update.field,
        source: "tasks-bulk-update",
      });
      if (outcome === "completed") completedTaskIds.add(task._id);
      outcomes.mark(task._id, outcome === "unchanged" ? "unchanged" : "changed");
      continue;
    }
    let patch: Partial<Doc<"crm_tasks">>;
    let previous: string;
    let next: string;
    if (owner) {
      if (task.ownerUserId === owner.ownerUserId && task.ownerName === owner.ownerName) {
        outcomes.mark(task._id, "unchanged");
        continue;
      }
      patch = { ownerUserId: owner.ownerUserId, ownerName: owner.ownerName };
      previous = task.ownerName;
      next = owner.ownerName;
    } else if (update.field === "type") {
      if (task.type === update.value) {
        outcomes.mark(task._id, "unchanged");
        continue;
      }
      patch = { type: update.value as TaskType };
      previous = task.type;
      next = update.value;
    } else {
      if (task.dueDate === update.value) {
        outcomes.mark(task._id, "unchanged");
        continue;
      }
      patch = { dueDate: update.value, ...(await rescheduledReminderPatch(ctx, task, update.value)) };
      previous = task.dueDate;
      next = update.value;
    }
    await ctx.db.patch(task._id, { ...patch, updatedAt, updatedByUserId: actor._id });
    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.updated",
      taskId: task._id,
      detail: `Updated ${update.field} on task ${task.title}.`,
      data: { bulk: true, field: update.field, previous, next },
    });
    outcomes.mark(task._id, "changed");
  }
  return outcomes;
}

// Bulk update: one or more of Owner, Type, Due date, Status, Priority applied to up to 100 tasks
// in one transaction (Task edit permission, archived skipped). Returns newly completed task ids
// so the client can offer follow-ups, like the quick status actions.
export const bulkUpdateTaskFields = mutation({
  args: {
    taskIds: v.array(v.id("crm_tasks")),
    updates: bulkFieldUpdatesValidator,
  },
  handler: async (ctx, args): Promise<BulkUpdateResult & { completedTaskIds: Id<"crm_tasks">[] }> => {
    const actor = await requireTaskEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.taskIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const updates = requested.updates.map((item): NormalizedTaskBulkUpdate => {
      const normalized = validateTaskBulkUpdate(item.field, item.value);
      if (!normalized.ok) throw new ConvexError(normalized.error);
      return { field: normalized.field, value: normalized.value };
    });

    const updatedAt = new Date().toISOString();
    const completedTaskIds = new Set<Id<"crm_tasks">>();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyTaskFieldUpdate(ctx, actor, batch.ids, update, updatedAt, completedTaskIds));
    }
    return { ...combineBulkOutcomes(batch.ids, outcomes), completedTaskIds: Array.from(completedTaskIds) };
  },
});

export const createFollowUpTasks = mutation({
  args: {
    sourceTaskIds: v.array(v.id("crm_tasks")),
    dueDate: v.string(),
    dueTime: v.optional(v.string()),
    reminderMinutesBefore: v.optional(v.number()),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskCreator(ctx);
    const batch = uniqueTaskBatch(args.sourceTaskIds, "Select at least one task to follow up.");
    if (batch.error) {
      throw new ConvexError(batch.error);
    }
    const due = validateFollowUpDueDate(args.dueDate);
    if (due.error) {
      throw new ConvexError(due.error);
    }
    const schedule = await resolveTaskSchedule(ctx, {
      dueDate: due.dueDate,
      dueTime: args.dueTime,
      reminderMinutesBefore: args.reminderMinutesBefore,
    });
    const customTitle = normalizeOptionalText(args.title);
    if (customTitle && batch.ids.length > 1) {
      throw new ConvexError("A custom title can only be used for a single follow-up task.");
    }

    const now = new Date().toISOString();
    const createdTaskIds: Id<"crm_tasks">[] = [];
    let skipped = 0;

    for (const sourceTaskId of batch.ids) {
      const source = await ctx.db.get(sourceTaskId);
      // Completed tasks are archived on completion, so those still get their follow-up.
      if (!source || (isRecordArchived(source) && source.status !== "Done")) {
        skipped += 1;
        continue;
      }

      const openFollowUp = await ctx.db
        .query("crm_tasks")
        .withIndex("by_sourceTaskId", (index) => index.eq("sourceTaskId", sourceTaskId))
        .filter((query) => query.neq(query.field("status"), "Done"))
        .first();
      if (openFollowUp) {
        skipped += 1;
        continue;
      }

      const title = customTitle || buildFollowUpTaskTitle(source.title);
      const id = await ctx.db.insert("crm_tasks", {
        title,
        description: "",
        type: "Follow-up",
        status: "To Do",
        priority: source.priority,
        dueDate: due.dueDate,
        dueTime: schedule.dueTime,
        reminderAt: schedule.reminderAt,
        reminderMinutesBefore: schedule.reminderMinutesBefore,
        ownerUserId: source.ownerUserId,
        ownerName: source.ownerName,
        contactName: source.contactName ?? "",
        linkedEntityType: source.linkedEntityType,
        linkedEntityId: source.linkedEntityId,
        linkedEntityLabel: source.linkedEntityLabel,
        isRecurring: false,
        recurrenceRule: "",
        completedAt: "",
        sourceTaskId,
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      await appendTaskAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "task.created",
        taskId: id,
        detail: `Created follow-up task ${title}.`,
        data: {
          sourceTaskId,
          linkedEntityType: source.linkedEntityType,
          linkedEntityId: source.linkedEntityId || null,
          ownerName: source.ownerName,
        },
      });
      createdTaskIds.push(id);
    }

    return { created: createdTaskIds.length, skipped, createdTaskIds };
  },
});

/** A tag from the shared tag list (stored with the option's spelling); blank means no tag. */
async function normalizeTaskTag(ctx: MutationCtx, value: string | undefined, previous?: string) {
  const listed = normalizeListedOption(value, await loadOptions(ctx, "tag"), previous, "Choose a tag from the list.");
  if (!listed.ok) throw new ConvexError(listed.error);
  return listed.value;
}

/** Sets or clears a task's tag from the task drawer. */
export const setTaskTag = mutation({
  args: { taskId: v.id("crm_tasks"), tag: v.string() },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const task = await ctx.db.get(args.taskId);
    if (!task) throw new ConvexError("Task not found.");
    assertTaskNotArchived(task);
    const tag = await normalizeTaskTag(ctx, args.tag, task.tag);
    if ((task.tag || undefined) === tag) return { changed: false };
    const now = new Date().toISOString();
    await ctx.db.patch(task._id, { tag, updatedAt: now, updatedByUserId: actor._id });
    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.updated",
      taskId: task._id,
      detail: `Updated the tag on task ${task.title}.`,
      data: { changedFields: ["tag"] },
    });
    return { changed: true };
  },
});

/**
 * Leads > Bulk update > Create follow-up task: one Follow-up task per selected Lead, owned by the
 * creator and linked to the Lead. Leads that already have an open follow-up, archived leads, and
 * missing leads are skipped and counted.
 */
export const createLeadFollowUpTasks = mutation({
  args: {
    leadIds: v.array(v.id("crm_leads")),
    dueDate: v.string(),
    title: v.optional(v.string()),
    priority: v.optional(v.string()),
    // Optional tag from the shared tag list for the whole batch, to filter these tasks later.
    tag: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskCreator(ctx);
    if (!canViewLeads(actor.profileKey)) {
      throw new ConvexError("You do not have permission to view leads.");
    }
    const batch = uniqueTaskBatch(args.leadIds, "Select at least one lead to follow up.");
    if (batch.error) throw new ConvexError(batch.error);
    const dueDate = args.dueDate.trim();
    if (!isValidTaskDueDate(dueDate)) throw new ConvexError("Choose a valid follow-up due date.");
    const priority = normalizeTaskPriority(args.priority);
    const customTitle = normalizeOptionalText(args.title);
    const tag = await normalizeTaskTag(ctx, args.tag);

    const now = new Date().toISOString();
    const createdTaskIds: Id<"crm_tasks">[] = [];
    let skippedOpenFollowUp = 0;
    let skippedArchived = 0;
    let skippedMissing = 0;

    for (const leadId of batch.ids) {
      const lead = await ctx.db.get(leadId);
      if (!lead) {
        skippedMissing += 1;
        continue;
      }
      if (isRecordArchived(lead)) {
        skippedArchived += 1;
        continue;
      }
      const linkedTasks = await ctx.db
        .query("crm_tasks")
        .withIndex("by_linkedEntity", (index) =>
          index.eq("linkedEntityType", "lead").eq("linkedEntityId", String(lead._id)),
        )
        .collect();
      if (linkedTasks.some(isOpenFollowUpTask)) {
        skippedOpenFollowUp += 1;
        continue;
      }

      const fields = leadFollowUpTaskFields(lead, customTitle);
      const id = await ctx.db.insert("crm_tasks", {
        title: fields.title,
        description: "",
        type: "Follow-up",
        status: "To Do",
        priority,
        dueDate,
        reminderAt: "",
        ownerUserId: actor._id,
        ownerName: actor.fullName,
        contactName: fields.contactName,
        linkedEntityType: "lead",
        linkedEntityId: String(lead._id),
        linkedEntityLabel: fields.linkedEntityLabel,
        ...(tag ? { tag } : {}),
        isRecurring: false,
        recurrenceRule: "",
        completedAt: "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      await appendAdminAuditEvent(ctx, {
        occurredAt: now,
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "task.created",
        aggregateType: "task",
        aggregateId: id,
        detail: `Created follow-up task ${fields.title}.`,
        data: { linkedEntityType: "lead", linkedEntityId: String(lead._id), ownerName: actor.fullName, dueDate, tag: tag ?? null },
        metadata: { source: "lead-bulk-follow-up" },
      });
      createdTaskIds.push(id);
    }

    return {
      created: createdTaskIds.length,
      skippedOpenFollowUp,
      skippedArchived,
      skippedMissing,
      createdTaskIds,
    };
  },
});

export const setTasksArchived = mutation({
  args: {
    taskIds: v.array(v.id("crm_tasks")),
    archived: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    const batch = uniqueArchiveBatch(args.taskIds);
    if (batch.error) {
      throw new ConvexError(batch.error);
    }

    const actorAccess = taskAccessActor(actor);
    const tasks = (await Promise.all(batch.ids.map((taskId) => ctx.db.get(taskId)))).filter(
      (task): task is Doc<"crm_tasks"> => task !== null,
    );
    const blocked = tasks.filter(
      (task) => !canActorArchiveRecord(actor.profileKey, isTaskOwnedByActor(actorAccess, task)),
    );
    if (blocked.length) {
      throw new ConvexError(
        ownershipRefusalMessage({
          noun: { singular: "task", plural: "tasks" },
          archived: args.archived,
          selectedCount: tasks.length,
          blocked: blocked.map((task) => ({ label: task.title, owner: task.ownerName })),
        }),
      );
    }

    const now = new Date().toISOString();
    let affected = 0;
    let unchanged = 0;
    for (const task of tasks) {
      if (isRecordArchived(task) === args.archived) {
        unchanged += 1;
        continue;
      }
      await ctx.db.patch(task._id, archivePatch(args.archived, actor._id, now));
      await appendTaskAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: args.archived ? "task.archived" : "task.restored",
        taskId: task._id,
        detail: `${args.archived ? "Archived" : "Restored"} task ${task.title}.`,
        data: { bulk: batch.ids.length > 1 },
      });
      affected += 1;
    }

    return { affected, unchanged, forbidden: 0 };
  },
});

export const deleteTask = mutation({
  args: {
    taskId: v.id("crm_tasks"),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskDeleter(ctx);
    const existing = await ctx.db.get(args.taskId);
    if (!existing) {
      throw new ConvexError("Task not found.");
    }
    if (!canActorDeleteTask(taskAccessActor(actor), existing)) {
      throw new ConvexError("You can only delete tasks assigned to you.");
    }

    await appendTaskAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "task.deleted",
      taskId: args.taskId,
      detail: `Deleted task ${existing.title}.`,
      data: {
        linkedEntityType: existing.linkedEntityType,
        linkedEntityId: existing.linkedEntityId || null,
      },
    });

    await deleteTaskNotes(ctx, args.taskId);
    await ctx.db.delete(args.taskId);
    return { deleted: true };
  },
});

export const deleteTasks = mutation({
  args: {
    taskIds: v.array(v.id("crm_tasks")),
  },
  handler: async (ctx, args) => {
    const actor = await requireTaskDeleter(ctx);
    const taskIds = Array.from(new Set(args.taskIds));
    if (taskIds.length === 0) {
      throw new ConvexError("Select at least one task to delete.");
    }
    if (taskIds.length > 100) {
      throw new ConvexError("Task delete batches are limited to 100 records.");
    }

    const tasks = await Promise.all(taskIds.map((taskId) => ctx.db.get(taskId)));
    const actorAccess = taskAccessActor(actor);
    if (tasks.some((task) => task && !canActorDeleteTask(actorAccess, task))) {
      throw new ConvexError("You can only delete tasks assigned to you.");
    }

    let deleted = 0;
    for (const existing of tasks) {
      if (!existing) continue;
      const taskId = existing._id;

      await appendTaskAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "task.deleted",
        taskId,
        detail: `Deleted task ${existing.title}.`,
        data: {
          linkedEntityType: existing.linkedEntityType,
          linkedEntityId: existing.linkedEntityId || null,
        },
      });

      await deleteTaskNotes(ctx, taskId);
      await ctx.db.delete(taskId);
      deleted += 1;
    }

    return { deleted };
  },
});

/**
 * Task panel "Save schedule": due date, optional due time and reminder preset. The reminder instant is
 * recomputed in the workspace time zone and a changed reminder is emailed again.
 */
export const updateTaskScheduleArgs = {
  taskId: v.id("crm_tasks"),
  dueDate: v.string(),
  dueTime: v.optional(v.string()),
  reminderMinutesBefore: v.optional(v.union(v.number(), v.null())),
};
export type UpdateTaskScheduleInput = ObjectType<typeof updateTaskScheduleArgs>;

export const updateTaskSchedule = mutation({
  args: updateTaskScheduleArgs,
  handler: async (ctx, args) => {
    const actor = await requireTaskEditor(ctx);
    return updateTaskScheduleAsActor(ctx, actor, args);
  },
});

/** Change a task's due date, time and reminder as an already-authorized actor (task pop-up and AI assistant). */
export async function updateTaskScheduleAsActor(ctx: MutationCtx, actor: Doc<"users">, args: UpdateTaskScheduleInput) {
  const task = await ctx.db.get(args.taskId);
  if (!task) throw new ConvexError("Task not found.");
  assertTaskNotArchived(task);
  const schedule = await resolveTaskSchedule(ctx, {
    dueDate: args.dueDate,
    dueTime: args.dueTime,
    reminderMinutesBefore: args.reminderMinutesBefore,
  });
  const changedFields = [
    task.dueDate !== schedule.dueDate ? "dueDate" : null,
    (task.dueTime ?? undefined) !== schedule.dueTime ? "dueTime" : null,
    task.reminderAt !== schedule.reminderAt || task.reminderMinutesBefore !== schedule.reminderMinutesBefore
      ? "reminder"
      : null,
  ].filter((field): field is string => field !== null);
  if (!changedFields.length) return { changed: false };
  const now = new Date().toISOString();
  await ctx.db.patch(task._id, {
    dueDate: schedule.dueDate,
    dueTime: schedule.dueTime,
    reminderAt: schedule.reminderAt,
    reminderMinutesBefore: schedule.reminderMinutesBefore,
    ...(task.reminderAt !== schedule.reminderAt ? { reminderEmailSentFor: undefined } : {}),
    updatedAt: now,
    updatedByUserId: actor._id,
  });
  await appendTaskAudit(ctx, {
    actorUserId: actor._id,
    actorDisplayName: actor.fullName,
    eventType: "task.updated",
    taskId: task._id,
    detail: `Updated the schedule on task ${task.title}.`,
    data: { changedFields },
  });
  return { changed: true };
}

/**
 * Reminders for the signed-in user's own open tasks around `from` (the client's clock rounded to
 * 5 minutes, so the cached query window moves): fired up to 2 hours ago or due in the next 25 hours.
 * Feeds the app-shell pop-ups and bell; users without Tasks access get none.
 */
export const listMyTaskReminders = query({
  args: { from: v.optional(v.string()) },
  handler: async (ctx, args) => {
    let viewer: Doc<"users">;
    try {
      viewer = await requireTaskViewer(ctx);
    } catch {
      return [];
    }
    const fromMs = Date.parse(args.from ?? "") || Date.now();
    const lower = new Date(fromMs - TASK_REMINDER_WINDOW_MS).toISOString();
    const upper = new Date(fromMs + 25 * 60 * 60 * 1000).toISOString();
    const viewerAccess = taskAccessActor(viewer);
    const tasks = await ctx.db
      .query("crm_tasks")
      .withIndex("by_reminderAt", (index) => index.gte("reminderAt", lower).lte("reminderAt", upper))
      .take(500);
    return tasks
      .filter((task) => task.status !== "Done" && !task.archivedAt && isTaskOwnedByActor(viewerAccess, task))
      .map((task) => ({
        id: task._id,
        title: task.title,
        type: task.type,
        contactName: task.contactName || null,
        linkedEntityLabel: task.linkedEntityType === "internal" ? null : task.linkedEntityLabel,
        dueDate: task.dueDate,
        dueTime: task.dueTime ?? null,
        reminderAt: task.reminderAt,
        reminderMinutesBefore: task.reminderMinutesBefore ?? null,
      }))
      .sort((left, right) => left.reminderAt.localeCompare(right.reminderAt));
  },
});

