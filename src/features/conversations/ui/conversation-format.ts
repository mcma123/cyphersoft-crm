import type { Doc } from "../../../../convex/_generated/dataModel";

export type Conversation = Doc<"crm_conversations">;

export const SOURCE_LABELS: Record<Conversation["source"], string> = {
  fathom: "Fathom",
  google_meet: "Google Meet",
  phone: "Phone call",
  upload: "Upload",
};

export const STATUS_LABELS: Record<Conversation["status"], string> = {
  pending: "Queued",
  processing: "Summarising",
  done: "Ready",
  failed: "Failed",
};

export function formatConversationDate(ms: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

export function formatDurationShort(seconds?: number) {
  if (!seconds || seconds <= 0) return "";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

/** Text colour for a playbook score out of 100. */
export function scoreTone(score: number) {
  if (score >= 75) return "text-emerald-600 dark:text-emerald-400";
  if (score >= 50) return "text-amber-600 dark:text-amber-400";
  return "text-red-600 dark:text-red-400";
}

export const SENTIMENT_LABELS: Record<NonNullable<Conversation["sentiment"]>, string> = {
  positive: "Positive",
  neutral: "Neutral",
  negative: "Negative",
};
