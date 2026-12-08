// Validators shared by the Automations schema and functions.
import { v } from "convex/values";

export const automationTemplateValidator = v.union(
  v.literal("comment_reply"),
  v.literal("dm_auto_reply"),
  v.literal("lead_capture"),
);

export const automationStatusValidator = v.union(
  v.literal("draft"),
  v.literal("pending_approval"),
  v.literal("active"),
  v.literal("paused"),
);

export const automationConfigValidator = v.object({
  keywords: v.optional(v.array(v.string())),
  matchMode: v.optional(v.union(v.literal("contains"), v.literal("word"), v.literal("exact"))),
  zernioPostId: v.optional(v.string()),
  postLabel: v.optional(v.string()),
  dmMessage: v.optional(v.string()),
  buttonTitle: v.optional(v.string()),
  buttonUrl: v.optional(v.string()),
  commentReply: v.optional(v.string()),
  triggerKeywords: v.optional(v.array(v.string())),
  triggerMatch: v.optional(v.union(v.literal("any"), v.literal("contains"), v.literal("exact"))),
  onlyFirstMessage: v.optional(v.boolean()),
  cooldownHours: v.optional(v.number()),
  replyText: v.optional(v.string()),
  handoff: v.optional(v.boolean()),
  questions: v.optional(v.array(v.object({ question: v.string() }))),
  thankYou: v.optional(v.string()),
});
