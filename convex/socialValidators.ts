// Validators shared by the Social Media CMS schema and functions.
import { v } from "convex/values";

export const socialPlatformValidator = v.union(
  v.literal("facebook"),
  v.literal("instagram"),
  v.literal("linkedin"),
  v.literal("tiktok"),
  v.literal("youtube"),
  v.literal("twitter"),
  v.literal("threads"),
  v.literal("bluesky"),
);

export const socialPostStatusValidator = v.union(
  v.literal("draft"),
  v.literal("pending_approval"),
  v.literal("scheduled"),
  v.literal("publishing"),
  v.literal("published"),
  v.literal("partial"),
  v.literal("failed"),
  v.literal("cancelled"),
);

export const socialMediaItemValidator = v.object({
  url: v.string(),
  type: v.union(v.literal("image"), v.literal("video"), v.literal("gif"), v.literal("document")),
  filename: v.string(),
  size: v.number(),
});

export const socialDestinationValidator = v.object({
  zernioAccountId: v.string(),
  platform: socialPlatformValidator,
  customContent: v.optional(v.string()),
  options: v.object({
    firstComment: v.optional(v.string()),
    tiktokPrivacy: v.optional(v.string()),
    tiktokAllowComment: v.optional(v.boolean()),
    tiktokCommercial: v.optional(v.union(v.literal("none"), v.literal("brand_organic"), v.literal("brand_content"))),
    tiktokConsent: v.optional(v.boolean()),
    youtubeTitle: v.optional(v.string()),
    youtubeVisibility: v.optional(v.union(v.literal("public"), v.literal("private"), v.literal("unlisted"))),
    instagramStory: v.optional(v.boolean()),
  }),
});

export const socialResultValidator = v.object({
  platform: v.string(),
  zernioAccountId: v.string(),
  status: v.string(),
  url: v.optional(v.string()),
  error: v.optional(v.string()),
  publishedAt: v.optional(v.string()),
});
