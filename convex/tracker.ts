import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getWorkspaceTimeZone } from "./demoScheduling";
import {
  canEditTracker,
  canOwnTracker,
  canViewTracker,
  cleanHistoryEntries,
  historyEntryFor,
  summarizeTracker,
  trackerHistoryLabel,
} from "./tracker.lib";

type Viewer = Doc<"users">;
type TrackerTask = Doc<"tracker_tasks">;

const MAX_TASK_LENGTH = 1_000;
const MAX_SHORT_TEXT_LENGTH = 120;
const MAX_NOTE_LENGTH = 5_000;
const MAX_TASKS = 500;
const MAX_HISTORY_ENTRIES = 200;

const statusValidator = v.union(
  v.literal("not_started"),
  v.literal("in_progress"),
  v.literal("waiting"),
  v.literal("on_hold"),
  v.literal("completed"),
);
const priorityValidator = v.union(v.literal("high"), v.literal("normal"), v.literal("low"));
const historyEntryValidator = v.object({ label: v.string(), text: v.string(), createdAt: v.string() });

const taskFieldsValidator = {
  task: v.optional(v.string()),
  priority: v.optional(priorityValidator),
  status: v.optional(statusValidator),
  due: v.optional(v.string()),
  nextStep: v.optional(v.string()),
};

const importedTaskValidator = v.object({
  ...taskFieldsValidator,
  history: v.optional(v.array(historyEntryValidator)),
});

async function requireActiveViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const viewer = await ctx.db.get(userId);
  if (!viewer) {
    throw new ConvexError("Authenticated user not found.");
  }
  if (viewer.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  return viewer;
}

function accessViewer(viewer: Viewer) {
  return { id: String(viewer._id), profileKey: viewer.profileKey, status: viewer.status };
}

/**
 * The editor of a Tracker: its owning sales manager, or an admin editing a sales manager's Tracker.
 * `ownerUserId` defaults to the viewer's own Tracker.
 */
async function requireTrackerEditor(ctx: MutationCtx, ownerUserId?: Id<"users">) {
  const viewer = await requireActiveViewer(ctx);
  const targetId = ownerUserId ?? viewer._id;
  const denied = () =>
    new ConvexError(
      viewer.profileKey === "admin"
        ? "Choose an active sales manager's Tracker to edit."
        : "Only sales managers can edit their Tracker.",
    );
  if (!canEditTracker(accessViewer(viewer), String(targetId))) {
    throw denied();
  }
  const owner = targetId === viewer._id ? viewer : await ctx.db.get(targetId);
  if (!owner || !canOwnTracker(accessViewer(owner))) {
    throw denied();
  }
  return { viewer, owner };
}

/** A task the viewer may edit (their own, or any sales manager's for an admin), with its owner. */
async function requireEditableTask(ctx: MutationCtx, taskId: Id<"tracker_tasks">) {
  const task = await ctx.db.get(taskId);
  if (!task) {
    throw new ConvexError("Tracker task not found.");
  }
  const { viewer, owner } = await requireTrackerEditor(ctx, task.ownerUserId);
  return { viewer, owner, task };
}

/** The editor's name for history labels when someone other than the owner (an admin) writes a line. */
function editorNameFor(viewer: Viewer, owner: Viewer) {
  return viewer._id === owner._id ? null : viewer.fullName;
}

function limitText(value: string, maxLength: number, field: string) {
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new ConvexError(`${field} must be ${maxLength.toLocaleString()} characters or fewer.`);
  }
  return normalized;
}

type TaskFields = {
  task?: string;
  priority?: TrackerTask["priority"];
  status?: TrackerTask["status"];
  due?: string;
  nextStep?: string;
};

function normalizeFields(fields: TaskFields) {
  const patch: TaskFields = {};
  if (fields.task !== undefined) patch.task = limitText(fields.task, MAX_TASK_LENGTH, "Task");
  if (fields.priority !== undefined) patch.priority = fields.priority;
  if (fields.status !== undefined) patch.status = fields.status;
  if (fields.due !== undefined) patch.due = limitText(fields.due, MAX_SHORT_TEXT_LENGTH, "Due date / day");
  if (fields.nextStep !== undefined) patch.nextStep = limitText(fields.nextStep, MAX_NOTE_LENGTH, "Next step");
  return patch;
}

/** "03 Nov" in the workspace time zone: the label of a history line written today. */
async function todayLabel(ctx: MutationCtx) {
  const timeZone = await getWorkspaceTimeZone(ctx);
  return new Intl.DateTimeFormat("en-ZA", { timeZone, day: "2-digit", month: "short" }).format(new Date());
}

