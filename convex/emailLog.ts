import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getWorkspaceTimeZone } from "./demoScheduling";
import { externalDisplayName } from "./ownerMatching.lib";
import {
  EMAIL_ERROR_CATEGORIES,
  EMAIL_LOG_KINDS,
  MAX_EMAIL_ERROR_MESSAGE_LENGTH,
  classifyEmailError,
  dayKeyInTimeZone,
  type EmailErrorCategory,
  type EmailLogKind,
} from "./emailLog.lib";

export const emailLogKindValidator = v.union(
  ...(EMAIL_LOG_KINDS.map((kind) => v.literal(kind)) as [
    ReturnType<typeof v.literal<EmailLogKind>>,
    ReturnType<typeof v.literal<EmailLogKind>>,
    ...ReturnType<typeof v.literal<EmailLogKind>>[],
  ]),
);

export const emailErrorCategoryValidator = v.union(
  ...(EMAIL_ERROR_CATEGORIES.map((category) => v.literal(category)) as [
    ReturnType<typeof v.literal<EmailErrorCategory>>,
    ReturnType<typeof v.literal<EmailErrorCategory>>,
    ...ReturnType<typeof v.literal<EmailErrorCategory>>[],
  ]),
);

export const emailAttemptFields = {
  kind: emailLogKindValidator,
  status: v.union(v.literal("sent"), v.literal("failed")),
  senderUserId: v.optional(v.id("users")),
  senderName: v.string(),
  senderEmail: v.string(),
  recipientEmail: v.string(),
  recipientName: v.optional(v.string()),
  subject: v.optional(v.string()),
  targetType: v.optional(v.string()),
  targetId: v.optional(v.string()),
  targetLabel: v.optional(v.string()),
  providerEmailId: v.optional(v.string()),
  componentEmailId: v.optional(v.string()),
  errorCode: v.optional(v.string()),
  errorStatus: v.optional(v.number()),
  errorCategory: v.optional(emailErrorCategoryValidator),
  errorMessage: v.optional(v.string()),
  // Stable idempotency key per attempt target, e.g. `bulk_message:<id>`; a retry updates the same row.
  sourceRef: v.string(),
  attemptedAt: v.optional(v.string()),
};

export type EmailAttemptInput = {
  kind: EmailLogKind;
  status: "sent" | "failed";
  senderUserId?: Id<"users">;
  senderName: string;
  senderEmail: string;
  recipientEmail: string;
  recipientName?: string;
  subject?: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  providerEmailId?: string;
  componentEmailId?: string;
  errorCode?: string;
  errorStatus?: number;
  errorCategory?: EmailErrorCategory;
  errorMessage?: string;
  sourceRef: string;
  attemptedAt?: string;
};

function clean(value: string | undefined, max: number) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

// Shared by the internal mutation and the backfill so both normalize rows identically.
export async function writeEmailAttempt(ctx: MutationCtx, input: EmailAttemptInput, timeZone?: string) {
  const now = new Date().toISOString();
  const attemptedAt = input.attemptedAt && !Number.isNaN(Date.parse(input.attemptedAt)) ? input.attemptedAt : now;
  const zone = timeZone ?? (await getWorkspaceTimeZone(ctx));
  const failed = input.status === "failed";
  const errorMessage = failed ? clean(input.errorMessage, MAX_EMAIL_ERROR_MESSAGE_LENGTH) ?? "The email could not be sent." : undefined;
  const fields: Omit<Doc<"crm_email_log">, "_id" | "_creationTime" | "createdAt"> = {
    kind: input.kind,
    status: input.status,
    senderUserId: input.senderUserId,
    senderName: clean(input.senderName, 200) ?? "Unknown sender",
    senderEmail: clean(input.senderEmail, 320) ?? "",
    recipientEmail: (clean(input.recipientEmail, 320) ?? "").toLowerCase(),
    recipientName: clean(input.recipientName, 200),
    subject: clean(input.subject, 300),
    targetType: clean(input.targetType, 40),
    targetId: clean(input.targetId, 100),
    targetLabel: clean(input.targetLabel, 200),
    providerEmailId: clean(input.providerEmailId, 200),
    componentEmailId: clean(input.componentEmailId, 200),
    errorCode: failed ? clean(input.errorCode, 100) : undefined,
    errorStatus: failed ? input.errorStatus : undefined,
    errorCategory: failed
      ? input.errorCategory ?? classifyEmailError({ code: input.errorCode, status: input.errorStatus, message: errorMessage })
      : undefined,
    errorMessage,
    sourceRef: input.sourceRef.slice(0, 300),
    attemptedAt,
    dayKey: dayKeyInTimeZone(attemptedAt, zone),
    updatedAt: now,
  };
  const existing = await ctx.db
    .query("crm_email_log")
    .withIndex("by_sourceRef", (q) => q.eq("sourceRef", fields.sourceRef))
    .first();
  if (existing) {
    // A later success wins over an earlier failure for the same attempt; never downgrade a sent row.
    if (existing.status === "sent" && fields.status === "failed") return existing._id;
    await ctx.db.patch(existing._id, fields);
    return existing._id;
  }
  return await ctx.db.insert("crm_email_log", { ...fields, createdAt: now });
}

