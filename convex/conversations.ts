// Conversations: recorded meetings and calls with their transcript, AI summary and playbook scorecard.
// Recordings arrive from connectors (Fathom first, see fathomActions.ts and http.ts); each one is
// matched to a lead or contact by attendee email and queued for AI processing (conversationActions.ts).
//
// Visibility: admins and sales managers see every conversation; everyone else sees their own.
import { getAuthUserId } from "@convex-dev/auth/server";
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { dateKeyInTimeZone } from "./activityCounters";
import { resolveChatModelId } from "./ai/settings.lib";
import { conversationPool } from "./conversationPool";
import {
  candidateEmails,
  compactTranscript,
  formatDuration,
  normalizePlaybookCriteria,
  type TranscriptSegment,
} from "./conversations.lib";
import {
  actionItemValidator,
  participantValidator,
  scorecardValidator,
  sentimentValidator,
  transcriptSegmentValidator,
} from "./conversationValidators";
import { getWorkspaceTimeZone } from "./leads";
import { isRecordArchived } from "./recordArchive.lib";
import { logMeetingOnRecord, resolveMeetingRecord, type ResolvedMeetingRecord } from "./recordedMeetings";

// ---------------------------------------------------------------------------------------------------
// Access

/** The signed-in user, or (for the AI assistant) the given server-derived user, if active. */
export async function requireConversationUser(ctx: QueryCtx | MutationCtx, forUserId?: Id<"users">) {
  const userId = forUserId ?? (await getAuthUserId(ctx));
  if (!userId) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

export function canSeeAllConversations(user: Doc<"users">) {
  return user.profileKey === "admin" || user.profileKey === "sales_manager";
}

export function canViewConversation(user: Doc<"users">, conversation: Doc<"crm_conversations">) {
  return canSeeAllConversations(user) || conversation.ownerUserId === user._id;
}

function canEditPlaybook(user: Doc<"users">) {
  return user.profileKey === "admin" || user.profileKey === "sales_manager";
}

export async function requireVisibleConversation(
  ctx: QueryCtx | MutationCtx,
  conversationId: Id<"crm_conversations">,
  forUserId?: Id<"users">,
) {
  const user = await requireConversationUser(ctx, forUserId);
  const conversation = await ctx.db.get(conversationId);
  if (!conversation || !canViewConversation(user, conversation)) {
    throw new ConvexError("That conversation no longer exists or you can't see it.");
  }
  return { user, conversation };
}

// ---------------------------------------------------------------------------------------------------
// Reading

export const listConversations = query({
  args: { paginationOpts: paginationOptsValidator, scope: v.union(v.literal("mine"), v.literal("all")) },
  handler: async (ctx, args) => {
    const user = await requireConversationUser(ctx);
    if (args.scope === "all" && canSeeAllConversations(user)) {
      return await ctx.db.query("crm_conversations").withIndex("by_startedAt").order("desc").paginate(args.paginationOpts);
    }
    return await ctx.db
      .query("crm_conversations")
      .withIndex("by_ownerUserId_and_startedAt", (q) => q.eq("ownerUserId", user._id))
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const getConversationViewer = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireConversationUser(ctx);
    return { canSeeAll: canSeeAllConversations(user), canEditPlaybook: canEditPlaybook(user) };
  },
});

export const getConversation = query({
  // A string, not v.id: the id can come from a ?conversation= link and a bad one just shows "not found".
  args: { conversationId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireConversationUser(ctx);
    const conversationId = ctx.db.normalizeId("crm_conversations", args.conversationId);
    const conversation = conversationId ? await ctx.db.get(conversationId) : null;
    if (!conversation || !canViewConversation(user, conversation)) return null;
    const transcript = await ctx.db
      .query("crm_conversation_transcripts")
      .withIndex("by_conversationId", (q) => q.eq("conversationId", conversation._id))
      .unique();
    return {
      conversation,
      segments: transcript?.segments ?? [],
      truncated: transcript?.truncated ?? false,
      canManage: canViewConversation(user, conversation),
      canDelete: user.profileKey === "admin" || conversation.ownerUserId === user._id,
    };
  },
});

/** The latest conversations linked to one lead or contact (shown on its detail drawer). */
export const listRecordConversations = query({
  args: { leadId: v.optional(v.id("crm_leads")), contactId: v.optional(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    const user = await requireConversationUser(ctx);
    const rows = args.leadId
      ? await ctx.db
          .query("crm_conversations")
          .withIndex("by_leadId_and_startedAt", (q) => q.eq("leadId", args.leadId))
          .order("desc")
          .take(25)
      : args.contactId
        ? await ctx.db
            .query("crm_conversations")
            .withIndex("by_contactId_and_startedAt", (q) => q.eq("contactId", args.contactId))
            .order("desc")
            .take(25)
        : [];
    return rows.filter((row) => canViewConversation(user, row));
  },
});

// ---------------------------------------------------------------------------------------------------
// Linking to a lead or contact

export function leadLabel(lead: Doc<"crm_leads">) {
  const person = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.contactName || lead.name;
  return lead.company && person && person !== lead.company ? `${person} · ${lead.company}` : lead.company || person;
}

/** The first lead (or, failing that, contact) whose email matches one of the meeting's guests. */
async function findRecordForEmails(ctx: MutationCtx, emails: string[]) {
  for (const email of emails) {
    const leads = await ctx.db
      .query("crm_leads")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(5);
    const lead = leads.find((row) => !isRecordArchived(row));
    if (lead) return { leadId: lead._id, linkedLabel: leadLabel(lead) };
  }
  for (const email of emails) {
    const contacts = await ctx.db
      .query("crm_contacts")
      .withIndex("by_email", (q) => q.eq("email", email))
      .take(5);
    const contact = contacts.find((row) => !isRecordArchived(row));
    if (!contact) continue;
    const lead = (
      await ctx.db
        .query("crm_leads")
        .withIndex("by_sourceContactId", (q) => q.eq("sourceContactId", contact._id))
        .take(5)
    ).find((row) => !isRecordArchived(row));
    if (lead) return { leadId: lead._id, linkedLabel: leadLabel(lead) };
    return { contactId: contact._id, linkedLabel: contact.fullName };
  }
  return null;
}

function conversationNote(conversation: Doc<"crm_conversations">) {
  const parts = [
    `${conversation.kind === "call" ? "Call" : "Meeting"} recorded: ${conversation.title}${
      conversation.durationSec ? ` (${formatDuration(conversation.durationSec)})` : ""
    }`,
  ];
  if (conversation.summary) parts.push(conversation.summary);
  if (conversation.actionItems?.length) {
    parts.push(`Action items:\n${conversation.actionItems.map((item) => `- ${item.text}`).join("\n")}`);
  }
  if (conversation.scorecard) {
    parts.push(`Playbook score: ${conversation.scorecard.totalScore}% (${conversation.scorecard.playbookName})`);
  }
  return parts.join("\n\n");
}

/** Writes the finished summary onto the linked lead's or contact's activity history, once. */
async function logToLinkedRecord(ctx: MutationCtx, conversationId: Id<"crm_conversations">) {
  const conversation = await ctx.db.get(conversationId);
  if (!conversation || conversation.status !== "done" || conversation.loggedToRecordAt) return;
  let record: ResolvedMeetingRecord | null = null;
  if (conversation.leadId) {
    const lead = await ctx.db.get(conversation.leadId);
    if (lead && !isRecordArchived(lead)) record = { kind: "lead", id: lead._id, label: leadLabel(lead), leadId: lead._id };
  } else if (conversation.contactId) {
    const contact = await ctx.db.get(conversation.contactId);
    if (contact && !isRecordArchived(contact)) {
      record = { kind: "contact", id: contact._id, label: contact.fullName, leadId: null };
    }
  }
  if (!record) return;
  const timeZone = await getWorkspaceTimeZone(ctx);
  const startedAt = new Date(conversation.startedAt);
  await logMeetingOnRecord(ctx, record, {
    salesperson: { userId: conversation.ownerUserId, name: conversation.ownerName },
    activityDate: dateKeyInTimeZone(startedAt, timeZone),
    note: conversationNote(conversation),
    occurredAt: startedAt.toISOString(),
    timeZone,
  });
  await ctx.db.patch(conversation._id, { loggedToRecordAt: new Date().toISOString() });
}

const linkRecordValidator = v.union(
  v.null(),
  v.object({ kind: v.union(v.literal("lead"), v.literal("contact")), id: v.string() }),
);

export const linkConversation = mutation({
  args: { conversationId: v.id("crm_conversations"), record: linkRecordValidator },
  handler: async (ctx, args) => {
    const { user, conversation } = await requireVisibleConversation(ctx, args.conversationId);
    return linkConversationAsActor(ctx, user, conversation, args.record);
  },
});

/** Link (or unlink, with null) a conversation the user can see. Also used by the AI assistant. */
export async function linkConversationAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  conversation: Doc<"crm_conversations">,
  recordRef: { kind: "lead" | "contact"; id: string } | null,
): Promise<null> {
  if (!recordRef) {
    await ctx.db.patch(conversation._id, {
      leadId: undefined,
      contactId: undefined,
      linkedLabel: undefined,
      updatedAt: new Date().toISOString(),
    });
    return null;
  }
  const record = await resolveMeetingRecord(ctx, user, recordRef);
  if (record.kind === "deal") throw new ConvexError("Link the conversation to a lead or contact.");
  await ctx.db.patch(conversation._id, {
    leadId: record.kind === "lead" ? record.id : undefined,
    contactId: record.kind === "contact" ? record.id : undefined,
    linkedLabel: record.label,
    // A newly linked record gets the summary on its activity history too.
    loggedToRecordAt: undefined,
    updatedAt: new Date().toISOString(),
  });
  await logToLinkedRecord(ctx, conversation._id);
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Processing (AI summary and playbook scoring through the workpool)

async function enqueueProcessing(ctx: MutationCtx, conversationId: Id<"crm_conversations">) {
  await conversationPool.enqueueAction(
    ctx,
    internal.conversationActions.processConversation,
    { conversationId },
    { onComplete: internal.conversations.onProcessComplete, context: conversationId },
  );
}

export const reprocessConversation = mutation({
  args: { conversationId: v.id("crm_conversations") },
  handler: async (ctx, args) => {
    const { conversation } = await requireVisibleConversation(ctx, args.conversationId);
    return reprocessConversationAsActor(ctx, conversation);
  },
});

/** Queue the AI summary and playbook score again. Also used by the AI assistant. */
export async function reprocessConversationAsActor(ctx: MutationCtx, conversation: Doc<"crm_conversations">): Promise<null> {
  if (conversation.status === "pending" || conversation.status === "processing") {
    throw new ConvexError("This conversation is already being processed.");
  }
  await ctx.db.patch(conversation._id, {
    status: "pending",
    errorMessage: undefined,
    updatedAt: new Date().toISOString(),
  });
  await enqueueProcessing(ctx, conversation._id);
  return null;
}

export const deleteConversation = mutation({
  args: { conversationId: v.id("crm_conversations") },
  handler: async (ctx, args) => {
    const { user, conversation } = await requireVisibleConversation(ctx, args.conversationId);
    if (user.profileKey !== "admin" && conversation.ownerUserId !== user._id) {
      throw new ConvexError("Only the person who recorded it or an admin can delete a conversation.");
    }
    const transcripts = await ctx.db
      .query("crm_conversation_transcripts")
      .withIndex("by_conversationId", (q) => q.eq("conversationId", conversation._id))
      .take(10);
    for (const transcript of transcripts) await ctx.db.delete(transcript._id);
    await ctx.db.delete(conversation._id);
    return null;
  },
});

export const getProcessingInput = internalQuery({
  args: { conversationId: v.id("crm_conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return null;
    const transcript = await ctx.db
      .query("crm_conversation_transcripts")
      .withIndex("by_conversationId", (q) => q.eq("conversationId", conversation._id))
      .unique();
    const playbook = await ctx.db
      .query("crm_sales_playbooks")
      .withIndex("by_isActive", (q) => q.eq("isActive", true))
      .first();
    const company = await ctx.db.query("ai_settings").first();
    return {
      conversation,
      segments: (transcript?.segments ?? []) as TranscriptSegment[],
      playbook: playbook && playbook.criteria.length > 0 ? playbook : null,
      modelId: resolveChatModelId(company, null),
    };
  },
});

export const markProcessing = internalMutation({
  args: { conversationId: v.id("crm_conversations") },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation) return null;
    await ctx.db.patch(conversation._id, { status: "processing", updatedAt: new Date().toISOString() });
    return null;
  },
});

export const saveAnalysis = internalMutation({
  args: {
    conversationId: v.id("crm_conversations"),
    summary: v.string(),
    keyPoints: v.array(v.string()),
    actionItems: v.array(actionItemValidator),
    sentiment: sentimentValidator,
    nextSteps: v.optional(v.string()),
    scorecard: v.optional(scorecardValidator),
    aiModelId: v.string(),
  },
  handler: async (ctx, { conversationId, ...analysis }) => {
    const conversation = await ctx.db.get(conversationId);
    if (!conversation) return null;
    const now = new Date().toISOString();
    await ctx.db.patch(conversationId, {
      ...analysis,
      status: "done",
      errorMessage: undefined,
      processedAt: now,
      updatedAt: now,
    });
    await logToLinkedRecord(ctx, conversationId);
    return null;
  },
});

export const onProcessComplete = internalMutation({
  args: vOnCompleteArgs(v.id("crm_conversations")),
  handler: async (ctx, { context: conversationId, result }) => {
    if (result.kind === "success") return null;
    const conversation = await ctx.db.get(conversationId);
    if (!conversation || conversation.status === "done") return null;
    const message =
      result.kind === "failed"
        ? result.error.replace(/^Uncaught (ConvexError|Error): /, "").slice(0, 500)
        : "Processing was cancelled.";
    await ctx.db.patch(conversationId, {
      status: "failed",
      errorMessage: message || "The AI summary failed.",
      updatedAt: new Date().toISOString(),
    });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------------
// Sales playbook

export const getActivePlaybook = query({
  args: {},
  handler: async (ctx) => {
    await requireConversationUser(ctx);
    return await ctx.db
      .query("crm_sales_playbooks")
      .withIndex("by_isActive", (q) => q.eq("isActive", true))
      .first();
  },
});

export const savePlaybook = mutation({
  args: {
    name: v.string(),
    instructions: v.string(),
    criteria: v.array(
      v.object({ id: v.optional(v.string()), name: v.string(), description: v.string(), weight: v.number() }),
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireConversationUser(ctx);
    if (!canEditPlaybook(user)) throw new ConvexError("Only admins and sales managers can edit the playbook.");
    const name = args.name.trim().slice(0, 120) || "Sales playbook";
    const criteria = normalizePlaybookCriteria(args.criteria);
    if (criteria.length === 0) throw new ConvexError("Add at least one criterion.");
    const now = new Date().toISOString();
    const current = await ctx.db
      .query("crm_sales_playbooks")
      .withIndex("by_isActive", (q) => q.eq("isActive", true))
      .first();
    const fields = {
      name,
      instructions: args.instructions.trim().slice(0, 4000),
      criteria,
      updatedAt: now,
      updatedByUserId: user._id,
    };
    if (current) {
      await ctx.db.patch(current._id, { ...fields, version: current.version + 1 });
      return current._id;
    }
    return await ctx.db.insert("crm_sales_playbooks", { ...fields, isActive: true, version: 1, createdAt: now });
  },
});

// ---------------------------------------------------------------------------------------------------
// Fathom connector (the webhook itself is in http.ts, setup in fathomActions.ts)

export const getFathomConnection = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireConversationUser(ctx);
    const connection = await ctx.db
      .query("fathom_connections")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .first();
    if (!connection || connection.status !== "active") return null;
    return {
      connectedAt: connection.connectedAt,
      lastEventAt: connection.lastEventAt ?? null,
      eventsReceived: connection.eventsReceived,
    };
  },
});

export const getActiveUserForAction = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    return user && user.status === "active" ? { _id: user._id } : null;
  },
});

