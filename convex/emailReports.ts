import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { getWorkspaceTimeZone } from "./demoScheduling";
import {
  EMAIL_ERROR_CATEGORY_LABELS,
  EMAIL_LOG_KIND_LABELS,
  buildEmailReport,
  canSeeAllEmailReports,
  classifyEmailError,
  dayKeyInTimeZone,
  emailLogMatchesSearch,
  normalizeEmailLogKinds,
  normalizeEmailLogSearch,
  resolveEmailReportRange,
  type EmailLogKind,
  type EmailReportRange,
} from "./emailLog.lib";

// Emails > Reports: aggregated send statistics and the per-email log over `crm_email_log`.
// Admins and sales managers see every sender (optionally one sender); everyone else only their own sends.

/** Rows aggregated per report; larger ranges return `truncated: true` (keeps the query under Convex read limits). */
export const MAX_EMAIL_REPORT_ROWS = 15_000;
/** Rows returned by one export, newest first. */
export const MAX_EMAIL_EXPORT_ROWS = 10_000;
/** Documents scanned per log page when kind/search filters skip rows; a short page keeps a cursor to continue. */
const MAX_LOG_PAGE_SCAN = 2_000;
const MAX_LOG_PAGE_SIZE = 100;

type EmailLogDoc = Doc<"crm_email_log">;

const presetValidator = v.union(
  v.literal("today"),
  v.literal("last_7_days"),
  v.literal("last_30_days"),
  v.literal("this_month"),
  v.literal("last_3_months"),
  v.literal("this_year"),
  v.literal("custom"),
);

const filterArgs = {
  preset: presetValidator,
  startDay: v.optional(v.string()),
  endDay: v.optional(v.string()),
  kinds: v.optional(v.array(v.string())),
  status: v.optional(v.union(v.literal("sent"), v.literal("failed"))),
  senderUserId: v.optional(v.string()),
};
const filterArgsValidator = v.object(filterArgs);
type FilterArgs = Infer<typeof filterArgsValidator>;

async function requireViewer(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Authenticated user not found.");
  if (user.status !== "active") throw new ConvexError("This account is not active.");
  return user;
}

type Scope = {
  range: EmailReportRange;
  timeZone: string;
  canSeeAll: boolean;
  senderUserId: Id<"users"> | null;
  status: "sent" | "failed" | null;
  kinds: Set<EmailLogKind> | null;
};

async function resolveScope(ctx: QueryCtx, viewer: Doc<"users">, args: FilterArgs): Promise<Scope> {
  const timeZone = await getWorkspaceTimeZone(ctx);
  let range: EmailReportRange;
  try {
    range = resolveEmailReportRange(args.preset, dayKeyInTimeZone(Date.now(), timeZone), args.startDay, args.endDay);
  } catch (error) {
    throw new ConvexError(error instanceof Error ? error.message : "Choose a valid date range.");
  }
  const canSeeAll = canSeeAllEmailReports(viewer.profileKey);
  // Non-managers are always pinned to themselves, whatever sender the client asks for.
  const requestedSender = args.senderUserId ? ctx.db.normalizeId("users", args.senderUserId) : null;
  const kinds = normalizeEmailLogKinds(args.kinds);
  return {
    range,
    timeZone,
    canSeeAll,
    senderUserId: canSeeAll ? requestedSender : viewer._id,
    status: args.status ?? null,
    kinds: kinds.length ? new Set(kinds) : null,
  };
}

// Position of a row in newest-first index order. `_creationTime` is the implicit last field of every index.
type Position = { dayKey: string; creationTime: number };

function encodeCursor(position: Position | null) {
  return position ? JSON.stringify([position.dayKey, position.creationTime]) : "end";
}

function decodeCursor(cursor: string | null | undefined): Position | null | "end" {
  if (!cursor) return null;
  if (cursor === "end") return "end";
  try {
    const [dayKey, creationTime] = JSON.parse(cursor) as unknown[];
    if (typeof dayKey === "string" && typeof creationTime === "number") return { dayKey, creationTime };
  } catch {
    // Fall through: an unreadable cursor restarts from the newest row.
  }
  return null;
}

type DayBounds =
  | { kind: "range"; startDay: string; endDay: string }
  | { kind: "sameDayBefore"; dayKey: string; creationTime: number }
  | { kind: "daysBefore"; startDay: string; beforeDay: string };

