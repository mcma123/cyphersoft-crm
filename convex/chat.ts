// Team Messages: Slack-style channels, direct messages and threads inside the CRM.
// Rules live in chat.lib.ts. Every function resolves the user with requireChatUser; the *AsActor
// helpers are shared with the AI assistant tools (convex/ai/chatTools.ts).
import { getAuthUserId } from "@convex-dev/auth/server";
import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { appendAdminAuditEvent } from "./adminAudit.lib";
import { crmAppOrigin } from "./appUrl";
import {
  CHAT_GROUP_DM_MAX,
  CHAT_MAX_ATTACHMENTS,
  CHAT_MAX_RECORDS,
  CHAT_MENTION_EMAIL_DELAY_MS,
  GENERAL_CHANNEL,
  canDeleteMessage,
  canEditMessage,
  canManageChannel,
  canPostInChannel,
  canSeeChannel,
  canViewChatRecord,
  channelNameError,
  dmKeyFor,
  isOnline,
  isSingleEmoji,
  messageBodyError,
  messagePreview,
  normalizeChannelName,
  parseMentions,
  recordPath,
  validateChatFile,
  type ChatRecordType,
} from "./chat.lib";
import { chatMentionEmail } from "./notificationEmails.lib";
import { scheduleNotification } from "./notificationEmails";

type Ctx = QueryCtx | MutationCtx;

const chatRateLimiter = new RateLimiter(components.rateLimiter, {
  chatSend: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 30 },
});

const UNREAD_SCAN = 100;

export async function requireChatUser(ctx: Ctx, forUserId?: Id<"users">) {
  const userId = forUserId ?? (await getAuthUserId(ctx));
  if (!userId) throw new ConvexError("You must be signed in.");
  const user = await ctx.db.get(userId);
  if (!user || user.status !== "active") throw new ConvexError("Your account is not active.");
  return user;
}

function viewerOf(user: Doc<"users">) {
  return { id: user._id as string, profileKey: user.profileKey };
}

async function membershipOf(ctx: Ctx, channelId: Id<"chat_channels">, userId: Id<"users">) {
  return await ctx.db
    .query("chat_members")
    .withIndex("by_channel_user", (q) => q.eq("channelId", channelId).eq("userId", userId))
    .unique();
}

async function channelMembers(ctx: Ctx, channelId: Id<"chat_channels">) {
  return await ctx.db
    .query("chat_members")
    .withIndex("by_channel", (q) => q.eq("channelId", channelId))
    .take(500);
}

/** The channel if the user may see it, with their membership (null for a public non-member). */
export async function requireVisibleChannel(
  ctx: Ctx,
  user: Doc<"users">,
  channelId: Id<"chat_channels">,
) {
  const channel = await ctx.db.get(channelId);
  if (!channel) throw new ConvexError("That channel no longer exists.");
  const member = await membershipOf(ctx, channelId, user._id);
  if (!canSeeChannel(channel, Boolean(member)))
    throw new ConvexError("You're not in that conversation.");
  return { channel, member };
}

async function presenceOf(ctx: Ctx, userId: Id<"users">) {
  const row = await ctx.db
    .query("user_presence")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
  return row?.lastSeenAt ?? null;
}

function publicUser(user: Doc<"users">, lastSeenAt: number | null, now: number) {
  return {
    _id: user._id,
    fullName: user.fullName,
    username: user.username,
    initials: user.initials,
    image: user.image ?? null,
    online: isOnline(lastSeenAt, now),
  };
}

async function audit(
  ctx: MutationCtx,
  user: Doc<"users">,
  eventType:
    | "chat.channel_created"
    | "chat.channel_archived"
    | "chat.members_added"
    | "chat.message_removed",
  aggregateId: string,
  detail: string,
  data?: Record<string, unknown>,
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: user._id,
    actorDisplayName: user.fullName,
    eventType,
    aggregateType: "chat",
    aggregateId,
    detail,
    data: data ?? null,
  });
}

// ---------------------------------------------------------------------------------------------------
// Sidebar, unread counts

type UnreadCounts = { unread: number; mentions: number };

async function unreadFor(
  ctx: Ctx,
  channel: Doc<"chat_channels">,
  member: Doc<"chat_members">,
  userId: Id<"users">,
): Promise<UnreadCounts> {
  if (channel.lastMessageAt <= member.lastReadAt) return { unread: 0, mentions: 0 };
  const recent = await ctx.db
    .query("chat_messages")
    .withIndex("by_channel", (q) =>
      q.eq("channelId", channel._id).gt("_creationTime", member.lastReadAt),
    )
    .take(UNREAD_SCAN);
  let unread = 0;
  let mentions = 0;
  for (const message of recent) {
    if (message.authorUserId === userId || message.deletedAt) continue;
    if (!message.parentMessageId) unread += 1;
    const mentioned =
      channel.kind === "dm" || message.mentionsChannel || message.mentionUserIds.includes(userId);
    if (mentioned) mentions += 1;
  }
  return { unread, mentions };
}