// Called by every send path after each attempt (success or failure). Callers must not let a
// logging failure fail the send: wrap `ctx.runMutation(internal.emailLog.recordEmailAttempt, …)` in try/catch.
export const recordEmailAttempt = internalMutation({
  args: emailAttemptFields,
  returns: v.id("crm_email_log"),
  handler: async (ctx, args) => await writeEmailAttempt(ctx, args),
});

// Mutation-side variant: records the attempt but never throws, so logging cannot fail a send.
// Accepts a builder so lookups made while assembling the row are covered by the same guard.
export async function safeWriteEmailAttempt(
  ctx: MutationCtx,
  input: EmailAttemptInput | (() => Promise<EmailAttemptInput>),
  timeZone?: string,
) {
  let sourceRef = "(unknown)";
  try {
    const resolved = typeof input === "function" ? await input() : input;
    sourceRef = resolved.sourceRef;
    return await writeEmailAttempt(ctx, resolved, timeZone);
  } catch (error) {
    console.error(`Could not record the email attempt ${sourceRef} in the email log.`, error);
    return null;
  }
}

// Sender name/email for a CRM user, falling back to their configured personal sender address.
async function resolveSender(
  ctx: MutationCtx,
  userId: Id<"users"> | null | undefined,
  fallback: { email?: string | null; name?: string | null } = {},
) {
  const user = userId ? await ctx.db.get(userId) : null;
  let senderEmail = fallback.email?.trim() || "";
  if (!senderEmail && user) {
    const settings = await ctx.db
      .query("user_email_settings")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .unique();
    senderEmail = settings?.emailAddress ?? "";
  }
  return {
    senderUserId: user?._id,
    senderName: user ? externalDisplayName(user) : fallback.name?.trim() || "Unknown sender",
    senderEmail,
  };
}

// Stable references shared by the live demo-confirmation paths and the backfill.
export function demoConfirmationSourceRef(
  demoId: Id<"crm_demos">,
  email: { claimedAt?: string; scheduledAt: string },
) {
  return email.claimedAt
    ? `demo_confirmation:${demoId}:${email.claimedAt}`
    : `demo_confirmation:${demoId}:unclaimed:${email.scheduledAt}`;
}

export async function demoConfirmationAttempt(
  ctx: MutationCtx,
  demo: Doc<"crm_demos">,
  email: NonNullable<Doc<"crm_demos">["confirmationEmail"]>,
  outcome: Pick<
    EmailAttemptInput,
    "status" | "sourceRef" | "providerEmailId" | "errorCode" | "errorStatus" | "errorCategory" | "errorMessage" | "attemptedAt"
  >,
): Promise<EmailAttemptInput> {
  const sender = await resolveSender(ctx, email.actorUserId, { email: email.senderEmail, name: demo.salespersonName });
  const organization = await ctx.db.get(demo.organizationId);
  const contact = demo.contactId ? await ctx.db.get(demo.contactId) : null;
  return {
    kind: "demo_confirmation",
    ...sender,
    recipientEmail: email.recipientEmail,
    recipientName: contact?.fullName || undefined,
    subject: email.subject,
    targetType: demo.sourceDealId ? "deal" : "demo",
    targetId: String(demo.sourceDealId ?? demo._id),
    targetLabel: organization?.name || undefined,
    ...outcome,
  };
}

