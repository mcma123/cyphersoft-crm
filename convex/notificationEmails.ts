// Automated notification emails: per-user preferences, recipient lookup, the data behind the daily task
// digest and weekly pipeline, and helpers mutations use to schedule an email (sent by
// notificationEmailActions.ts, so a mutation never waits on Resend).
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { crmAppOrigin } from "./appUrl";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { dayKeyInTimeZone } from "./emailLog.lib";
import {
  automationApprovalEmail,
  automationStatusEmail,
  leadAssignedEmail,
  resolveNotificationPreferences,
  type AssignmentKind,
  type NotificationPreference,
  type PipelineStats,
} from "./notificationEmails.lib";
import { formatTaskDue } from "./taskSchedule.lib";
import {
  notificationContentValidator,
  notificationKindValidator,
  preferenceValidator,
} from "./notificationValidators";

export type NotificationArgs = {
  kind: Infer<typeof notificationKindValidator>;
  userId: Id<"users">;
  preference?: NotificationPreference;
  content: Infer<typeof notificationContentValidator>;
  sourceRef: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
};

/** Schedules one notification email (sent right after the mutation commits). */
export async function scheduleNotification(ctx: MutationCtx, args: NotificationArgs) {
  await ctx.scheduler.runAfter(0, internal.notificationEmailActions.send, {
    ...args,
    sourceRef: args.sourceRef.slice(0, 250),
  });
}

async function savedPreferences(ctx: QueryCtx, userId: Id<"users">) {
  const row = await ctx.db
    .query("user_notification_settings")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  return resolveNotificationPreferences(row?.prefs);
}

async function recipientEmail(ctx: QueryCtx, user: Doc<"users">) {
  const settings = await ctx.db
    .query("user_email_settings")
    .withIndex("by_userId", (q) => q.eq("userId", user._id))
    .unique();
  return settings?.emailAddress?.trim() || user.email?.trim() || null;
}

// ---------------------------------------------------------------------------------------------------
// Preferences (Settings > Notifications)

export const getMyNotificationSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") return null;
    return {
      prefs: await savedPreferences(ctx, userId),
      email: await recipientEmail(ctx, user),
      isAdmin: user.profileKey === "admin",
    };
  },
});

export const updateMyNotificationSettings = mutation({
  args: { preference: preferenceValidator, enabled: v.boolean() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new ConvexError("You must be signed in.");
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
    const row = await ctx.db
      .query("user_notification_settings")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    const now = new Date().toISOString();
    if (row)
      await ctx.db.patch(row._id, {
        prefs: { ...row.prefs, [args.preference]: args.enabled },
        updatedAt: now,
      });
    else
      await ctx.db.insert("user_notification_settings", {
        userId,
        prefs: { [args.preference]: args.enabled },
        updatedAt: now,
      });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------
// Internal (notificationEmailActions.ts)

export const getRecipient = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user || user.status !== "active") return null;
    return {
      userId: user._id,
      fullName: user.fullName,
      username: user.username,
      email: await recipientEmail(ctx, user),
      prefs: await savedPreferences(ctx, user._id),
    };
  },
});

/** Whether this notification already went out (a retried cron or webhook must not send it twice). */
export const wasSent = internalQuery({
  args: { sourceRef: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("crm_email_log")
      .withIndex("by_sourceRef", (q) => q.eq("sourceRef", args.sourceRef))
      .take(5);
    return rows.some((row) => row.status === "sent");
  },
});

/** Preference check for the existing reminder senders (task and meeting reminders). */
export const isEnabledFor = internalQuery({
  args: { userIds: v.array(v.id("users")), preference: preferenceValidator },
  handler: async (ctx, args) => {
    const off: Id<"users">[] = [];
    for (const userId of Array.from(new Set(args.userIds)).slice(0, 500)) {
      if (!(await savedPreferences(ctx, userId))[args.preference]) off.push(userId);
    }
    return off;
  },
});

const OPEN_TASK = (task: Doc<"crm_tasks">) => task.status !== "Done" && !task.archivedAt;