function channelTitle(channel: Doc<"chat_channels">, others: Array<{ fullName: string }>): string {
  if (channel.kind !== "dm") return channel.name ?? "channel";
  if (others.length === 0) return "Just you";
  return others.map((person) => person.fullName).join(", ");
}

export async function sidebarFor(ctx: Ctx, user: Doc<"users">) {
  const now = Date.now();
  const memberships = await ctx.db
    .query("chat_members")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .take(300);
  const channels = [];
  const dms = [];
  let totalUnread = 0;
  let totalMentions = 0;
  for (const member of memberships) {
    const channel = await ctx.db.get(member.channelId);
    if (!channel || channel.archivedAt) continue;
    const counts = await unreadFor(ctx, channel, member, user._id);
    totalMentions += counts.mentions;
    if (!member.muted) totalUnread += counts.unread;
    if (channel.kind === "dm") {
      const others = [];
      for (const row of await channelMembers(ctx, channel._id)) {
        if (row.userId === user._id) continue;
        const person = await ctx.db.get(row.userId);
        if (person) others.push(publicUser(person, await presenceOf(ctx, person._id), now));
      }
      dms.push({
        _id: channel._id,
        kind: channel.kind,
        title: channelTitle(channel, others),
        members: others,
        lastMessageAt: channel.lastMessageAt,
        muted: Boolean(member.muted),
        ...counts,
      });
    } else {
      channels.push({
        _id: channel._id,
        kind: channel.kind,
        title: channel.name ?? "channel",
        topic: channel.topic ?? null,
        lastMessageAt: channel.lastMessageAt,
        muted: Boolean(member.muted),
        ...counts,
      });
    }
  }
  channels.sort((a, b) => a.title.localeCompare(b.title));
  dms.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
  return {
    me: {
      _id: user._id,
      fullName: user.fullName,
      initials: user.initials,
      profileKey: user.profileKey,
    },
    channels,
    dms: dms.slice(0, 40),
    totals: { unread: totalUnread, mentions: totalMentions },
  };
}

export const sidebar = query({
  args: {},
  handler: async (ctx) => sidebarFor(ctx, await requireChatUser(ctx)),
});

/** For the navigation badge and the top bar: unread messages (not muted) and mentions. */
export const unreadTotal = query({
  args: {},
  handler: async (ctx): Promise<UnreadCounts> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { unread: 0, mentions: 0 };
    const user = await ctx.db.get(userId);
    if (!user || user.status !== "active") return { unread: 0, mentions: 0 };
    const memberships = await ctx.db
      .query("chat_members")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(300);
    const total = { unread: 0, mentions: 0 };
    for (const member of memberships) {
      const channel = await ctx.db.get(member.channelId);
      if (!channel || channel.archivedAt) continue;
      const counts = await unreadFor(ctx, channel, member, userId);
      total.mentions += counts.mentions;
      if (!member.muted) total.unread += counts.unread;
    }
    return total;
  },
});

/** Latest message that mentions the user or is a DM to them (drives the "new mention" toast). */
export const latestMention = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const memberships = await ctx.db
      .query("chat_members")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(300);
    let best: { message: Doc<"chat_messages">; channel: Doc<"chat_channels"> } | null = null;
    for (const member of memberships) {
      const channel = await ctx.db.get(member.channelId);
      if (!channel || channel.archivedAt || channel.lastMessageAt <= member.lastReadAt) continue;
      const recent = await ctx.db
        .query("chat_messages")
        .withIndex("by_channel", (q) =>
          q.eq("channelId", channel._id).gt("_creationTime", member.lastReadAt),
        )
        .order("desc")
        .take(20);
      const hit = recent.find(
        (message) =>
          message.authorUserId !== userId &&
          !message.deletedAt &&
          (channel.kind === "dm" ||
            message.mentionsChannel ||
            message.mentionUserIds.includes(userId)),
      );
      if (hit && (!best || hit._creationTime > best.message._creationTime))
        best = { message: hit, channel };
    }
    if (!best) return null;
    const author = await ctx.db.get(best.message.authorUserId);
    return {
      messageId: best.message._id,
      channelId: best.channel._id,
      parentMessageId: best.message.parentMessageId ?? null,
      isDirect: best.channel.kind === "dm",
      where: best.channel.kind === "dm" ? "a direct message" : `#${best.channel.name}`,
      authorName: author?.fullName ?? "Someone",
      preview: messagePreview(best.message.body, 90),
    };
  },
});