export function calendarInvitationSourceRef(invitationId: Id<"calendar_meeting_invitations">, attemptCount: number) {
  return `calendar_invitation:${invitationId}:${attemptCount}`;
}

// Meeting emails are sent as the event organizer (the creator) when resolvable.
export async function calendarInvitationAttempt(
  ctx: MutationCtx,
  invitation: Doc<"calendar_meeting_invitations">,
  outcome: Pick<
    EmailAttemptInput,
    "providerEmailId" | "errorCode" | "errorStatus" | "errorCategory" | "subject" | "attemptedAt"
  > & { senderEmail?: string },
): Promise<EmailAttemptInput> {
  const event = await ctx.db.get(invitation.calendarEventId);
  const sender = await resolveSender(ctx, event?.createdByUserId ?? event?.ownerUserId, {
    email: outcome.senderEmail,
    name: event?.ownerName,
  });
  const failed = invitation.status === "failed";
  return {
    kind: "calendar_meeting",
    status: failed ? "failed" : "sent",
    ...sender,
    recipientEmail: invitation.recipientEmail,
    subject:
      outcome.subject ??
      (event ? `${invitation.kind === "cancellation" ? "Cancelled: " : ""}${event.title}` : undefined),
    targetType: "calendar_event",
    targetId: String(invitation.calendarEventId),
    targetLabel: event?.title || undefined,
    providerEmailId: outcome.providerEmailId ?? invitation.providerMessageId,
    errorCode: failed ? outcome.errorCode : undefined,
    errorStatus: failed ? outcome.errorStatus : undefined,
    errorCategory: failed ? outcome.errorCategory : undefined,
    errorMessage: failed ? invitation.lastError || undefined : undefined,
    sourceRef: calendarInvitationSourceRef(invitation._id, invitation.attemptCount),
    attemptedAt: outcome.attemptedAt ?? invitation.updatedAt,
  };
}

// ---------- Historical backfill ----------
// `npx convex run emailLog:backfillEmailLog '{}'` walks every source below in batches of 200,
// scheduling itself until done. Rows use the same sourceRefs as the live send paths and an
// existing log row is never overwritten, so the backfill is safe to re-run.

const AUDIT_EMAIL_EVENT_KINDS = {
  "lead.email_sent": "lead",
  "deal.email_sent": "deal",
  "contact.email_sent": "contact",
  "organization.email_sent": "organization",
  "quote.email_sent": "quote",
  "invoice.email_sent": "invoice",
} as const satisfies Record<string, EmailLogKind>;
type AuditEmailEventType = keyof typeof AUDIT_EMAIL_EVENT_KINDS;

export const EMAIL_LOG_BACKFILL_SOURCES: string[] = [
  "bulk_messages",
  "forecast_activities",
  "demo_confirmations",
  "calendar_invitations",
  ...(Object.keys(AUDIT_EMAIL_EVENT_KINDS) as AuditEmailEventType[]).map((type) => `audit:${type}`),
];

const BACKFILL_BATCH_SIZE = 200;

type BackfillPage = { inputs: EmailAttemptInput[]; isDone: boolean; continueCursor: string };

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

async function backfillBulkMessages(ctx: MutationCtx, cursor: string | null): Promise<BackfillPage> {
  const page = await ctx.db
    .query("crm_bulk_email_messages")
    .paginate({ numItems: BACKFILL_BATCH_SIZE, cursor });
  const batches = new Map<string, Doc<"crm_bulk_emails"> | null>();
  const inputs: EmailAttemptInput[] = [];
  for (const message of page.page) {
    if (message.status === "pending") continue;
    const key = String(message.bulkEmailId);
    if (!batches.has(key)) batches.set(key, await ctx.db.get(message.bulkEmailId));
    const batch = batches.get(key);
    const sender = await resolveSender(ctx, batch?.actorUserId, { email: batch?.senderEmail });
    inputs.push({
      kind: "bulk",
      status: message.status,
      ...sender,
      recipientEmail: message.recipientEmail,
      recipientName: message.recipientName || undefined,
      // The stored subject is the unmerged template; merged per-recipient subjects were never persisted.
      subject: batch?.subject,
      targetType: message.targetType,
      targetId: message.targetId,
      targetLabel: message.company || message.recipientName || undefined,
      // Bulk rows store the @convex-dev/resend component email id.
      componentEmailId: message.providerEmailId,
      errorMessage: message.errorMessage,
      sourceRef: `bulk_message:${message._id}`,
      attemptedAt: message.sentAt ?? message.updatedAt,
    });
  }
  return { inputs, isDone: page.isDone, continueCursor: page.continueCursor };
}