async function loadTasks(ctx: QueryCtx | MutationCtx, ownerUserId: Id<"users">) {
  return await ctx.db
    .query("tracker_tasks")
    .withIndex("by_owner_position", (q) => q.eq("ownerUserId", ownerUserId))
    .collect();
}

function newTask(owner: Viewer, viewer: Viewer, position: number, now: string) {
  return {
    ownerUserId: owner._id,
    position,
    task: "",
    priority: "normal" as const,
    status: "not_started" as const,
    due: "",
    nextStep: "",
    history: [],
    createdAt: now,
    updatedAt: now,
    createdByUserId: viewer._id,
    updatedByUserId: viewer._id,
  };
}

function mapTask(task: TrackerTask, editorNames: Map<string, string>) {
  // Set when someone other than the owner (an admin) made the latest change, so the owner sees it.
  const editedByOther = task.updatedByUserId !== task.ownerUserId;
  return {
    id: task._id,
    position: task.position,
    task: task.task,
    priority: task.priority,
    status: task.status,
    due: task.due,
    nextStep: task.nextStep,
    history: task.history,
    updatedAt: task.updatedAt,
    updatedByName: editedByOther ? (editorNames.get(String(task.updatedByUserId)) ?? "Someone else") : null,
  };
}

async function loadEditorNames(ctx: QueryCtx, tasks: TrackerTask[]) {
  const ids = [
    ...new Set(tasks.filter((task) => task.updatedByUserId !== task.ownerUserId).map((task) => task.updatedByUserId)),
  ];
  const users = await Promise.all(ids.map((id) => ctx.db.get(id)));
  return new Map(users.flatMap((user) => (user ? [[String(user._id), user.fullName] as const] : [])));
}

async function listTrackerOwners(ctx: QueryCtx) {
  const managers = await ctx.db
    .query("users")
    .withIndex("by_profileKey", (q) => q.eq("profileKey", "sales_manager"))
    .collect();
  return managers
    .filter((user) => user.status === "active")
    .map((user) => ({ id: user._id, fullName: user.fullName }))
    .sort((left, right) => left.fullName.localeCompare(right.fullName));
}

export const getTracker = query({
  args: { ownerUserId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const viewer = await requireActiveViewer(ctx);
    const isAdmin = viewer.profileKey === "admin";
    const owners = isAdmin ? await listTrackerOwners(ctx) : [];
    const ownerUserId =
      args.ownerUserId ??
      (canOwnTracker(accessViewer(viewer)) ? viewer._id : (owners[0]?.id ?? null));

    if (!ownerUserId) {
      return { isAdmin, owners, owner: null, tasks: [], summary: summarizeTracker([]), canEdit: false };
    }
    if (!canViewTracker(accessViewer(viewer), String(ownerUserId))) {
      throw new ConvexError("You can view only your own Tracker.");
    }
    const owner = await ctx.db.get(ownerUserId);
    if (!owner) {
      throw new ConvexError("Tracker owner not found.");
    }

    const tasks = await loadTasks(ctx, ownerUserId);
    const editorNames = await loadEditorNames(ctx, tasks);
    return {
      isAdmin,
      owners,
      owner: { id: owner._id, fullName: owner.fullName },
      tasks: tasks.map((task) => mapTask(task, editorNames)),
      summary: summarizeTracker(tasks),
      canEdit: canEditTracker(accessViewer(viewer), String(ownerUserId)) && canOwnTracker(accessViewer(owner)),
    };
  },
});

export const addTask = mutation({
  args: { ownerUserId: v.optional(v.id("users")), ...taskFieldsValidator },
  handler: async (ctx, { ownerUserId, ...fields }) => {
    const { viewer, owner } = await requireTrackerEditor(ctx, ownerUserId);
    const tasks = await loadTasks(ctx, owner._id);
    if (tasks.length >= MAX_TASKS) {
      throw new ConvexError(`The Tracker can hold at most ${MAX_TASKS} tasks.`);
    }
    const position = tasks.reduce((max, task) => Math.max(max, task.position), 0) + 1;
    const now = new Date().toISOString();
    const normalized = normalizeFields(fields);
    const label = trackerHistoryLabel(await todayLabel(ctx), editorNameFor(viewer, owner));
    const entry = normalized.nextStep ? historyEntryFor(normalized.nextStep, "", label, now) : null;
    return await ctx.db.insert("tracker_tasks", {
      ...newTask(owner, viewer, position, now),
      ...normalized,
      history: entry ? [entry] : [],
    });
  },
});

