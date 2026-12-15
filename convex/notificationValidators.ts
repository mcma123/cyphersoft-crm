// Validators for notification emails, shared by notificationEmails.ts and notificationEmailActions.ts.
import { v } from "convex/values";
import { NOTIFICATION_PREFERENCES, type NotificationPreference } from "./notificationEmails.lib";

const rowValidator = v.object({
  label: v.string(),
  value: v.string(),
  href: v.optional(v.union(v.string(), v.null())),
});
const itemValidator = v.object({
  title: v.string(),
  detail: v.optional(v.union(v.string(), v.null())),
  href: v.optional(v.union(v.string(), v.null())),
  tone: v.optional(v.union(v.literal("normal"), v.literal("warning"), v.literal("danger"))),
});

export const notificationContentValidator = v.object({
  subject: v.string(),
  preheader: v.optional(v.string()),
  heading: v.string(),
  intro: v.optional(v.array(v.string())),
  rows: v.optional(v.array(rowValidator)),
  items: v.optional(v.array(itemValidator)),
  sections: v.optional(
    v.array(
      v.object({
        heading: v.optional(v.string()),
        rows: v.optional(v.array(rowValidator)),
        items: v.optional(v.array(itemValidator)),
        paragraphs: v.optional(v.array(v.string())),
        emptyText: v.optional(v.string()),
      }),
    ),
  ),
  button: v.optional(v.union(v.object({ label: v.string(), href: v.string() }), v.null())),
  footerNote: v.optional(v.string()),
});

export const notificationKindValidator = v.union(
  v.literal("lead_assigned"),
  v.literal("task_digest"),
  v.literal("automation_approval"),
  v.literal("automation_status"),
  v.literal("social_failure"),
  v.literal("weekly_pipeline"),
  v.literal("welcome"),
  v.literal("test_email"),
  v.literal("chat_mention"),
  v.literal("owner_digest"),
);

export const preferenceValidator = v.union(
  ...(NOTIFICATION_PREFERENCES.map((key) => v.literal(key)) as [
    ReturnType<typeof v.literal<NotificationPreference>>,
    ReturnType<typeof v.literal<NotificationPreference>>,
    ...ReturnType<typeof v.literal<NotificationPreference>>[],
  ]),
);
