import { AtSign, Facebook, Instagram, Linkedin, Music2, Twitter, Youtube, type LucideIcon } from "lucide-react";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { SOCIAL_PLATFORMS, isSocialPlatform, type SocialPlatform } from "../../../../convex/social.lib";

export type SocialPost = Doc<"social_posts">;
export type SocialAccount = Doc<"social_accounts">;

export const PLATFORM_ICONS: Record<SocialPlatform, LucideIcon> = {
  facebook: Facebook,
  instagram: Instagram,
  linkedin: Linkedin,
  tiktok: Music2,
  youtube: Youtube,
  twitter: Twitter,
  threads: AtSign,
  bluesky: AtSign,
};

export const PLATFORM_COLORS: Record<SocialPlatform, string> = {
  facebook: "text-[#1877F2]",
  instagram: "text-[#E1306C]",
  linkedin: "text-[#0A66C2]",
  tiktok: "text-foreground",
  youtube: "text-[#FF0000]",
  twitter: "text-foreground",
  threads: "text-foreground",
  bluesky: "text-[#1185FE]",
};

export function platformLabel(platform: string) {
  return isSocialPlatform(platform) ? SOCIAL_PLATFORMS[platform].label : platform;
}

export function platformIcon(platform: string): LucideIcon {
  return isSocialPlatform(platform) ? PLATFORM_ICONS[platform] : AtSign;
}

export function platformColor(platform: string) {
  return isSocialPlatform(platform) ? PLATFORM_COLORS[platform] : "text-muted-foreground";
}

export const STATUS_LABELS: Record<SocialPost["status"], string> = {
  draft: "Draft",
  pending_approval: "Awaiting approval",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  partial: "Partly published",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const STATUS_CLASSES: Record<SocialPost["status"], string> = {
  draft: "bg-muted text-muted-foreground",
  pending_approval: "bg-amber-100 text-amber-800",
  scheduled: "bg-sky-100 text-sky-800",
  publishing: "bg-indigo-100 text-indigo-800",
  published: "bg-emerald-100 text-emerald-800",
  partial: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800",
  cancelled: "bg-muted text-muted-foreground",
};

export function formatPostTime(ms: number) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

/** "2026-12-08T14:30" in the browser's time zone, for <input type="datetime-local">. */
export function toLocalInputValue(ms: number) {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Johannesburg";
  } catch {
    return "Africa/Johannesburg";
  }
}