export const browseChannels = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireChatUser(ctx);
    const channels = await ctx.db
      .query("chat_channels")
      .withIndex("by_kind", (q) => q.eq("kind", "public"))
      .take(300);
    const rows = [];
    for (const channel of channels) {
      if (channel.archivedAt) continue;
      const members = await channelMembers(ctx, channel._id);
      rows.push({
        _id: channel._id,
        name: channel.name ?? "channel",
        topic: channel.topic ?? null,
        description: channel.description ?? null,
        memberCount: members.length,
        isMember: members.some((member) => member.userId === user._id),
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const channel = query({
  args: { channelId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const channelId = ctx.db.normalizeId("chat_channels", args.channelId);
    if (!channelId) return null;
    const channel = await ctx.db.get(channelId);
    if (!channel) return null;
    const member = await membershipOf(ctx, channelId, user._id);
    if (!canSeeChannel(channel, Boolean(member))) return null;
    const now = Date.now();
    const members = [];
    for (const row of await channelMembers(ctx, channelId)) {
      const person = await ctx.db.get(row.userId);
      if (person && person.status === "active")
        members.push({
          ...publicUser(person, await presenceOf(ctx, person._id), now),
          role: row.role,
        });
    }
    const others = members.filter((person) => person._id !== user._id);
    return {
      _id: channel._id,
      kind: channel.kind,
      title: channelTitle(channel, others),
      name: channel.name ?? null,
      topic: channel.topic ?? null,
      description: channel.description ?? null,
      archived: Boolean(channel.archivedAt),
      isGeneral: channel.kind === "public" && channel.name === GENERAL_CHANNEL,
      members,
      isMember: Boolean(member),
      muted: Boolean(member?.muted),
      lastReadAt: member?.lastReadAt ?? 0,
      canPost: canPostInChannel(channel, Boolean(member)),
      canManage: canManageChannel(channel, viewerOf(user), member?.role ?? null),
    };
  },
});

// ---------------------------------------------------------------------------------------------------
// Messages

async function resolveRecord(
  ctx: Ctx,
  viewer: Doc<"users">,
  ref: { type: ChatRecordType; id: string },
) {
  const base = { type: ref.type, id: ref.id };
  if (!canViewChatRecord(ref.type, viewer.profileKey))
    return {
      ...base,
      state: "restricted" as const,
      label: "Restricted record",
      detail: null,
      href: null,
    };
  let label: string | null = null;
  let detail: string | null = null;
  if (ref.type === "lead") {
    const id = ctx.db.normalizeId("crm_leads", ref.id);
    const lead = id ? await ctx.db.get(id) : null;
    if (lead) {
      label = lead.company || lead.name;
      detail = [lead.contactName || lead.name, lead.leadStatus || lead.status]
        .filter(Boolean)
        .join(" · ");
    }
  } else if (ref.type === "contact") {
    const id = ctx.db.normalizeId("crm_contacts", ref.id);
    const contact = id ? await ctx.db.get(id) : null;
    if (contact) {
      label = contact.fullName;
      detail = [contact.title, contact.email].filter(Boolean).join(" · ");
    }
  } else {
    const id = ctx.db.normalizeId("crm_tasks", ref.id);
    const task = id ? await ctx.db.get(id) : null;
    if (task) {
      label = task.title;
      detail = [task.status, task.dueDate ? `due ${task.dueDate}` : "", task.ownerName]
        .filter(Boolean)
        .join(" · ");
    }
  }
  if (!label)
    return {
      ...base,
      state: "missing" as const,
      label: "Record removed",
      detail: null,
      href: null,
    };
  return {
    ...base,
    state: "ok" as const,
    label,
    detail: detail || null,
    href: recordPath(ref.type, ref.id),
  };
}

export async function enrichMessages(
  ctx: Ctx,
  viewer: Doc<"users">,
  channel: Doc<"chat_channels">,
  messages: Doc<"chat_messages">[],
) {
  const users = new Map<string, Doc<"users"> | null>();
  const userById = async (id: Id<"users">) => {
    if (!users.has(id)) users.set(id, await ctx.db.get(id));
    return users.get(id) ?? null;
  };
  const rows = [];
  for (const message of messages) {
    const author = await userById(message.authorUserId);
    const deleted = Boolean(message.deletedAt);
    const reactionRows = deleted
      ? []
      : await ctx.db
          .query("chat_reactions")
          .withIndex("by_message", (q) => q.eq("messageId", message._id))
          .take(200);
    const grouped = new Map<
      string,
      { emoji: string; count: number; mine: boolean; names: string[] }
    >();
    for (const reaction of reactionRows) {
      const entry = grouped.get(reaction.emoji) ?? {
        emoji: reaction.emoji,
        count: 0,
        mine: false,
        names: [],
      };
      entry.count += 1;
      if (reaction.userId === viewer._id) entry.mine = true;
      if (entry.names.length < 10)
        entry.names.push((await userById(reaction.userId))?.fullName ?? "Someone");
      grouped.set(reaction.emoji, entry);
    }
    const attachments = [];
    if (!deleted) {
      for (const file of message.attachments) {
        attachments.push({
          storageId: file.storageId,
          name: file.name,
          contentType: file.contentType ?? null,
          size: file.size,
          url: await ctx.storage.getUrl(file.storageId),
        });
      }
    }
    const records = [];
    if (!deleted)
      for (const ref of message.recordRefs) records.push(await resolveRecord(ctx, viewer, ref));
    const replyFaces = [];
    for (const id of message.replyUserIds.slice(0, 5)) {
      const person = await userById(id);
      if (person)
        replyFaces.push({ _id: person._id, fullName: person.fullName, initials: person.initials });
    }
    rows.push({
      _id: message._id,
      createdAt: message._creationTime,
      channelId: message.channelId,
      parentMessageId: message.parentMessageId ?? null,
      author: {
        _id: message.authorUserId,
        fullName: author?.fullName ?? "Former user",
        initials: author?.initials ?? "?",
        image: author?.image ?? null,
      },
      body: deleted ? "" : message.body,
      deleted,
      edited: Boolean(message.editedAt),
      mentionsMe: message.mentionUserIds.includes(viewer._id) || Boolean(message.mentionsChannel),
      reactions: [...grouped.values()],
      attachments,
      records,
      replyCount: message.replyCount,
      lastReplyAt: message.lastReplyAt ?? null,
      replyFaces,
      canEdit: canEditMessage(message, viewerOf(viewer)),
      canDelete: canDeleteMessage(message, channel, viewerOf(viewer)),
    });
  }
  return rows;
}

export const listMessages = query({
  args: { channelId: v.id("chat_channels"), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const { channel } = await requireVisibleChannel(ctx, user, args.channelId);
    const result = await ctx.db
      .query("chat_messages")
      .withIndex("by_channel_parent", (q) =>
        q.eq("channelId", args.channelId).eq("parentMessageId", undefined),
      )
      .order("desc")
      .paginate(args.paginationOpts);
    return { ...result, page: await enrichMessages(ctx, user, channel, result.page) };
  },
});

export async function threadFor(ctx: Ctx, user: Doc<"users">, messageId: Id<"chat_messages">) {
  const parent = await ctx.db.get(messageId);
  if (!parent || parent.parentMessageId) return null;
  const { channel } = await requireVisibleChannel(ctx, user, parent.channelId);
  const replies = await ctx.db
    .query("chat_messages")
    .withIndex("by_parent", (q) => q.eq("parentMessageId", messageId))
    .take(500);
  const [enrichedParent] = await enrichMessages(ctx, user, channel, [parent]);
  return {
    channel,
    parent: enrichedParent,
    replies: await enrichMessages(ctx, user, channel, replies),
  };
}

export const listThread = query({
  args: { messageId: v.string() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const messageId = ctx.db.normalizeId("chat_messages", args.messageId);
    if (!messageId) return null;
    const thread = await threadFor(ctx, user, messageId);
    if (!thread) return null;
    return { channelId: thread.channel._id, parent: thread.parent, replies: thread.replies };
  },
});

export const searchMembers = query({
  args: { query: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireChatUser(ctx);
    const now = Date.now();
    const needle = (args.query ?? "").trim().toLowerCase();
    const users = await ctx.db
      .query("users")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(500);
    const matches = users
      .filter(
        (person) =>
          !needle ||
          person.fullName.toLowerCase().includes(needle) ||
          person.username.toLowerCase().includes(needle),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .slice(0, 30);
    const rows = [];
    for (const person of matches)
      rows.push(publicUser(person, await presenceOf(ctx, person._id), now));
    return rows;
  },
});

const RECORD_SCAN = 300;

export const searchRecords = query({
  args: { query: v.string() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const needle = args.query.trim().toLowerCase();
    if (needle.length < 2) return [];
    const has = (...values: Array<string | undefined | null>) =>
      values.some((value) => value?.toLowerCase().includes(needle));
    const rows: Array<{ type: ChatRecordType; id: string; label: string; detail: string }> = [];
    if (canViewChatRecord("lead", user.profileKey)) {
      const leads = await ctx.db.query("crm_leads").order("desc").take(RECORD_SCAN);
      for (const lead of leads) {
        if (lead.archivedAt || !has(lead.company, lead.name, lead.contactName, lead.email))
          continue;
        rows.push({
          type: "lead",
          id: lead._id,
          label: lead.company || lead.name,
          detail: lead.contactName || lead.name,
        });
        if (rows.filter((row) => row.type === "lead").length >= 6) break;
      }
    }
    if (canViewChatRecord("contact", user.profileKey)) {
      const contacts = await ctx.db.query("crm_contacts").order("desc").take(RECORD_SCAN);
      let count = 0;
      for (const contact of contacts) {
        if (contact.archivedAt || !has(contact.fullName, contact.email, contact.title)) continue;
        rows.push({
          type: "contact",
          id: contact._id,
          label: contact.fullName,
          detail: contact.title || contact.email,
        });
        if (++count >= 6) break;
      }
    }
    if (canViewChatRecord("task", user.profileKey)) {
      const tasks = await ctx.db.query("crm_tasks").order("desc").take(RECORD_SCAN);
      let count = 0;
      for (const task of tasks) {
        if (task.archivedAt || !has(task.title, task.ownerName, task.contactName)) continue;
        rows.push({
          type: "task",
          id: task._id,
          label: task.title,
          detail: `${task.status} · due ${task.dueDate}`,
        });
        if (++count >= 6) break;
      }
    }
    return rows;
  },
});

// ---------------------------------------------------------------------------------------------------
// Channels

async function addMember(
  ctx: MutationCtx,
  channelId: Id<"chat_channels">,
  userId: Id<"users">,
  role: "owner" | "member",
) {
  const existing = await membershipOf(ctx, channelId, userId);
  if (existing) return existing._id;
  const now = Date.now();
  return await ctx.db.insert("chat_members", {
    channelId,
    userId,
    role,
    lastReadAt: now,
    joinedAt: now,
  });
}

async function ensureGeneral(ctx: MutationCtx, user: Doc<"users">) {
  const existing = await ctx.db
    .query("chat_channels")
    .withIndex("by_name", (q) => q.eq("name", GENERAL_CHANNEL))
    .first();
  const now = Date.now();
  const channelId =
    existing?._id ??
    (await ctx.db.insert("chat_channels", {
      kind: "public",
      name: GENERAL_CHANNEL,
      topic: "Company-wide announcements and team chat",
      createdByUserId: user._id,
      lastMessageAt: now,
      createdAt: now,
    }));
  await addMember(ctx, channelId, user._id, "member");
  return channelId;
}

/** Called when Team Messages opens: makes sure #general exists and the user is in it. */
export const bootstrap = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireChatUser(ctx);
    return await ensureGeneral(ctx, user);
  },
});

export async function createChannelAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: { name: string; kind: "public" | "private"; topic?: string; memberIds?: Id<"users">[] },
) {
  const name = normalizeChannelName(args.name);
  const error = channelNameError(name);
  if (error) throw new ConvexError(error);
  const taken = await ctx.db
    .query("chat_channels")
    .withIndex("by_name", (q) => q.eq("name", name))
    .first();
  if (taken)
    throw new ConvexError(
      `#${name} already exists. Pick another name or join it from Browse channels.`,
    );
  const now = Date.now();
  const channelId = await ctx.db.insert("chat_channels", {
    kind: args.kind,
    name,
    topic: args.topic?.trim().slice(0, 250) || undefined,
    createdByUserId: user._id,
    lastMessageAt: now,
    createdAt: now,
  });
  await addMember(ctx, channelId, user._id, "owner");
  for (const memberId of (args.memberIds ?? []).slice(0, 200)) {
    const person = await ctx.db.get(memberId);
    if (person?.status === "active") await addMember(ctx, channelId, memberId, "member");
  }
  await audit(
    ctx,
    user,
    "chat.channel_created",
    channelId,
    `Created ${args.kind} channel #${name}`,
  );
  return channelId;
}