export const getFathomConnectionForUser = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("fathom_connections")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
  },
});

export const getFathomConnectionByToken = internalQuery({
  args: { routeToken: v.string() },
  handler: async (ctx, args) => {
    const connection = await ctx.db
      .query("fathom_connections")
      .withIndex("by_routeToken", (q) => q.eq("routeToken", args.routeToken))
      .first();
    if (!connection || connection.status !== "active") return null;
    return { _id: connection._id, webhookSecret: connection.webhookSecret };
  },
});

export const saveFathomConnection = internalMutation({
  args: {
    userId: v.id("users"),
    routeToken: v.string(),
    webhookId: v.string(),
    webhookSecret: v.string(),
    encryptedApiKey: v.string(),
  },
  handler: async (ctx, args) => {
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("fathom_connections")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    const fields = {
      status: "active" as const,
      routeToken: args.routeToken,
      webhookId: args.webhookId,
      webhookSecret: args.webhookSecret,
      encryptedApiKey: args.encryptedApiKey,
      connectedAt: now,
      disconnectedAt: undefined,
    };
    if (existing) {
      await ctx.db.patch(existing._id, fields);
      return null;
    }
    await ctx.db.insert("fathom_connections", { ...fields, userId: args.userId, eventsReceived: 0 });
    return null;
  },
});

