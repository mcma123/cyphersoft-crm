// Team Messages (Slack-style chat inside the CRM): pure rules shared by convex/chat.ts, the AI tools
// and the UI. No Convex imports, so tests/chat-lib.test.ts can load it.

export const CHAT_MESSAGE_MAX = 4000;
export const CHAT_FILE_MAX_BYTES = 25 * 1024 * 1024;
export const CHAT_MAX_ATTACHMENTS = 10;
export const CHAT_MAX_RECORDS = 5;
export const CHAT_GROUP_DM_MAX = 8;
export const CHAT_GROUP_WINDOW_MS = 5 * 60 * 1000;
export const CHAT_ONLINE_WINDOW_MS = 2 * 60 * 1000;
export const CHAT_MENTION_EMAIL_DELAY_MS = 10 * 60 * 1000;
export const GENERAL_CHANNEL = "general";

/** Reactions offered in the picker (any single emoji is accepted by the server). */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "🙏", "👀", "✅", "🔥"] as const;
export const COMPOSER_EMOJI = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😅",
  "😂",
  "🙂",
  "😉",
  "😊",
  "😍",
  "🤩",
  "😎",
  "🤔",
  "😐",
  "😬",
  "🙄",
  "😴",
  "😢",
  "😭",
  "😡",
  "🤯",
  "🥳",
  "🤝",
  "🙌",
  "👏",
  "👍",
  "👎",
  "🙏",
  "💪",
  "👀",
  "✅",
  "❌",
  "⚠️",
  "🔥",
  "🎉",
  "🚀",
  "💡",
  "📌",
  "📞",
  "📅",
  "💰",
  "📈",
  "📉",
  "⏰",
  "❤️",
  "💯",
  "☕",
  "🍕",
] as const;

export type ChannelKind = "public" | "private" | "dm";
export type ChatRecordType = "lead" | "contact" | "task";

/** Turns what someone typed into a channel name: lowercase, dashes for spaces. */
export function normalizeChannelName(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, "")
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function channelNameError(name: string): string | null {
  if (name.length < 2) return "Channel names need at least 2 letters or numbers.";
  if (name.length > 40) return "Channel names can be at most 40 characters.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    return "Use lowercase letters, numbers and dashes only.";
  return null;
}

/** One key per set of DM members, so opening the same DM twice finds the existing one. */
export function dmKeyFor(userIds: readonly string[]) {
  return [...new Set(userIds)].sort().join(",");
}

export type MentionCandidate = { id: string; fullName: string; username: string };

export type ParsedMentions = { userIds: string[]; channel: boolean };

/**
 * Finds @mentions in a message: @channel / @here / @everyone, @username, or @Full Name (longest
 * names first so "@Ann Lee" beats "@Ann"). Only people in `candidates` count.
 */
export function parseMentions(
  body: string,
  candidates: readonly MentionCandidate[],
): ParsedMentions {
  const found = new Set<string>();
  let text = body.toLowerCase();
  const channel = /(^|[^\w])@(channel|here|everyone)(?!\w)/i.test(body);
  // Longest names first; each match is blanked out so "@Ann Lee" can't also count as "@Ann".
  const tokens = candidates
    .flatMap((person) => [
      { id: person.id, token: person.fullName.trim().toLowerCase() },
      { id: person.id, token: person.username.trim().toLowerCase() },
    ])
    .filter((entry) => entry.token)
    .sort((a, b) => b.token.length - a.token.length);
  for (const { id, token } of tokens) {
    const at = `@${token}`;
    let index = text.indexOf(at);
    while (index !== -1) {
      const before = index === 0 ? " " : text[index - 1];
      const after = text[index + at.length] ?? " ";
      if (!/\w/.test(before) && !/\w/.test(after)) {
        found.add(id);
        text = text.slice(0, index) + " ".repeat(at.length) + text.slice(index + at.length);
      }
      index = text.indexOf(at, index + 1);
    }
  }
  return { userIds: [...found], channel };
}

export type MentionSpan = { text: string; mention: boolean };