export const createChannel = mutation({
  args: {
    name: v.string(),
    kind: v.union(v.literal("public"), v.literal("private")),
    topic: v.optional(v.string()),
    memberIds: v.optional(v.array(v.id("users"))),
  },
  handler: async (ctx, args) => createChannelAsActor(ctx, await requireChatUser(ctx), args),
});

export const updateChannel = mutation({
  args: {
    channelId: v.id("chat_channels"),
    topic: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const { channel, member } = await requireVisibleChannel(ctx, user, args.channelId);
    if (!member && user.profileKey !== "admin") throw new ConvexError("Join the channel first.");
    if (channel.kind === "dm") throw new ConvexError("Direct messages don't have a topic.");
    await ctx.db.patch(channel._id, {
      ...(args.topic !== undefined ? { topic: args.topic.trim().slice(0, 250) || undefined } : {}),
      ...(args.description !== undefined
        ? { description: args.description.trim().slice(0, 1000) || undefined }
        : {}),
    });
    return null;
  },
});

export const joinChannel = mutation({
  args: { channelId: v.id("chat_channels") },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const channel = await ctx.db.get(args.channelId);
    if (!channel || channel.kind !== "public" || channel.archivedAt)
      throw new ConvexError("You can only join open public channels.");
    await addMember(ctx, channel._id, user._id, "member");
    return null;
  },
});

