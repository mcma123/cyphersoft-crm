// Display helpers for Team Messages (times, file sizes) and the types the screens share.
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../../convex/_generated/api";

export type ChatSidebar = FunctionReturnType<typeof api.chat.sidebar>;
export type ChatChannel = NonNullable<FunctionReturnType<typeof api.chat.channel>>;
export type ChatMessage = FunctionReturnType<typeof api.chat.listMessages>["page"][number];
export type ChatPerson = FunctionReturnType<typeof api.chat.searchMembers>[number];
export type ChatRecordOption = FunctionReturnType<typeof api.chat.searchRecords>[number];

export function messageTime(ms: number) {
  return new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(
    new Date(ms),
  );
}

export function fullTimestamp(ms: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function relativeTime(ms: number, now = Date.now()) {
  const minutes = Math.round((now - ms) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return fullTimestamp(ms);
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function messagesPath(channelId: string, threadId?: string | null) {
  return {
    to: "/messages" as const,
    search: { channel: channelId, ...(threadId ? { thread: threadId } : {}) },
  };
}
