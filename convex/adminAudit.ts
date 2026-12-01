import { paginationOptsValidator, type PaginationResult } from "convex/server";
import { v, ConvexError } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { query, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { adminAuditEventTypeValidator, adminAuditEventTypes, appendAdminAuditEvent } from "./adminAudit.lib";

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

function normalizeDateBoundary(date: string, endOfDay: boolean) {
  const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
  return `${date}${suffix}`;
}

function matchesFilters(
  event: {
    actorUserId?: string;
    eventType: string;
    occurredAt: string;
  },
  filters: {
    actorFilter?: string;
    eventType?: string;
    dateFrom?: string;
    dateTo?: string;
  },
) {
  if (filters.actorFilter) {
    if (filters.actorFilter === "__none__") {
      if (event.actorUserId !== undefined) {
        return false;
      }
    } else if (event.actorUserId !== filters.actorFilter) {
      return false;
    }
  }

  if (filters.eventType && event.eventType !== filters.eventType) {
    return false;
  }

  if (filters.dateFrom && event.occurredAt < normalizeDateBoundary(filters.dateFrom, false)) {
    return false;
  }

  if (filters.dateTo && event.occurredAt > normalizeDateBoundary(filters.dateTo, true)) {
    return false;
  }

  return true;
}

export const listAuditEvents = query({
  args: {
    page: v.number(),
    pageSize: v.number(),
    actorFilter: v.optional(v.string()),
    eventType: v.optional(adminAuditEventTypeValidator),
    dateFrom: v.optional(v.string()),
    dateTo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAdminViewer(ctx);

    const page = Math.max(1, Math.floor(args.page));
    const pageSize = Math.min(100, Math.max(1, Math.floor(args.pageSize)));
    const allEvents = await ctx.db
      .query("audit_events")
      .withIndex("by_occurredAt")
      .order("desc")
      .collect();

    const filtered = allEvents.filter((event) =>
      matchesFilters(event, {
        actorFilter: args.actorFilter,
        eventType: args.eventType,
        dateFrom: args.dateFrom,
        dateTo: args.dateTo,
      }),
    );

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map((event) => ({
      id: event._id,
      occurredAt: event.occurredAt,
      actorUserId: event.actorUserId ?? null,
      actorDisplayName: event.actorDisplayName,
      eventType: event.eventType,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      detail: event.detail,
      data:
        event.data && typeof event.data === "object"
          ? (event.data as Record<string, unknown>)
          : null,
      metadata:
        event.metadata && typeof event.metadata === "object"
          ? (event.metadata as Record<string, unknown>)
          : null,
    }));

    return {
      items,
      page: safePage,
      pageSize,
      totalCount,
      totalPages,
      availableEventTypes: adminAuditEventTypes,
    };
  },
});

export const listAuditActors = query({
  args: {},
  handler: async (ctx) => {
    await requireAdminViewer(ctx);
    const users = await ctx.db.query("users").collect();
    const actors: Array<{
      actorKey: string;
      actorDisplayName: string;
    }> = users
      .map((user) => ({
        actorKey: user._id,
        actorDisplayName: user.fullName,
      }))
      .sort((left, right) => left.actorDisplayName.localeCompare(right.actorDisplayName));

    const failedSignInCount = (
      await ctx.db
        .query("audit_events")
        .withIndex("by_eventType", (queryBuilder) =>
          queryBuilder.eq("eventType", "auth.signin_failed"),
        )
        .collect()
    ).filter((event) => event.actorUserId === undefined).length;

    if (failedSignInCount > 0) {
      actors.unshift({
        actorKey: "__none__",
        actorDisplayName: "Unknown / external",
      });
    }

    return actors;
  },
});

export const listAuditEventsPaginated = query({
  args: {
    paginationOpts: paginationOptsValidator,
    actorFilter: v.optional(v.string()),
    eventType: v.optional(adminAuditEventTypeValidator),
    dateFrom: v.optional(v.string()),
    dateTo: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<PaginationResult<{
    id: string;
    occurredAt: string;
    actorUserId: string | null;
    actorDisplayName: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    detail: string;
  }>> => {
    await requireAdminViewer(ctx);

    const base = await ctx.db
      .query("audit_events")
      .withIndex("by_occurredAt")
      .order("desc")
      .paginate(args.paginationOpts);

    return {
      ...base,
      page: base.page
        .filter((event) =>
          matchesFilters(event, {
            actorFilter: args.actorFilter,
            eventType: args.eventType,
            dateFrom: args.dateFrom,
            dateTo: args.dateTo,
          }),
        )
        .map((event) => ({
          id: event._id,
          occurredAt: event.occurredAt,
          actorUserId: event.actorUserId ?? null,
          actorDisplayName: event.actorDisplayName,
          eventType: event.eventType,
          aggregateType: event.aggregateType,
          aggregateId: event.aggregateId,
          detail: event.detail,
        })),
    };
  },
});

export const recordSettingsAuditEvent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    actorDisplayName: v.string(),
    eventType: v.union(
      v.literal("settings.workspace_updated"),
      v.literal("settings.security_updated"),
    ),
    aggregateId: v.string(),
    detail: v.string(),
    data: v.optional(v.any()),
    metadata: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    await appendAdminAuditEvent(ctx, {
      occurredAt: new Date().toISOString(),
      actorUserId: args.actorUserId,
      actorDisplayName: args.actorDisplayName,
      eventType: args.eventType,
      aggregateType: "settings",
      aggregateId: args.aggregateId,
      detail: args.detail,
      data:
        args.data && typeof args.data === "object"
          ? (args.data as Record<string, unknown>)
          : null,
      metadata:
        args.metadata && typeof args.metadata === "object"
          ? (args.metadata as Record<string, unknown>)
          : null,
    });
  },
});
