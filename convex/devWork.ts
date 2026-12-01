import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { isDemoSeedEnabled } from "./demoData.lib";

const projectStatusValidator = v.union(
  v.literal("Planned"),
  v.literal("In Progress"),
  v.literal("Blocked"),
  v.literal("Completed"),
);

const seedProjects = [
  {
    title: "Cape Harbour Logistics - tracking portal build + testing",
    client: "Cape Harbour Logistics",
    plannedHours: 32,
    hourlyRate: 650,
    status: "In Progress" as const,
    nextStep: "Build phase continues next week",
    seedLoggedHours: 10,
  },
  {
    title: "Megatrend (Cyphersoft) - AI dev sprint",
    client: "Megatrend",
    plannedHours: 16,
    hourlyRate: 650,
    status: "In Progress" as const,
    nextStep: "Lock consult date once payment in",
    seedLoggedHours: 3,
  },
  {
    title: "Rebsons (Cyphersoft) - consultation sprint",
    client: "Rebsons",
    plannedHours: 8,
    hourlyRate: 650,
    status: "Completed" as const,
    nextStep: "Awaiting feedback + payment",
    seedLoggedHours: 5,
  },
  {
    title: "GitHub pipelines + repo structure",
    client: "Internal",
    plannedHours: 6,
    hourlyRate: 650,
    status: "Completed" as const,
    nextStep: "-",
    seedLoggedHours: 5,
  },
];

async function requireDevWorkViewer(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw new ConvexError("Not authenticated.");
  }

  const user = await ctx.db.get(userId);
  if (!user) {
    throw new ConvexError("Authenticated user not found.");
  }

  if (user.status !== "active") {
    throw new ConvexError("This account is not active.");
  }

  if (user.profileKey !== "admin" && user.profileKey !== "sales_plus_development") {
    throw new ConvexError("You do not have access to Dev Work.");
  }

  return user;
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizePositiveNumber(value: number, field: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new ConvexError(`${field} must be greater than 0.`);
  }

  return value;
}

function calculateProgress(plannedHours: number, loggedHours: number) {
  if (plannedHours <= 0) {
    return 0;
  }

  return Math.min(100, Math.round((loggedHours / plannedHours) * 100));
}

export const ensureSeedData = mutation({
  args: {},
  handler: async (ctx) => {
    const viewer = await requireDevWorkViewer(ctx);
    if (!isDemoSeedEnabled()) {
      return { seeded: false };
    }
    const existing = await ctx.db.query("dev_work_projects").take(1);
    if (existing.length > 0) {
      return { seeded: false };
    }

    for (const project of seedProjects) {
      const now = new Date().toISOString();
      const projectId = await ctx.db.insert("dev_work_projects", {
        title: project.title,
        client: project.client,
        plannedHours: project.plannedHours,
        hourlyRate: project.hourlyRate,
        status: project.status,
        nextStep: project.nextStep,
        createdAt: now,
        updatedAt: now,
        createdByUserId: viewer._id,
        updatedByUserId: viewer._id,
      });

      await ctx.db.insert("dev_work_logs", {
        projectId,
        hours: project.seedLoggedHours,
        workDate: now.slice(0, 10),
        note: "Seeded from legacy demo data.",
        loggedByUserId: viewer._id,
        loggedByName: viewer.fullName,
        createdAt: now,
      });
    }

    return { seeded: true };
  },
});

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireDevWorkViewer(ctx);
    const projects = await ctx.db.query("dev_work_projects").collect();
    const logs = await ctx.db.query("dev_work_logs").collect();

    const logsByProject = new Map<string, typeof logs>();
    for (const log of logs) {
      const key = log.projectId;
      const current = logsByProject.get(key) ?? [];
      current.push(log);
      logsByProject.set(key, current);
    }

    const items = projects
      .map((project) => {
        const projectLogs = logsByProject.get(project._id) ?? [];
        const loggedHours = projectLogs.reduce((sum, log) => sum + log.hours, 0);
        const revenueLogged = loggedHours * project.hourlyRate;

        return {
          id: project._id,
          title: project.title,
          client: project.client,
          plannedHours: project.plannedHours,
          loggedHours,
          hourlyRate: project.hourlyRate,
          status: project.status,
          nextStep: project.nextStep,
          revenueLogged,
          progressPercent: calculateProgress(project.plannedHours, loggedHours),
          updatedAt: project.updatedAt,
        };
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

    const totalLoggedHours = items.reduce((sum, project) => sum + project.loggedHours, 0);
    const totalPlannedHours = items.reduce((sum, project) => sum + project.plannedHours, 0);
    const totalRevenueLogged = items.reduce((sum, project) => sum + project.revenueLogged, 0);

    return {
      summary: {
        activeProjects: items.filter((project) => project.status !== "Completed").length,
        totalPlannedHours,
        totalLoggedHours,
        averageHourlyRate: items.length > 0
          ? Math.round(items.reduce((sum, project) => sum + project.hourlyRate, 0) / items.length)
          : 650,
        totalRevenueLogged,
      },
      projects: items,
    };
  },
});