const SENT_FORECAST_STATUSES = new Set(["sent", "delivered", "delivery_delayed", "opened", "clicked"]);

async function backfillForecastActivities(ctx: MutationCtx, cursor: string | null): Promise<BackfillPage> {
  const page = await ctx.db
    .query("crm_forecast_email_activities")
    .paginate({ numItems: BACKFILL_BATCH_SIZE, cursor });
  const inputs: EmailAttemptInput[] = [];
  for (const activity of page.page) {
    if (activity.status === "queued") continue;
    const sent = SENT_FORECAST_STATUSES.has(activity.status);
    const sender = await resolveSender(ctx, activity.sentByUserId, {
      email: activity.senderEmail,
      name: activity.sentByName,
    });
    const suppressedStatus = activity.status === "bounced" || activity.status === "complained";
    const errorMessage =
      activity.errorMessage ||
      (activity.status === "bounced"
        ? "The email bounced."
        : activity.status === "complained"
          ? "The recipient reported the email as spam."
          : undefined);
    inputs.push({
      kind: "forecast_campaign",
      status: sent ? "sent" : "failed",
      ...sender,
      recipientEmail: activity.recipientEmail,
      subject: activity.subjectSnapshot,
      targetType: "deal",
      targetId: String(activity.dealId),
      componentEmailId: activity.providerEmailId,
      ...(sent ? {} : { errorMessage, ...(suppressedStatus ? { errorCategory: "suppressed" as const } : {}) }),
      sourceRef: `forecast_activity:${activity._id}`,
      attemptedAt: activity.acceptedAt ?? activity.createdAt,
    });
  }
  return { inputs, isDone: page.isDone, continueCursor: page.continueCursor };
}

async function backfillDemoConfirmations(ctx: MutationCtx, cursor: string | null): Promise<BackfillPage> {
  const page = await ctx.db.query("crm_demos").paginate({ numItems: BACKFILL_BATCH_SIZE, cursor });
  const inputs: EmailAttemptInput[] = [];
  for (const demo of page.page) {
    const email = demo.confirmationEmail;
    if (!email || (email.status !== "sent" && email.status !== "failed")) continue;
    inputs.push(
      await demoConfirmationAttempt(ctx, demo, email, {
        status: email.status,
        sourceRef: demoConfirmationSourceRef(demo._id, email),
        providerEmailId: email.providerEmailId,
        errorMessage: email.status === "failed" ? email.error : undefined,
        attemptedAt: email.sentAt ?? email.claimedAt ?? demo.updatedAt,
      }),
    );
  }
  return { inputs, isDone: page.isDone, continueCursor: page.continueCursor };
}

async function backfillCalendarInvitations(ctx: MutationCtx, cursor: string | null): Promise<BackfillPage> {
  const page = await ctx.db
    .query("calendar_meeting_invitations")
    .paginate({ numItems: BACKFILL_BATCH_SIZE, cursor });
  const inputs: EmailAttemptInput[] = [];
  for (const invitation of page.page) inputs.push(await calendarInvitationAttempt(ctx, invitation, {}));
  return { inputs, isDone: page.isDone, continueCursor: page.continueCursor };
}

function auditTargetLabel(detail: string) {
  const match = /emailed (.+?)\.?$/.exec(detail) ?? / for (.+?)\.?$/.exec(detail);
  return match?.[1]?.trim() || undefined;
}