export const markFathomDisconnected = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const connection = await ctx.db
      .query("fathom_connections")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .first();
    if (!connection) return null;
    // The secret and key are wiped so nothing can be verified or called with them again.
    await ctx.db.patch(connection._id, {
      status: "disconnected",
      disconnectedAt: new Date().toISOString(),
      webhookSecret: "",
      encryptedApiKey: "",
    });
    return null;
  },
});

const meetingValidator = v.object({
  externalId: v.string(),
  title: v.string(),
  startedAt: v.number(),
  durationSec: v.optional(v.number()),
  meetingUrl: v.optional(v.string()),
  shareUrl: v.optional(v.string()),
  recordedByEmail: v.optional(v.string()),
  participants: v.array(participantValidator),
  segments: v.array(transcriptSegmentValidator),
  providerSummary: v.optional(v.string()),
  providerActionItems: v.array(v.object({ text: v.string(), assignee: v.optional(v.string()) })),
});

export type NewConversationInput = {
  source: Doc<"crm_conversations">["source"];
  externalId: string;
  owner: Doc<"users">;
  title: string;
  startedAt: number;
  durationSec?: number;
  meetingUrl?: string;
  shareUrl?: string;
  participants: Array<{ name?: string; email?: string; isExternal?: boolean }>;
  segments: TranscriptSegment[];
  providerSummary?: string;
  providerActionItems?: Array<{ text: string; assignee?: string }>;
  recorderEmail?: string;
  /** A record the meeting is already known to be with (e.g. the lead a CRM meeting was booked for). */
  link?: { leadId?: Id<"crm_leads">; contactId?: Id<"crm_contacts">; linkedLabel: string } | null;
};

