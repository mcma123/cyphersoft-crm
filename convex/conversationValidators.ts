// Validators shared by the Conversations schema and functions.
import { v } from "convex/values";

export const conversationKindValidator = v.union(v.literal("meeting"), v.literal("call"));
export const conversationSourceValidator = v.union(
  v.literal("fathom"),
  v.literal("google_meet"),
  v.literal("phone"),
  v.literal("upload"),
);
export const conversationStatusValidator = v.union(
  v.literal("pending"),
  v.literal("processing"),
  v.literal("done"),
  v.literal("failed"),
);

export const participantValidator = v.object({
  name: v.optional(v.string()),
  email: v.optional(v.string()),
  isExternal: v.optional(v.boolean()),
});

export const transcriptSegmentValidator = v.object({
  speaker: v.string(),
  email: v.optional(v.string()),
  timestamp: v.optional(v.string()),
  text: v.string(),
});

export const actionItemValidator = v.object({
  text: v.string(),
  owner: v.optional(v.string()),
  dueDate: v.optional(v.string()),
});

export const sentimentValidator = v.union(v.literal("positive"), v.literal("neutral"), v.literal("negative"));

export const scorecardValidator = v.object({
  playbookId: v.id("crm_sales_playbooks"),
  playbookName: v.string(),
  playbookVersion: v.number(),
  totalScore: v.number(),
  criteria: v.array(
    v.object({
      criterionId: v.string(),
      name: v.string(),
      weight: v.number(),
      score: v.number(),
      maxScore: v.number(),
      evidence: v.string(),
      comment: v.string(),
    }),
  ),
  strengths: v.array(v.string()),
  improvements: v.array(v.string()),
});

export const playbookCriterionValidator = v.object({
  id: v.string(),
  name: v.string(),
  description: v.string(),
  weight: v.number(),
});