async function backfillAuditEvents(
  ctx: MutationCtx,
  eventType: AuditEmailEventType,
  cursor: string | null,
): Promise<BackfillPage> {
  const page = await ctx.db
    .query("audit_events")
    .withIndex("by_eventType", (q) => q.eq("eventType", eventType))
    .paginate({ numItems: BACKFILL_BATCH_SIZE, cursor });
  const kind = AUDIT_EMAIL_EVENT_KINDS[eventType];
  const inputs: EmailAttemptInput[] = [];
  for (const event of page.page) {
    const data = (event.data ?? {}) as Record<string, unknown>;
    const metadata = (event.metadata ?? {}) as Record<string, unknown>;
    // Bulk sends and demo confirmations are backfilled from their own tables.
    if (data.bulkEmailId || metadata.source === "tasks-bulk-email" || data.demoId) continue;
    const emailId = text(data.providerEmailId) ?? text(data.emailId);
    const sender = await resolveSender(ctx, event.actorUserId, {
      email: text(data.senderEmail),
      name: event.actorDisplayName,
    });
    inputs.push({
      kind,
      status: "sent",
      ...sender,
      recipientEmail: text(data.recipientEmail) ?? text(data.recipient) ?? "",
      subject: text(data.subject),
      targetType: event.aggregateType,
      targetId: event.aggregateId,
      targetLabel: auditTargetLabel(event.detail),
      // One-to-one paths store the @convex-dev/resend component email id; it is also the live sourceRef.
      componentEmailId: emailId,
      sourceRef: emailId ? `${kind}_email:${emailId}` : `audit:${event._id}`,
      attemptedAt: event.occurredAt,
    });
  }
  return { inputs, isDone: page.isDone, continueCursor: page.continueCursor };
}

export const backfillEmailLog = internalMutation({
  args: { source: v.optional(v.string()), cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({
    source: v.string(),
    processed: v.number(),
    written: v.number(),
    nextSource: v.union(v.string(), v.null()),
  }),
  handler: async (ctx, args) => {
    const source = args.source ?? EMAIL_LOG_BACKFILL_SOURCES[0];
    const sourceIndex = EMAIL_LOG_BACKFILL_SOURCES.indexOf(source);
    if (sourceIndex < 0) {
      throw new ConvexError(
        `Unknown email log backfill source "${source}". Use one of: ${EMAIL_LOG_BACKFILL_SOURCES.join(", ")}.`,
      );
    }
    const cursor = args.cursor ?? null;
    const page =
      source === "bulk_messages"
        ? await backfillBulkMessages(ctx, cursor)
        : source === "forecast_activities"
          ? await backfillForecastActivities(ctx, cursor)
          : source === "demo_confirmations"
            ? await backfillDemoConfirmations(ctx, cursor)
            : source === "calendar_invitations"
              ? await backfillCalendarInvitations(ctx, cursor)
              : await backfillAuditEvents(ctx, source.slice("audit:".length) as AuditEmailEventType, cursor);

    const timeZone = await getWorkspaceTimeZone(ctx);
    let written = 0;
    for (const input of page.inputs) {
      const existing = await ctx.db
        .query("crm_email_log")
        .withIndex("by_sourceRef", (q) => q.eq("sourceRef", input.sourceRef.slice(0, 300)))
        .first();
      // Live rows carry richer details (merged subject, Resend error code); never overwrite them.
      if (existing) continue;
      await writeEmailAttempt(ctx, input, timeZone);
      written += 1;
    }

    const nextSource = page.isDone ? (EMAIL_LOG_BACKFILL_SOURCES[sourceIndex + 1] ?? null) : source;
    console.log(
      `Email log backfill: ${source} batch wrote ${written} of ${page.inputs.length} attempts` +
        (nextSource ? `; continuing with ${nextSource}.` : "; backfill complete."),
    );
    if (nextSource) {
      await ctx.scheduler.runAfter(0, internal.emailLog.backfillEmailLog, {
        source: nextSource,
        cursor: page.isDone ? null : page.continueCursor,
      });
    }
    return { source, processed: page.inputs.length, written, nextSource };
  },
});

// Backfill progress check: log rows per kind and status (scans at most 20,000 rows).
export const countEmailLog = internalQuery({
  args: {},
  handler: async (ctx) => {
    const counts: Record<string, { sent: number; failed: number }> = {};
    let total = 0;
    for await (const row of ctx.db.query("crm_email_log")) {
      total += 1;
      counts[row.kind] ??= { sent: 0, failed: 0 };
      counts[row.kind][row.status] += 1;
      if (total >= 20_000) return { total, truncated: true, counts };
    }
    return { total, truncated: false, counts };
  },
});