/**
 * Stores one recorded conversation once per (source, externalId), links it to a lead or contact
 * (the given link, else by guest email) and queues the AI summary. Shared by every connector.
 */
export async function createConversation(ctx: MutationCtx, input: NewConversationInput) {
  const existing = await ctx.db
    .query("crm_conversations")
    .withIndex("by_source_and_externalId", (q) => q.eq("source", input.source).eq("externalId", input.externalId))
    .first();
  if (existing) return existing._id;

  const now = new Date().toISOString();
  const match =
    input.link ??
    (await findRecordForEmails(ctx, candidateEmails(input.participants, input.recorderEmail ?? input.owner.email)));
  const transcript = compactTranscript(input.segments);
  const hasTranscript = transcript.segments.length > 0;
  const conversationId = await ctx.db.insert("crm_conversations", {
    kind: "meeting",
    source: input.source,
    externalId: input.externalId,
    ownerUserId: input.owner._id,
    ownerName: input.owner.fullName,
    title: input.title,
    startedAt: input.startedAt,
    durationSec: input.durationSec,
    meetingUrl: input.meetingUrl,
    shareUrl: input.shareUrl,
    participants: input.participants,
    leadId: match?.leadId,
    contactId: match?.contactId,
    linkedLabel: match?.linkedLabel,
    status: hasTranscript ? "pending" : "failed",
    errorMessage: hasTranscript ? undefined : "No transcript was received for this meeting.",
    providerSummary: input.providerSummary,
    actionItems: input.providerActionItems?.length
      ? input.providerActionItems.map((item) => ({ text: item.text, owner: item.assignee }))
      : undefined,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("crm_conversation_transcripts", {
    conversationId,
    segments: transcript.segments,
    truncated: transcript.truncated,
  });
  if (hasTranscript) await enqueueProcessing(ctx, conversationId);
  return conversationId;
}

/** Stores one Fathom meeting (once per recording), links it to a lead or contact and queues the AI. */
export const ingestFathomMeeting = internalMutation({
  args: { connectionId: v.id("fathom_connections"), meeting: meetingValidator },
  handler: async (ctx, { connectionId, meeting }) => {
    const connection = await ctx.db.get(connectionId);
    if (!connection || connection.status !== "active") return null;
    const owner = await ctx.db.get(connection.userId);
    if (!owner || owner.status !== "active") return null;
    await ctx.db.patch(connection._id, {
      lastEventAt: new Date().toISOString(),
      eventsReceived: connection.eventsReceived + 1,
    });
    return await createConversation(ctx, {
      source: "fathom",
      externalId: meeting.externalId,
      owner,
      title: meeting.title,
      startedAt: meeting.startedAt,
      durationSec: meeting.durationSec,
      meetingUrl: meeting.meetingUrl,
      shareUrl: meeting.shareUrl,
      participants: meeting.participants,
      segments: meeting.segments,
      providerSummary: meeting.providerSummary,
      providerActionItems: meeting.providerActionItems,
      recorderEmail: meeting.recordedByEmail,
    });
  },
});