/** Each user's overdue tasks and tasks due today (workspace time zone). */
export const taskDigestData = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const timeZone = await getWorkspaceTimeZone(ctx);
    const today = dayKeyInTimeZone(args.now, timeZone);
    const tasks = await ctx.db
      .query("crm_tasks")
      .withIndex("by_dueDate", (q) => q.gte("dueDate", "2000-01-01").lte("dueDate", today))
      .order("desc")
      .take(8000);
    const origin = crmAppOrigin();
    const byOwner = new Map<Id<"users">, { overdue: DigestTaskRow[]; dueToday: DigestTaskRow[] }>();
    for (const task of tasks) {
      if (!task.ownerUserId || !OPEN_TASK(task)) continue;
      const bucket = byOwner.get(task.ownerUserId) ?? { overdue: [], dueToday: [] };
      const row: DigestTaskRow = {
        title: task.title,
        type: task.type,
        dueDate: formatTaskDue(task.dueDate),
        dueTime: task.dueTime ?? null,
        contactName: task.contactName || null,
        href: origin ? `${origin}/tasks?task=${encodeURIComponent(task._id)}` : null,
        sortKey: `${task.dueDate}T${task.dueTime ?? "99:99"}`,
      };
      (task.dueDate < today ? bucket.overdue : bucket.dueToday).push(row);
      byOwner.set(task.ownerUserId, bucket);
    }
    const result = [];
    for (const [userId, bucket] of byOwner) {
      bucket.overdue.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
      bucket.dueToday.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
      result.push({ userId, today, ...bucket });
    }
    return result;
  },
});

type DigestTaskRow = {
  title: string;
  type: string;
  dueDate: string;
  dueTime: string | null;
  contactName: string | null;
  href: string | null;
  sortKey: string;
};

const SALES_PROFILES = new Set(["sales_only", "sales_plus_development", "sales_manager", "admin"]);

function emptyStats(): PipelineStats {
  return {
    newLeads: 0,
    ownedLeads: 0,
    openDeals: 0,
    openDealValue: 0,
    dealsWon: 0,
    dealsWonValue: 0,
    dealsLost: 0,
    tasksCompleted: 0,
    tasksOverdue: 0,
    demosCompleted: 0,
    demosUpcoming: 0,
  };
}

/** Last week's numbers for every active sales user (bounded reads; deals are matched by owner name). */
export const weeklyPipelineData = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, args) => {
    const timeZone = await getWorkspaceTimeZone(ctx);
    const today = dayKeyInTimeZone(args.now, timeZone);
    const weekAgoIso = new Date(args.now - 7 * 86_400_000).toISOString();
    const weekAgoDay = dayKeyInTimeZone(args.now - 7 * 86_400_000, timeZone);
    const nextWeekDay = dayKeyInTimeZone(args.now + 7 * 86_400_000, timeZone);

    const users = (await ctx.db.query("users").take(500)).filter(
      (u) => u.status === "active" && SALES_PROFILES.has(u.profileKey),
    );
    const stats = new Map<Id<"users">, PipelineStats>(users.map((u) => [u._id, emptyStats()]));
    const byName = new Map(users.map((u) => [u.fullName, u._id]));

    for (const user of users) {
      const leads = await ctx.db
        .query("crm_leads")
        .withIndex("by_ownerUserId", (q) => q.eq("ownerUserId", user._id))
        .take(4000);
      const s = stats.get(user._id)!;
      for (const lead of leads) {
        if (lead.archivedAt) continue;
        s.ownedLeads += 1;
        if (lead.createdAt >= weekAgoIso) s.newLeads += 1;
      }
    }
    for (const status of ["On Track", "At Risk", "Blocked"] as const) {
      const deals = await ctx.db
        .query("crm_deals")
        .withIndex("by_status", (q) => q.eq("status", status))
        .take(4000);
      for (const deal of deals) {
        const s = stats.get(byName.get(deal.ownerName) as Id<"users">);
        if (!s || deal.archivedAt) continue;
        s.openDeals += 1;
        s.openDealValue += deal.value || 0;
      }
    }
    const recentDeals = await ctx.db
      .query("crm_deals")
      .withIndex("by_updatedAt", (q) => q.gte("updatedAt", weekAgoIso))
      .take(4000);
    for (const deal of recentDeals) {
      const s = stats.get(byName.get(deal.ownerName) as Id<"users">);
      if (!s || deal.archivedAt) continue;
      if (deal.status === "Closed Won") {
        s.dealsWon += 1;
        s.dealsWonValue += deal.value || 0;
      } else if (deal.status === "Closed Lost") s.dealsLost += 1;
    }
    const doneTasks = await ctx.db
      .query("crm_tasks")
      .withIndex("by_status", (q) => q.eq("status", "Done"))
      .order("desc")
      .take(8000);
    for (const task of doneTasks) {
      const s = task.ownerUserId ? stats.get(task.ownerUserId) : undefined;
      if (s && task.completedAt >= weekAgoIso) s.tasksCompleted += 1;
    }
    const dueTasks = await ctx.db
      .query("crm_tasks")
      .withIndex("by_dueDate", (q) => q.gte("dueDate", "2000-01-01").lt("dueDate", today))
      .order("desc")
      .take(8000);
    for (const task of dueTasks) {
      const s = task.ownerUserId ? stats.get(task.ownerUserId) : undefined;
      if (s && OPEN_TASK(task)) s.tasksOverdue += 1;
    }
    const demos = await ctx.db
      .query("crm_demos")
      .withIndex("by_scheduledDate", (q) =>
        q.gte("scheduledDate", weekAgoDay).lte("scheduledDate", nextWeekDay),
      )
      .take(4000);
    for (const demo of demos) {
      const s = demo.salespersonUserId ? stats.get(demo.salespersonUserId) : undefined;
      if (!s) continue;
      if (demo.status === "Completed" && demo.scheduledDate < today) s.demosCompleted += 1;
      if (demo.status === "Scheduled" && demo.scheduledDate >= today) s.demosUpcoming += 1;
    }

    return users.map((user) => ({
      userId: user._id,
      fullName: user.fullName,
      isManager: user.profileKey === "admin" || user.profileKey === "sales_manager",
      stats: stats.get(user._id)!,
    }));
  },
});

