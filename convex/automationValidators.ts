// Validators shared by the Automations schema and functions.
import { v } from "convex/values";

export const automationTemplateValidator = v.union(
  v.literal("comment_reply"),
  v.literal("dm_auto_reply"),
  v.literal("lead_capture"),
  v.literal("custom_workflow"),
);

export const automationStatusValidator = v.union(
  v.literal("draft"),
  v.literal("pending_approval"),
  v.literal("active"),
  v.literal("paused"),
);

const optionalTarget = v.optional(v.string());

export const workflowStepValidator = v.object({
  id: v.string(),
  type: v.union(
    v.literal("message"),
    v.literal("ask"),
    v.literal("condition"),
    v.literal("delay"),
    v.literal("add_tag"),
    v.literal("remove_tag"),
    v.literal("set_field"),
    v.literal("split"),
    v.literal("save_lead"),
    v.literal("handoff"),
    v.literal("end"),
  ),
  text: v.optional(v.string()),
  quickReplies: v.optional(v.array(v.string())),
  buttons: v.optional(v.array(v.object({ title: v.string(), url: v.string() }))),
  saveAs: v.optional(v.string()),
  timeoutMinutes: v.optional(v.number()),
  rules: v.optional(
    v.array(
      v.object({
        id: v.string(),
        variable: v.string(),
        operator: v.union(
          v.literal("equals"),
          v.literal("not_equals"),
          v.literal("contains"),
          v.literal("not_contains"),
          v.literal("starts_with"),
          v.literal("exists"),
          v.literal("not_exists"),
          v.literal("greater_than"),
          v.literal("less_than"),
          v.literal("has_tag"),
          v.literal("not_has_tag"),
        ),
        value: v.optional(v.string()),
        next: optionalTarget,
      }),
    ),
  ),
  delayMinutes: v.optional(v.number()),
  tag: v.optional(v.string()),
  field: v.optional(v.string()),
  value: v.optional(v.string()),
  percentage: v.optional(v.number()),
  nameVariable: v.optional(v.string()),
  emailVariable: v.optional(v.string()),
  companyVariable: v.optional(v.string()),
  note: v.optional(v.string()),
  next: optionalTarget,
  altNext: optionalTarget,
});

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
  steps: v.optional(v.array(workflowStepValidator)),
});