export const leaveChannel = mutation({
  args: { channelId: v.id("chat_channels") },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const { channel, member } = await requireVisibleChannel(ctx, user, args.channelId);
    if (!member) return null;
    if (channel.kind === "dm")
      throw new ConvexError("You can't leave a direct message. Mute it instead.");
    if (channel.name === GENERAL_CHANNEL)
      throw new ConvexError("Everyone stays in #general. Mute it instead.");
    await ctx.db.delete(member._id);
    return null;
  },
});

export const addMembers = mutation({
  args: { channelId: v.id("chat_channels"), userIds: v.array(v.id("users")) },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const { channel, member } = await requireVisibleChannel(ctx, user, args.channelId);
    if (channel.kind === "dm") throw new ConvexError("Start a new direct message to add people.");
    if (!member) throw new ConvexError("Join the channel before adding people.");
    if (channel.archivedAt) throw new ConvexError("This channel is archived.");
    const added: string[] = [];
    for (const id of args.userIds.slice(0, 200)) {
      const person = await ctx.db.get(id);
      if (!person || person.status !== "active") continue;
      if (await membershipOf(ctx, channel._id, id)) continue;
      await addMember(ctx, channel._id, id, "member");
      added.push(person.fullName);
    }
    if (added.length)
      await audit(
        ctx,
        user,
        "chat.members_added",
        channel._id,
        `Added ${added.join(", ")} to #${channel.name}`,
      );
    return { added: added.length };
  },
});