/** Partial edit; a changed Next Step is also added to Notes / History with today's date. */
export const updateTask = mutation({
  args: { taskId: v.id("tracker_tasks"), ...taskFieldsValidator },
  handler: async (ctx, { taskId, ...fields }) => {
    const { viewer, owner, task } = await requireEditableTask(ctx, taskId);
    const patch = normalizeFields(fields);
    const now = new Date().toISOString();
    const entry =
      patch.nextStep !== undefined
        ? historyEntryFor(
            patch.nextStep,
            task.nextStep,
            trackerHistoryLabel(await todayLabel(ctx), editorNameFor(viewer, owner)),
            now,
          )
        : null;
    await ctx.db.patch(task._id, {
      ...patch,
      ...(entry ? { history: [...task.history, entry].slice(-MAX_HISTORY_ENTRIES) } : {}),
      updatedAt: now,
      updatedByUserId: viewer._id,
    });
  },
});

/** Replaces a task's Notes / History with the owner's edited lines (fix, reword or remove entries). */
export const updateHistory = mutation({
  args: {
    taskId: v.id("tracker_tasks"),
    history: v.array(v.object({ label: v.string(), text: v.string(), createdAt: v.optional(v.string()) })),
  },
  handler: async (ctx, { taskId, history }) => {
    const { viewer, task } = await requireEditableTask(ctx, taskId);
    if (history.length > MAX_HISTORY_ENTRIES) {
      throw new ConvexError(`Notes / History can hold at most ${MAX_HISTORY_ENTRIES} lines.`);
    }
    const now = new Date().toISOString();
    const cleaned = cleanHistoryEntries(history, now).map((entry) => ({
      label: limitText(entry.label, MAX_SHORT_TEXT_LENGTH, "History label"),
      text: limitText(entry.text, MAX_NOTE_LENGTH, "History"),
      createdAt: entry.createdAt,
    }));
    await ctx.db.patch(task._id, { history: cleaned, updatedAt: now, updatedByUserId: viewer._id });
  },
});

export const deleteTask = mutation({
  args: { taskId: v.id("tracker_tasks") },
  handler: async (ctx, { taskId }) => {
    const { task } = await requireEditableTask(ctx, taskId);
    await ctx.db.delete(task._id);
  },
});

export const moveTask = mutation({
  args: { taskId: v.id("tracker_tasks"), direction: v.union(v.literal("up"), v.literal("down")) },
  handler: async (ctx, { taskId, direction }) => {
    const { viewer, task } = await requireEditableTask(ctx, taskId);
    const tasks = await loadTasks(ctx, task.ownerUserId);
    const index = tasks.findIndex((candidate) => candidate._id === taskId);
    const neighbour = tasks[direction === "up" ? index - 1 : index + 1];
    if (!neighbour) return;
    const now = new Date().toISOString();
    await ctx.db.patch(task._id, { position: neighbour.position, updatedAt: now, updatedByUserId: viewer._id });
    await ctx.db.patch(neighbour._id, { position: task.position, updatedAt: now, updatedByUserId: viewer._id });
  },
});

async function insertImportedTasks(
  ctx: MutationCtx,
  owner: Viewer,
  viewer: Viewer,
  rows: Array<TaskFields & { history?: Array<{ label: string; text: string; createdAt: string }> }>,
) {
  const existing = await loadTasks(ctx, owner._id);
  if (existing.length + rows.length > MAX_TASKS) {
    throw new ConvexError(`The Tracker can hold at most ${MAX_TASKS} tasks.`);
  }
  let position = existing.reduce((max, task) => Math.max(max, task.position), 0);
  const now = new Date().toISOString();
  let imported = 0;
  for (const row of rows) {
    const normalized = normalizeFields(row);
    if (!normalized.task) continue;
    position += 1;
    imported += 1;
    await ctx.db.insert("tracker_tasks", {
      ...newTask(owner, viewer, position, now),
      ...normalized,
      history: (row.history ?? [])
        .map((entry) => ({
          label: limitText(entry.label, MAX_SHORT_TEXT_LENGTH, "History label"),
          text: limitText(entry.text, MAX_NOTE_LENGTH, "History"),
          createdAt: entry.createdAt || now,
        }))
        .filter((entry) => entry.text)
        .slice(-MAX_HISTORY_ENTRIES),
    });
  }
  return imported;
}

/** Appends tasks read from the Easy Task Tracker spreadsheet, with their history. */
export const importTasks = mutation({
  args: { ownerUserId: v.optional(v.id("users")), tasks: v.array(importedTaskValidator) },
  handler: async (ctx, args) => {
    const { viewer, owner } = await requireTrackerEditor(ctx, args.ownerUserId);
    if (args.tasks.length === 0) {
      throw new ConvexError("The file has no tasks to import.");
    }
    return { imported: await insertImportedTasks(ctx, owner, viewer, args.tasks) };
  },
});