// ---------------------------------------------------------------------------------------------------
// Triggers used by other modules

/** One email to the new owner listing what was assigned (nothing when people assign to themselves). */
export async function notifyAssignment(
  ctx: MutationCtx,
  input: {
    owner: Doc<"users">;
    actor: Pick<Doc<"users">, "_id" | "fullName"> | null;
    kind: AssignmentKind;
    records: Array<{ id: string; label: string; detail?: string | null }>;
  },
) {
  if (!input.records.length || input.actor?._id === input.owner._id) return;
  const origin = crmAppOrigin();
  const paths: Record<AssignmentKind, (id: string) => string> = {
    lead: (id) => `/leads?lead=${encodeURIComponent(id)}`,
    organization: (id) => `/organizations?organization=${encodeURIComponent(id)}`,
    whatsapp: (id) => `/whatsapp?thread=${encodeURIComponent(id)}`,
  };
  const content = leadAssignedEmail({
    recipientName: input.owner.fullName,
    assignedByName: input.actor?.fullName ?? null,
    kind: input.kind,
    records: input.records.map((record) => ({
      label: record.label,
      detail: record.detail ?? null,
      href: origin ? `${origin}${paths[input.kind](record.id)}` : null,
    })),
    origin,
  });
  await scheduleNotification(ctx, {
    kind: "lead_assigned",
    userId: input.owner._id,
    preference: "leadAssigned",
    content,
    sourceRef: `assigned:${input.kind}:${input.owner._id}:${input.records
      .map((r) => r.id)
      .join(",")
      .slice(0, 120)}:${Date.now()}`,
    targetType: input.kind,
    targetId: input.records.length === 1 ? input.records[0].id : undefined,
    targetLabel:
      input.records.length === 1 ? input.records[0].label : `${input.records.length} records`,
  });
}

/** Tells every active admin and sales manager that an automation is waiting for approval. */
export async function notifyAutomationApprovers(
  ctx: MutationCtx,
  automation: Doc<"crm_automations">,
  templateTitle: string,
) {
  const origin = crmAppOrigin();
  for (const profileKey of ["admin", "sales_manager"] as const) {
    const approvers = await ctx.db
      .query("users")
      .withIndex("by_profileKey", (q) => q.eq("profileKey", profileKey))
      .take(100);
    for (const approver of approvers) {
      if (approver.status !== "active" || approver._id === automation.ownerUserId) continue;
      await scheduleNotification(ctx, {
        kind: "automation_approval",
        userId: approver._id,
        preference: "approvals",
        content: automationApprovalEmail({
          recipientName: approver.fullName,
          automationName: automation.name,
          ownerName: automation.ownerName,
          templateTitle,
          accountLabel: automation.accountLabel,
          origin,
        }),
        sourceRef: `automation-approval:${automation._id}:${approver._id}:${Date.now()}`,
        targetType: "automation",
        targetId: automation._id,
        targetLabel: automation.name,
      });
    }
  }
}

/** Tells the owner their automation was switched on or sent back (not when they did it themselves). */
export async function notifyAutomationDecision(
  ctx: MutationCtx,
  input: {
    automation: Doc<"crm_automations">;
    decision: "approved" | "sent_back";
    reviewer: Pick<Doc<"users">, "_id" | "fullName">;
    note?: string;
  },
) {
  if (input.reviewer._id === input.automation.ownerUserId) return;
  await scheduleNotification(ctx, {
    kind: "automation_status",
    userId: input.automation.ownerUserId,
    preference: "approvals",
    content: automationStatusEmail({
      recipientName: input.automation.ownerName,
      automationName: input.automation.name,
      decision: input.decision,
      reviewerName: input.reviewer.fullName,
      note: input.note,
      origin: crmAppOrigin(),
    }),
    sourceRef: `automation-${input.decision}:${input.automation._id}:${Date.now()}`,
    targetType: "automation",
    targetId: input.automation._id,
    targetLabel: input.automation.name,
  });
}