/** Splits text into plain and @mention parts so the UI can highlight mentions. */
export function splitMentions(text: string, names: readonly string[]): MentionSpan[] {
  const tokens = [...new Set(["channel", "here", "everyone", ...names.map((n) => n.trim())])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(^|[^\\w])(@(?:${tokens.join("|")}))(?![\\w])`, "gi");
  const spans: MentionSpan[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = (match.index ?? 0) + match[1].length;
    if (start > last) spans.push({ text: text.slice(last, start), mention: false });
    spans.push({ text: match[2], mention: true });
    last = start + match[2].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last), mention: false });
  return spans;
}

const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "msi",
  "bat",
  "cmd",
  "com",
  "scr",
  "ps1",
  "vbs",
  "js",
  "jar",
  "sh",
  "app",
  "dll",
  "apk",
]);

export function validateChatFile(file: { name: string; size: number }): string | null {
  if (file.size <= 0) return `"${file.name}" is empty.`;
  if (file.size > CHAT_FILE_MAX_BYTES) return `"${file.name}" is larger than 25 MB.`;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.name.includes(".") && BLOCKED_EXTENSIONS.has(extension))
    return `Program files like .${extension} can't be shared.`;
  return null;
}

export function isImageType(contentType: string | null | undefined) {
  return Boolean(contentType && /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.test(contentType));
}

export function messageBodyError(body: string, hasExtras: boolean): string | null {
  if (!body.trim() && !hasExtras) return "Write a message first.";
  if (body.length > CHAT_MESSAGE_MAX)
    return `Messages can be at most ${CHAT_MESSAGE_MAX} characters.`;
  return null;
}

type ChannelLike = { kind: ChannelKind; archivedAt?: number | null };
type Viewer = { id: string; profileKey: string };

/** Public channels are open to every active user; private channels and DMs only to members. */
export function canSeeChannel(channel: ChannelLike, isMember: boolean) {
  return channel.kind === "public" || isMember;
}

export function canPostInChannel(channel: ChannelLike, isMember: boolean) {
  return !channel.archivedAt && isMember;
}

export function canManageChannel(
  channel: ChannelLike & { createdByUserId: string },
  viewer: Viewer,
  memberRole: "owner" | "member" | null,
) {
  if (channel.kind === "dm") return false;
  return (
    viewer.profileKey === "admin" || memberRole === "owner" || channel.createdByUserId === viewer.id
  );
}

export function canEditMessage(
  message: { authorUserId: string; deletedAt?: number | null },
  viewer: Viewer,
) {
  return !message.deletedAt && message.authorUserId === viewer.id;
}

export function canDeleteMessage(
  message: { authorUserId: string; deletedAt?: number | null },
  channel: ChannelLike,
  viewer: Viewer,
) {
  if (message.deletedAt) return false;
  if (message.authorUserId === viewer.id) return true;
  return viewer.profileKey === "admin" && channel.kind === "public";
}

/** Contacts and tasks follow the screens: everyone except the stock manager profile. */
export function canViewChatRecord(type: ChatRecordType, profileKey: string) {
  const known = [
    "sales_only",
    "sales_plus_development",
    "sales_manager",
    "admin",
    "product_stock_manager",
  ];
  if (!known.includes(profileKey)) return false;
  if (type === "lead") return true;
  return profileKey !== "product_stock_manager";
}

export function recordPath(type: ChatRecordType, id: string) {
  if (type === "lead") return `/leads?lead=${id}`;
  if (type === "contact") return `/contacts?contact=${id}`;
  return `/tasks?task=${id}`;
}

export function isOnline(lastSeenAt: number | null | undefined, now: number) {
  return Boolean(lastSeenAt && now - lastSeenAt < CHAT_ONLINE_WINDOW_MS);
}

export type FeedMessage = { id: string; authorUserId: string; createdAt: number };
export type FeedRow<T extends FeedMessage> =
  | { kind: "day"; key: string; label: string }
  | { kind: "message"; key: string; message: T; continued: boolean };

function dayKey(ms: number, timeZone?: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export function dayLabel(ms: number, now: number, timeZone?: string) {
  const key = dayKey(ms, timeZone);
  if (key === dayKey(now, timeZone)) return "Today";
  if (key === dayKey(now - 86_400_000, timeZone)) return "Yesterday";
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(ms));
}

/**
 * Oldest-first messages → rows with day dividers. A message is "continued" (no avatar/name) when the
 * same person wrote the previous one within 5 minutes on the same day.
 */
export function groupMessages<T extends FeedMessage>(
  messages: readonly T[],
  now: number,
  timeZone?: string,
): FeedRow<T>[] {
  const rows: FeedRow<T>[] = [];
  let previous: T | null = null;
  for (const message of messages) {
    const sameDay =
      previous && dayKey(previous.createdAt, timeZone) === dayKey(message.createdAt, timeZone);
    if (!sameDay) {
      rows.push({
        kind: "day",
        key: `day-${dayKey(message.createdAt, timeZone)}`,
        label: dayLabel(message.createdAt, now, timeZone),
      });
    }
    const continued = Boolean(
      sameDay &&
      previous &&
      previous.authorUserId === message.authorUserId &&
      message.createdAt - previous.createdAt < CHAT_GROUP_WINDOW_MS,
    );
    rows.push({ kind: "message", key: message.id, message, continued });
    previous = message;
  }
  return rows;
}

/** Short plain preview for emails, toasts and the AI (no formatting marks). */
export function messagePreview(body: string, max = 140) {
  const flat = body
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function isSingleEmoji(value: string) {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 16 &&
    /\p{Extended_Pictographic}/u.test(trimmed) &&
    !/[\w\s]/.test(trimmed)
  );
}