export const archiveChannel = mutation({
  args: { channelId: v.id("chat_channels") },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const channel = await ctx.db.get(args.channelId);
    if (!channel) throw new ConvexError("That channel no longer exists.");
    const member = await membershipOf(ctx, channel._id, user._id);
    if (!canManageChannel(channel, viewerOf(user), member?.role ?? null))
      throw new ConvexError("Only the channel's creator or an admin can archive it.");
    if (channel.name === GENERAL_CHANNEL) throw new ConvexError("#general can't be archived.");
    await ctx.db.patch(channel._id, { archivedAt: Date.now() });
    await audit(ctx, user, "chat.channel_archived", channel._id, `Archived #${channel.name}`);
    return null;
  },
});

export const setMuted = mutation({
  args: { channelId: v.id("chat_channels"), muted: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const member = await membershipOf(ctx, args.channelId, user._id);
    if (!member) throw new ConvexError("You're not in that conversation.");
    await ctx.db.patch(member._id, { muted: args.muted || undefined });
    return null;
  },
});

export async function openDmAsActor(ctx: MutationCtx, user: Doc<"users">, userIds: Id<"users">[]) {
  const ids = [...new Set([user._id, ...userIds])];
  if (ids.length > CHAT_GROUP_DM_MAX)
    throw new ConvexError(`Group messages can include at most ${CHAT_GROUP_DM_MAX} people.`);
  for (const id of ids) {
    const person = await ctx.db.get(id);
    if (!person || person.status !== "active")
      throw new ConvexError("One of those people isn't an active user.");
  }
  const dmKey = dmKeyFor(ids);
  const existing = await ctx.db
    .query("chat_channels")
    .withIndex("by_dmKey", (q) => q.eq("dmKey", dmKey))
    .first();
  if (existing) return existing._id;
  const now = Date.now();
  const channelId = await ctx.db.insert("chat_channels", {
    kind: "dm",
    dmKey,
    createdByUserId: user._id,
    lastMessageAt: now,
    createdAt: now,
  });
  for (const id of ids) await addMember(ctx, channelId, id, id === user._id ? "owner" : "member");
  return channelId;
}

export const openDm = mutation({
  args: { userIds: v.array(v.id("users")) },
  handler: async (ctx, args) => openDmAsActor(ctx, await requireChatUser(ctx), args.userIds),
});

// ---------------------------------------------------------------------------------------------------
// Sending, editing, reactions

export const sendMessageArgs = {
  channelId: v.id("chat_channels"),
  body: v.string(),
  parentMessageId: v.optional(v.id("chat_messages")),
  attachments: v.optional(v.array(v.object({ storageId: v.id("_storage"), name: v.string() }))),
  recordRefs: v.optional(
    v.array(
      v.object({
        type: v.union(v.literal("lead"), v.literal("contact"), v.literal("task")),
        id: v.string(),
      }),
    ),
  ),
};
const sendMessageValidator = v.object(sendMessageArgs);

async function discardFiles(ctx: MutationCtx, files: Array<{ storageId: Id<"_storage"> }>) {
  for (const file of files) {
    try {
      await ctx.storage.delete(file.storageId);
    } catch {
      // Already gone.
    }
  }
}

async function mentionCandidates(ctx: MutationCtx, channel: Doc<"chat_channels">) {
  const people: Doc<"users">[] = [];
  if (channel.kind === "public") {
    people.push(
      ...(await ctx.db
        .query("users")
        .withIndex("by_status", (q) => q.eq("status", "active"))
        .take(500)),
    );
  } else {
    for (const row of await channelMembers(ctx, channel._id)) {
      const person = await ctx.db.get(row.userId);
      if (person?.status === "active") people.push(person);
    }
  }
  return people;
}

