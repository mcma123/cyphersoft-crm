// Task reminder emails to the task owner when the reminder fires (taskSchedule.lib.ts rules), sent by
// taskReminderEmailActions.sendDue every minute (crons.ts). `reminderEmailSentFor` on the task holds
// the reminder instant the email went out for, so changing the reminder emails again.
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { TASK_REMINDER_WINDOW_MS, taskReminderEmailDue } from "./taskSchedule.lib";

export const listDue = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const lower = new Date(args.now - TASK_REMINDER_WINDOW_MS).toISOString();
    const upper = new Date(args.now).toISOString();
    const tasks = (
      await ctx.db
        .query("crm_tasks")
        .withIndex("by_reminderAt", (index) => index.gte("reminderAt", lower).lte("reminderAt", upper))
        .take(500)
    ).filter((task) => task.ownerUserId && taskReminderEmailDue(task, args.now));
    const due = [];
    for (const task of tasks) {
      const owner = await ctx.db.get(task.ownerUserId!);
      if (!owner || owner.status !== "active") continue;
      const settings = await ctx.db
        .query("user_email_settings")
        .withIndex("by_userId", (index) => index.eq("userId", owner._id))
        .unique();
      due.push({
        taskId: task._id,
        title: task.title,
        type: task.type,
        contactName: task.contactName || null,
        relatedLabel: task.linkedEntityType === "internal" ? null : task.linkedEntityLabel || null,
        dueDate: task.dueDate,
        dueTime: task.dueTime ?? null,
        reminderAt: task.reminderAt,
        ownerUserId: owner._id,
        ownerName: owner.fullName,
        email: settings?.emailAddress ?? null,
      });
    }
    return due;
  },
});

export const markSent = internalMutation({
  args: { taskId: v.id("crm_tasks"), reminderAt: v.string() },
  handler: async (ctx, args) => {
    const task = await ctx.db.get(args.taskId);
    // A reminder changed meanwhile keeps its own (unsent) state.
    if (task && task.reminderAt === args.reminderAt) {
      await ctx.db.patch(task._id, { reminderEmailSentFor: args.reminderAt });
    }
  },
});