export const createProject = mutation({
  args: {
    title: v.string(),
    client: v.string(),
    plannedHours: v.number(),
    hourlyRate: v.number(),
    status: projectStatusValidator,
    nextStep: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDevWorkViewer(ctx);
    const now = new Date().toISOString();

    const id = await ctx.db.insert("dev_work_projects", {
      title: normalizeRequiredText(args.title, "Project title"),
      client: normalizeRequiredText(args.client, "Client"),
      plannedHours: normalizePositiveNumber(args.plannedHours, "Planned hours"),
      hourlyRate: normalizePositiveNumber(args.hourlyRate, "Hourly rate"),
      status: args.status,
      nextStep: args.nextStep.trim(),
      createdAt: now,
      updatedAt: now,
      createdByUserId: viewer._id,
      updatedByUserId: viewer._id,
    });

    return { id };
  },
});

export const logHours = mutation({
  args: {
    projectId: v.id("dev_work_projects"),
    hours: v.number(),
    workDate: v.string(),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireDevWorkViewer(ctx);
    const project = await ctx.db.get(args.projectId);
    if (!project) {
      throw new ConvexError("Project not found.");
    }

    const hours = normalizePositiveNumber(args.hours, "Hours");
    if (hours > 24) {
      throw new ConvexError("Hours must be 24 or less for a single log entry.");
    }

    const workDate = normalizeRequiredText(args.workDate, "Work date");
    const now = new Date().toISOString();

    const logId = await ctx.db.insert("dev_work_logs", {
      projectId: project._id,
      hours,
      workDate,
      note: args.note.trim(),
      loggedByUserId: viewer._id,
      loggedByName: viewer.fullName,
      createdAt: now,
    });

    await ctx.db.patch(project._id, {
      updatedAt: now,
      updatedByUserId: viewer._id,
    });

    return { id: logId };
  },
});

export const listProjectLogs = query({
  args: {
    projectId: v.id("dev_work_projects"),
  },
  handler: async (ctx, args) => {
    await requireDevWorkViewer(ctx);
    const project = await ctx.db.get(args.projectId);
    if (!project) {
      throw new ConvexError("Project not found.");
    }

    const logs = await ctx.db
      .query("dev_work_logs")
      .withIndex("by_project", (queryBuilder) => queryBuilder.eq("projectId", args.projectId))
      .collect();

    const sorted = [...logs].sort((left, right) => {
      const dateCompare = right.workDate.localeCompare(left.workDate);
      return dateCompare !== 0 ? dateCompare : right.createdAt.localeCompare(left.createdAt);
    });

    return {
      logs: sorted.map((log) => ({
        id: log._id,
        projectId: log.projectId,
        hours: log.hours,
        workDate: log.workDate,
        note: log.note,
        loggedByName: log.loggedByName,
        createdAt: log.createdAt,
      })),
      totalHours: sorted.reduce((sum, log) => sum + log.hours, 0),
    };
  },
});
