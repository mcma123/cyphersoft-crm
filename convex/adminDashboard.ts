import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { canonicalDealStage } from "./forecastShared";

const profileLabels = {
  sales_only: "Sales Only",
  sales_plus_development: "Sales + Development",
  product_stock_manager: "Product / Stock Manager",
  sales_manager: "Sales Manager",
  admin: "Admin",
} as const;

type LiveUser = Doc<"users">;

function initialsFromName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function normalizeIdentity(value: string) {
  return value.trim().toLowerCase();
}

function firstToken(value: string) {
  return value.trim().split(/\s+/)[0] ?? value.trim();
}

function matchesUser(user: LiveUser, ownerName?: string, ownerUserId?: string) {
  if (!ownerName && !ownerUserId) {
    return false;
  }

  if (ownerUserId) {
    return ownerUserId === user._id;
  }

  const userKeys = new Set([
    normalizeIdentity(user.fullName),
    normalizeIdentity(firstToken(user.fullName)),
    normalizeIdentity(user.username),
  ]);

  return ownerName ? userKeys.has(normalizeIdentity(ownerName)) : false;
}

function isOpenDeal(deal: Doc<"crm_deals">) {
  return deal.status !== "Closed Won" && deal.status !== "Closed Lost";
}

function isOverdueTask(task: Doc<"crm_tasks">, today: string) {
  if (!task.dueDate || task.status === "Done") {
    return false;
  }

  return task.dueDate < today || task.status === "Overdue";
}

async function requireAdminViewer(ctx: QueryCtx) {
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

function buildWorkload(
  users: LiveUser[],
  leads: Doc<"crm_leads">[],
  deals: Doc<"crm_deals">[],
  tasks: Doc<"crm_tasks">[],
) {
  return users
    .filter((user) => user.status === "active")
    .map((user) => {
      const userLeads = leads.filter((lead) => matchesUser(user, lead.ownerName, lead.ownerUserId));
      const userDeals = deals.filter((deal) => matchesUser(user, deal.ownerName));
      const userTasks = tasks.filter((task) => matchesUser(user, task.ownerName, task.ownerUserId));

      return {
        rowKey: `live:${user._id}`,
        userId: user._id,
        displayName: user.fullName,
        initials: user.initials,
        profileLabel: profileLabels[user.profileKey],
        status: user.status,
        leadsCount: userLeads.length,
        dealsCount: userDeals.length,
        tasksCount: userTasks.length,
        pipelineValue: userDeals.filter(isOpenDeal).reduce((sum, deal) => sum + deal.value, 0),
        source: "convex" as const,
      };
    })
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
}

function buildPipelineSummary(deals: Doc<"crm_deals">[]) {
  const openDeals = deals.filter(isOpenDeal);
  const byStageMap = new Map<string, { stage: string; dealsCount: number; totalValue: number }>();

  for (const deal of openDeals) {
    const stage = canonicalDealStage(deal.stage, deal.status);
    const existing = byStageMap.get(stage) ?? {
      stage,
      dealsCount: 0,
      totalValue: 0,
    };
    existing.dealsCount += 1;
    existing.totalValue += deal.value;
    byStageMap.set(stage, existing);
  }

  return {
    totalValue: openDeals.reduce((sum, deal) => sum + deal.value, 0),
    byStage: [...byStageMap.values()].sort((left, right) => right.totalValue - left.totalValue),
  };
}

function buildRecentActivity(events: Doc<"audit_events">[]) {
  return events.map((event) => ({
    id: event._id,
    actorUserId: event.actorUserId ?? null,
    actorDisplayName: event.actorDisplayName,
    actorInitials: initialsFromName(event.actorDisplayName),
    action: event.detail,
    target: "",
    timeLabel: new Date(event.occurredAt).toLocaleString(),
    source: "convex" as const,
  }));
}

export const getTeamMemberCounts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const users = await ctx.db.query("users").collect();

    return {
      totalUsers: users.length,
      activeUsers: users.filter((user) => user.status === "active").length,
      adminUsers: users.filter((user) => user.profileKey === "admin" && user.status === "active")
        .length,
      dashboardMemberCount: users.filter((user) => user.status === "active").length,
    };
  },
});

export const getActiveDealsSummary = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const deals = await ctx.db.query("crm_deals").collect();

    return {
      totalDeals: deals.length,
      wonDeals: deals.filter((deal) => deal.status === "Closed Won").length,
      openDeals: deals.filter(isOpenDeal).length,
    };
  },
});

export const getPipelineSummary = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const deals = await ctx.db.query("crm_deals").collect();
    return buildPipelineSummary(deals);
  },
});

export const getOverdueTaskSummary = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const tasks = await ctx.db.query("crm_tasks").collect();
    const today = new Date().toISOString().slice(0, 10);

    return {
      overdueTasks: tasks.filter((task) => isOverdueTask(task, today)).length,
      totalTasks: tasks.length,
    };
  },
});

export const getPerUserWorkload = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const [users, leads, deals, tasks] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_tasks").collect(),
    ]);

    return buildWorkload(users, leads, deals, tasks);
  },
});

export const listRecentActivity = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);
    const events = await ctx.db
      .query("audit_events")
      .withIndex("by_occurredAt")
      .order("desc")
      .take(Math.max(1, Math.min(args.limit ?? 10, 50)));

    return buildRecentActivity(events);
  },
});

export const getDashboardOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const today = new Date().toISOString().slice(0, 10);

    const [users, leads, deals, tasks, events] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("crm_leads").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_tasks").collect(),
      ctx.db.query("audit_events").withIndex("by_occurredAt").order("desc").take(10),
    ]);

    const workload = buildWorkload(users, leads, deals, tasks);

    return {
      teamMemberCounts: {
        totalUsers: users.length,
        activeUsers: users.filter((user) => user.status === "active").length,
        adminUsers: users.filter((user) => user.profileKey === "admin" && user.status === "active")
          .length,
        dashboardMemberCount: workload.length,
      },
      activeDealsSummary: {
        totalDeals: deals.length,
        wonDeals: deals.filter((deal) => deal.status === "Closed Won").length,
        openDeals: deals.filter(isOpenDeal).length,
      },
      pipelineSummary: buildPipelineSummary(deals),
      overdueTaskSummary: {
        overdueTasks: tasks.filter((task) => isOverdueTask(task, today)).length,
        totalTasks: tasks.length,
      },
      perUserWorkload: workload,
      recentActivity: buildRecentActivity(events),
      dataSource: {
        users: "convex",
        workload: "convex",
        recentActivity: "convex",
      },
    };
  },
});