export async function sendMessageAsActor(
  ctx: MutationCtx,
  user: Doc<"users">,
  args: Infer<typeof sendMessageValidator>,
) {
  // A failed send rolls back, so files stay in storage; the composer reuses them on retry.
  const files = args.attachments ?? [];
  const { channel, member } = await requireVisibleChannel(ctx, user, args.channelId);
  if (!canPostInChannel(channel, Boolean(member)))
    throw new ConvexError(
      channel.archivedAt ? "This channel is archived." : "Join the channel to post.",
    );
  const limit = await chatRateLimiter.limit(ctx, "chatSend", { key: user._id });
  if (!limit.ok)
    throw new ConvexError("You're sending messages very quickly. Wait a moment and try again.");

  const refs = (args.recordRefs ?? []).slice(0, CHAT_MAX_RECORDS);
  const body = args.body.replace(/\s+$/g, "");
  const bodyError = messageBodyError(body, files.length > 0 || refs.length > 0);
  if (bodyError) throw new ConvexError(bodyError);
  if (files.length > CHAT_MAX_ATTACHMENTS)
    throw new ConvexError(`You can attach at most ${CHAT_MAX_ATTACHMENTS} files.`);

  const attachments = [];
  for (const file of files) {
    const meta = await ctx.db.system.get(file.storageId);
    if (!meta) throw new ConvexError(`"${file.name}" didn't finish uploading. Try again.`);
    const name = file.name.trim().slice(0, 200) || "file";
    const fileError = validateChatFile({ name, size: meta.size });
    if (fileError) throw new ConvexError(fileError);
    attachments.push({
      storageId: file.storageId,
      name,
      contentType: meta.contentType,
      size: meta.size,
    });
  }

  const recordRefs = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.type}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!canViewChatRecord(ref.type, user.profileKey))
      throw new ConvexError("You can't share that record.");
    const table =
      ref.type === "lead" ? "crm_leads" : ref.type === "contact" ? "crm_contacts" : "crm_tasks";
    const id = ctx.db.normalizeId(table, ref.id);
    if (!id || !(await ctx.db.get(id))) throw new ConvexError("That record no longer exists.");
    recordRefs.push({ type: ref.type, id: ref.id });
  }

  let parent: Doc<"chat_messages"> | null = null;
  if (args.parentMessageId) {
    parent = await ctx.db.get(args.parentMessageId);
    if (!parent || parent.channelId !== channel._id || parent.parentMessageId)
      throw new ConvexError("That thread no longer exists.");
  }

  const candidates = await mentionCandidates(ctx, channel);
  const mentions = parseMentions(
    body,
    candidates.map((person) => ({
      id: person._id,
      fullName: person.fullName,
      username: person.username,
    })),
  );
  const mentionUserIds = mentions.userIds.filter((id) => id !== user._id) as Id<"users">[];
  const now = Date.now();
  const messageId = await ctx.db.insert("chat_messages", {
    channelId: channel._id,
    authorUserId: user._id,
    body,
    parentMessageId: parent?._id,
    replyCount: 0,
    replyUserIds: [],
    mentionUserIds,
    mentionsChannel: mentions.channel && channel.kind !== "dm" ? true : undefined,
    attachments,
    recordRefs,
  });
  if (parent) {
    await ctx.db.patch(parent._id, {
      replyCount: parent.replyCount + 1,
      lastReplyAt: now,
      replyUserIds: [user._id, ...parent.replyUserIds.filter((id) => id !== user._id)].slice(0, 5),
    });
  }
  await ctx.db.patch(channel._id, { lastMessageAt: now });
  if (member) await ctx.db.patch(member._id, { lastReadAt: now });

  // Email people who are @mentioned (or DM'd) if they still haven't read it after 10 minutes.
  const emailIds = new Set<Id<"users">>(mentionUserIds);
  if (channel.kind === "dm") {
    for (const row of await channelMembers(ctx, channel._id))
      if (row.userId !== user._id) emailIds.add(row.userId);
  }
  for (const userId of [...emailIds].slice(0, 25)) {
    await ctx.scheduler.runAfter(CHAT_MENTION_EMAIL_DELAY_MS, internal.chat.mentionEmailIfUnread, {
      messageId,
      userId,
    });
  }
  return messageId;
}

export const sendMessage = mutation({
  args: sendMessageArgs,
  handler: async (ctx, args) => sendMessageAsActor(ctx, await requireChatUser(ctx), args),
});

export const editMessage = mutation({
  args: { messageId: v.id("chat_messages"), body: v.string() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const message = await ctx.db.get(args.messageId);
    if (!message) throw new ConvexError("That message no longer exists.");
    if (!canEditMessage(message, viewerOf(user)))
      throw new ConvexError("You can only edit your own messages.");
    const { channel } = await requireVisibleChannel(ctx, user, message.channelId);
    const body = args.body.replace(/\s+$/g, "");
    const bodyError = messageBodyError(
      body,
      message.attachments.length > 0 || message.recordRefs.length > 0,
    );
    if (bodyError) throw new ConvexError(bodyError);
    const candidates = await mentionCandidates(ctx, channel);
    const mentions = parseMentions(
      body,
      candidates.map((person) => ({
        id: person._id,
        fullName: person.fullName,
        username: person.username,
      })),
    );
    await ctx.db.patch(message._id, {
      body,
      editedAt: Date.now(),
      mentionUserIds: mentions.userIds.filter((id) => id !== user._id) as Id<"users">[],
      mentionsChannel: mentions.channel && channel.kind !== "dm" ? true : undefined,
    });
    return null;
  },
});