// Structural view of the index range builder once the leading equality fields are applied.
type DayRangeBuilder = {
  eq(field: "dayKey", value: string): { lt(field: "_creationTime", value: number): unknown };
  gte(field: "dayKey", value: string): { lte(field: "dayKey", value: string): unknown; lt(field: "dayKey", value: string): unknown };
};

function applyDayBounds(builder: DayRangeBuilder, bounds: DayBounds) {
  if (bounds.kind === "sameDayBefore") return builder.eq("dayKey", bounds.dayKey).lt("_creationTime", bounds.creationTime);
  if (bounds.kind === "daysBefore") return builder.gte("dayKey", bounds.startDay).lt("dayKey", bounds.beforeDay);
  return builder.gte("dayKey", bounds.startDay).lte("dayKey", bounds.endDay);
}

// Picks the narrowest index: sender (forced for non-managers), else status, else day.
function scopedQuery(ctx: QueryCtx, scope: Scope, bounds: DayBounds) {
  const table = ctx.db.query("crm_email_log");
  if (scope.senderUserId) {
    const senderUserId = scope.senderUserId;
    return table
      .withIndex("by_sender_dayKey", (q) => applyDayBounds(q.eq("senderUserId", senderUserId) as unknown as DayRangeBuilder, bounds) as never)
      .order("desc");
  }
  if (scope.status) {
    const status = scope.status;
    return table
      .withIndex("by_status_dayKey", (q) => applyDayBounds(q.eq("status", status) as unknown as DayRangeBuilder, bounds) as never)
      .order("desc");
  }
  return table.withIndex("by_dayKey", (q) => applyDayBounds(q as unknown as DayRangeBuilder, bounds) as never).order("desc");
}

/** Every row in the date range, newest first, continuing strictly after `after` when given. */
async function* scanRows(ctx: QueryCtx, scope: Scope, after: Position | null): AsyncGenerator<EmailLogDoc> {
  const { startDay, endDay } = scope.range;
  if (!after) {
    yield* scopedQuery(ctx, scope, { kind: "range", startDay, endDay });
    return;
  }
  if (after.dayKey < startDay) return;
  if (after.dayKey > endDay) {
    yield* scopedQuery(ctx, scope, { kind: "range", startDay, endDay });
    return;
  }
  yield* scopedQuery(ctx, scope, { kind: "sameDayBefore", dayKey: after.dayKey, creationTime: after.creationTime });
  yield* scopedQuery(ctx, scope, { kind: "daysBefore", startDay, beforeDay: after.dayKey });
}

function matchesScope(row: EmailLogDoc, scope: Scope, search: string) {
  if (scope.senderUserId && row.senderUserId !== scope.senderUserId) return false;
  if (scope.status && row.status !== scope.status) return false;
  if (scope.kinds && !scope.kinds.has(row.kind)) return false;
  return emailLogMatchesSearch(row, search);
}

function errorCategoryOf(row: EmailLogDoc) {
  if (row.status !== "failed") return null;
  return row.errorCategory ?? classifyEmailError({ code: row.errorCode, status: row.errorStatus, message: row.errorMessage });
}

function toLogRow(row: EmailLogDoc) {
  const errorCategory = errorCategoryOf(row);
  return {
    id: row._id,
    attemptedAt: row.attemptedAt,
    dayKey: row.dayKey,
    kind: row.kind,
    kindLabel: EMAIL_LOG_KIND_LABELS[row.kind],
    status: row.status,
    senderUserId: row.senderUserId ?? null,
    senderName: row.senderName,
    senderEmail: row.senderEmail,
    recipientEmail: row.recipientEmail,
    recipientName: row.recipientName ?? null,
    subject: row.subject ?? null,
    targetType: row.targetType ?? null,
    targetId: row.targetId ?? null,
    targetLabel: row.targetLabel ?? null,
    errorCode: row.errorCode ?? null,
    errorStatus: row.errorStatus ?? null,
    errorCategory,
    errorLabel: errorCategory ? EMAIL_ERROR_CATEGORY_LABELS[errorCategory] : null,
    errorMessage: row.errorMessage ?? null,
    providerEmailId: row.providerEmailId ?? null,
  };
}

export type EmailLogRow = ReturnType<typeof toLogRow>;