export const deleteMessage = mutation({
  args: { messageId: v.id("chat_messages") },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const message = await ctx.db.get(args.messageId);
    if (!message) return null;
    const { channel } = await requireVisibleChannel(ctx, user, message.channelId);
    if (!canDeleteMessage(message, channel, viewerOf(user)))
      throw new ConvexError("You can only delete your own messages.");
    await discardFiles(ctx, message.attachments);
    await ctx.db.patch(message._id, {
      body: "",
      deletedAt: Date.now(),
      attachments: [],
      recordRefs: [],
      mentionUserIds: [],
      mentionsChannel: undefined,
    });
    for (const reaction of await ctx.db
      .query("chat_reactions")
      .withIndex("by_message", (q) => q.eq("messageId", message._id))
      .take(500))
      await ctx.db.delete(reaction._id);
    if (message.authorUserId !== user._id)
      await audit(
        ctx,
        user,
        "chat.message_removed",
        message._id,
        `Removed a message in #${channel.name}`,
        {
          authorUserId: message.authorUserId,
        },
      );
    return null;
  },
});

export const toggleReaction = mutation({
  args: { messageId: v.id("chat_messages"), emoji: v.string() },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    if (!isSingleEmoji(args.emoji)) throw new ConvexError("Pick an emoji.");
    const message = await ctx.db.get(args.messageId);
    if (!message || message.deletedAt) throw new ConvexError("That message no longer exists.");
    const { member } = await requireVisibleChannel(ctx, user, message.channelId);
    if (!member) throw new ConvexError("Join the channel to react.");
    const existing = await ctx.db
      .query("chat_reactions")
      .withIndex("by_message_user_emoji", (q) =>
        q.eq("messageId", message._id).eq("userId", user._id).eq("emoji", args.emoji),
      )
      .unique();
    if (existing) await ctx.db.delete(existing._id);
    else
      await ctx.db.insert("chat_reactions", {
        messageId: message._id,
        userId: user._id,
        emoji: args.emoji,
      });
    return null;
  },
});

export const markRead = mutation({
  args: { channelId: v.id("chat_channels") },
  handler: async (ctx, args) => {
    const user = await requireChatUser(ctx);
    const member = await membershipOf(ctx, args.channelId, user._id);
    const channel = await ctx.db.get(args.channelId);
    if (!member || !channel) return null;
    if (channel.lastMessageAt > member.lastReadAt)
      await ctx.db.patch(member._id, { lastReadAt: Date.now() });
    return null;
  },
});

/** Sent every minute while the app is open; "online" means seen in the last 2 minutes. */
export const heartbeat = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const now = Date.now();
    const row = await ctx.db
      .query("user_presence")
      .withIndex("by_userId", (q) => q.eq("userId", userId))
      .unique();
    if (!row) await ctx.db.insert("user_presence", { userId, lastSeenAt: now });
    else if (now - row.lastSeenAt > 45_000) await ctx.db.patch(row._id, { lastSeenAt: now });
    return null;
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireChatUser(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

// ---------------------------------------------------------------------------------------------------
// Mention emails

export const mentionEmailIfUnread = internalMutation({
  args: { messageId: v.id("chat_messages"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const message = await ctx.db.get(args.messageId);
    if (!message || message.deletedAt) return null;
    const channel = await ctx.db.get(message.channelId);
    const recipient = await ctx.db.get(args.userId);
    if (!channel || channel.archivedAt || !recipient || recipient.status !== "active") return null;
    const member = await membershipOf(ctx, channel._id, recipient._id);
    if (!canSeeChannel(channel, Boolean(member))) return null;
    if (member && member.lastReadAt >= message._creationTime) return null;
    const author = await ctx.db.get(message.authorUserId);
    const isDirect = channel.kind === "dm";
    const thread = message.parentMessageId ? `&thread=${message.parentMessageId}` : "";
    await scheduleNotification(ctx, {
      kind: "chat_mention",
      userId: recipient._id,
      preference: "chatMentions",
      content: chatMentionEmail({
        recipientName: recipient.fullName,
        authorName: author?.fullName ?? "Someone",
        where: isDirect ? "a direct message" : `#${channel.name}`,
        isDirect,
        preview: messagePreview(message.body, 280) || "(sent a file)",
        path: `/messages?channel=${channel._id}${thread}`,
        origin: crmAppOrigin(),
      }),
      sourceRef: `chat-mention:${message._id}:${recipient._id}`,
      targetType: "chat",
      targetId: channel._id,
      targetLabel: isDirect ? "Direct message" : `#${channel.name}`,
    });
    return null;
  },
});