async function listSenders(ctx: QueryCtx) {
  const users = await ctx.db.query("users").collect();
  return users
    .map((user) => ({ id: user._id as string, name: user.fullName || user.username, active: user.status === "active" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const getEmailReport = query({
  args: { ...filterArgs, period: v.union(v.literal("day"), v.literal("week"), v.literal("month")) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const scope = await resolveScope(ctx, viewer, args);
    const rows: EmailLogDoc[] = [];
    let truncated = false;
    for await (const row of scanRows(ctx, scope, null)) {
      if (!matchesScope(row, scope, "")) continue;
      if (rows.length >= MAX_EMAIL_REPORT_ROWS) {
        truncated = true;
        break;
      }
      rows.push(row);
    }
    const report = buildEmailReport(
      rows.map((row) => ({
        kind: row.kind,
        status: row.status,
        dayKey: row.dayKey,
        senderUserId: row.senderUserId ?? null,
        senderName: row.senderName,
        errorCategory: errorCategoryOf(row),
        errorMessage: row.errorMessage ?? null,
      })),
      { period: args.period, startDay: scope.range.startDay, endDay: scope.range.endDay },
    );
    return {
      range: scope.range,
      period: args.period,
      timeZone: scope.timeZone,
      report,
      canSeeAll: scope.canSeeAll,
      senders: scope.canSeeAll ? await listSenders(ctx) : [],
      truncated,
      rowLimit: MAX_EMAIL_REPORT_ROWS,
      generatedAt: new Date().toISOString(),
    };
  },
});

/**
 * Newest-first keyset pagination over the scoped index (day, then insertion order within a day).
 * Kind/status/search filters are applied in memory, so a page scans at most MAX_LOG_PAGE_SCAN rows and
 * may come back short with `isDone: false`; "Load more" continues from the last scanned row. Search is a
 * case-insensitive substring match (Convex has no substring index); it stays bounded per page.
 */
export const listEmailLog = query({
  args: { ...filterArgs, search: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const scope = await resolveScope(ctx, viewer, args);
    const search = normalizeEmailLogSearch(args.search);
    const start = decodeCursor(args.paginationOpts.cursor);
    if (start === "end") return { page: [], isDone: true, continueCursor: "end" };
    // usePaginatedQuery pins earlier pages with endCursor so new rows never shift later pages.
    const end = args.paginationOpts.endCursor ? decodeCursor(args.paginationOpts.endCursor) : null;
    const numItems = Math.max(1, Math.min(MAX_LOG_PAGE_SIZE, Math.floor(args.paginationOpts.numItems)));

    const page: EmailLogRow[] = [];
    let last: Position | null = null;
    let scanned = 0;
    let exhausted = true;
    for await (const row of scanRows(ctx, scope, start)) {
      const position = { dayKey: row.dayKey, creationTime: row._creationTime };
      if (end && end !== "end") {
        const beyondEnd =
          position.dayKey < end.dayKey || (position.dayKey === end.dayKey && position.creationTime < end.creationTime);
        if (beyondEnd) {
          exhausted = false;
          break;
        }
      } else if (end === "end" && scanned >= MAX_EMAIL_REPORT_ROWS) {
        // A pinned final page is bounded too; rows past the cap stay reachable by narrowing the filters.
        exhausted = false;
        break;
      } else if (!end && (page.length >= numItems || scanned >= MAX_LOG_PAGE_SCAN)) {
        exhausted = false;
        break;
      }
      scanned += 1;
      last = position;
      if (matchesScope(row, scope, search)) page.push(toLogRow(row));
    }

    if (end) {
      return { page, isDone: end === "end", continueCursor: end === "end" ? "end" : encodeCursor(end) };
    }
    return {
      page,
      isDone: exhausted,
      continueCursor: exhausted ? "end" : encodeCursor(last),
    };
  },
});

export const exportEmailLog = query({
  args: { ...filterArgs, search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx);
    const scope = await resolveScope(ctx, viewer, args);
    const search = normalizeEmailLogSearch(args.search);
    const rows: EmailLogRow[] = [];
    let truncated = false;
    let scanned = 0;
    for await (const row of scanRows(ctx, scope, null)) {
      scanned += 1;
      if (scanned > MAX_EMAIL_REPORT_ROWS) {
        truncated = true;
        break;
      }
      if (!matchesScope(row, scope, search)) continue;
      if (rows.length >= MAX_EMAIL_EXPORT_ROWS) {
        truncated = true;
        break;
      }
      rows.push(toLogRow(row));
    }
    return { range: scope.range, timeZone: scope.timeZone, rows, truncated, rowLimit: MAX_EMAIL_EXPORT_ROWS };
  },
});
