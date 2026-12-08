import assert from "node:assert/strict";
import test from "node:test";
import {
  buildZernioPost,
  mapZernioAccount,
  mapZernioPost,
  mediaTypeForMime,
  validateSocialDraft,
  validationProblems,
  zernioV2ErrorMessage,
  type SocialDraft,
} from "../convex/social.lib.ts";

const now = Date.parse("2026-12-08T10:00:00Z");
const image = { url: "https://media.zernio.com/a.jpg", type: "image" as const, filename: "a.jpg", size: 1000 };
const video = { url: "https://media.zernio.com/v.mp4", type: "video" as const, filename: "v.mp4", size: 5000 };
const draft = (patch: Partial<SocialDraft>): SocialDraft => ({
  content: "Hello world",
  media: [],
  destinations: [{ zernioAccountId: "acc_li", platform: "linkedin", options: {} }],
  mode: "now",
  ...patch,
});

test("validateSocialDraft accepts a simple LinkedIn post", () => {
  assert.deepEqual(validateSocialDraft(draft({}), now), []);
});

test("validateSocialDraft explains missing media, length and options", () => {
  const problems = validateSocialDraft(
    draft({
      content: "x".repeat(300),
      destinations: [
        { zernioAccountId: "ig", platform: "instagram", options: {} },
        { zernioAccountId: "x", platform: "twitter", options: {} },
        { zernioAccountId: "yt", platform: "youtube", options: {} },
        { zernioAccountId: "tt", platform: "tiktok", options: {} },
      ],
    }),
    now,
  );
  assert.ok(problems.includes("Instagram needs an image or video."));
  assert.ok(problems.some((p) => p.startsWith("X (Twitter) allows 280 characters")));
  assert.ok(problems.includes("YouTube needs a video."));
  assert.ok(problems.includes("YouTube: add a video title."));
  assert.ok(problems.includes("TikTok: choose who can view the video."));
  assert.ok(problems.includes("TikTok: tick the consent box (TikTok requires it)."));
});

test("validateSocialDraft checks schedule time, documents and stories", () => {
  assert.ok(validateSocialDraft(draft({ mode: "scheduled" }), now).includes("Pick a date and time to schedule it."));
  assert.ok(
    validateSocialDraft(draft({ mode: "scheduled", scheduledFor: now + 10_000 }), now)[0].includes("at least a minute"),
  );
  assert.deepEqual(validateSocialDraft(draft({ mode: "scheduled", scheduledFor: now + 3_600_000 }), now), []);
  const pdf = { url: "https://m/x.pdf", type: "document" as const, filename: "x.pdf", size: 10 };
  assert.ok(
    validateSocialDraft(
      draft({ media: [pdf], destinations: [{ zernioAccountId: "fb", platform: "facebook", options: {} }] }),
      now,
    ).some((p) => p.includes("PDF")),
  );
  assert.ok(
    validateSocialDraft(
      draft({ media: [image, image], destinations: [{ zernioAccountId: "ig", platform: "instagram", options: { instagramStory: true } }] }),
      now,
    ).includes("Instagram stories take exactly one image or video."),
  );
  // Custom text per platform is what's measured.
  assert.deepEqual(
    validateSocialDraft(
      draft({ content: "y".repeat(400), destinations: [{ zernioAccountId: "x", platform: "twitter", customContent: "short", options: {} }] }),
      now,
    ),
    [],
  );
});

test("buildZernioPost builds the v2 body with platform options", () => {
  const body = buildZernioPost(
    draft({
      media: [video],
      mode: "scheduled",
      scheduledFor: now + 3_600_000,
      timezone: "Africa/Johannesburg",
      destinations: [
        { zernioAccountId: "tt", platform: "tiktok", options: { tiktokPrivacy: "PUBLIC_TO_EVERYONE", tiktokConsent: true } },
        { zernioAccountId: "yt", platform: "youtube", options: { youtubeTitle: " Demo ", youtubeVisibility: "unlisted" } },
        { zernioAccountId: "li", platform: "linkedin", customContent: " Custom ", options: { firstComment: "Link in comments" } },
        { zernioAccountId: "x", platform: "twitter", options: {} },
      ],
    }),
    { profileId: "prof_1", externalId: "post_1" },
  );
  assert.equal(body.scheduledFor, new Date(now + 3_600_000).toISOString());
  assert.equal(body.timezone, "Africa/Johannesburg");
  assert.equal(body.profileId, "prof_1");
  assert.equal(body.externalId, "post_1");
  assert.equal(body.publishNow, undefined);
  const platforms = body.platforms as Array<Record<string, unknown>>;
  assert.deepEqual(platforms[0].platformOptions, {
    privacyLevel: "PUBLIC_TO_EVERYONE",
    allowComment: true,
    allowDuet: false,
    allowStitch: false,
    commercialContentType: "none",
    contentPreviewConfirmed: true,
    expressConsentGiven: true,
  });
  assert.deepEqual(platforms[1].platformOptions, { title: "Demo", visibility: "unlisted", firstComment: undefined });
  assert.equal(platforms[2].customContent, "Custom");
  assert.deepEqual(platforms[2].platformOptions, { firstComment: "Link in comments" });
  assert.equal("platformOptions" in platforms[3], false);
  assert.deepEqual(body.mediaItems, [{ type: "video", url: video.url, filename: "v.mp4", size: 5000 }]);
  assert.equal(buildZernioPost(draft({})).publishNow, true);
  assert.equal(buildZernioPost(draft({ mode: "draft" })).isDraft, true);
});

test("mapZernioPost reads status and per-platform results", () => {
  const mapped = mapZernioPost({
    id: "post_z",
    status: "partial",
    platforms: [
      { platform: "linkedin", accountId: "li", status: "published", platformPostUrl: "https://linkedin.com/p/1", error: null },
      { platform: "twitter", accountId: "x", status: "failed", error: { message: "Duplicate tweet", category: null, source: null } },
    ],
  });
  assert.deepEqual(mapped, {
    zernioPostId: "post_z",
    status: "partial",
    results: [
      { platform: "linkedin", zernioAccountId: "li", status: "published", url: "https://linkedin.com/p/1", error: undefined, publishedAt: undefined },
      { platform: "twitter", zernioAccountId: "x", status: "failed", url: undefined, error: "Duplicate tweet", publishedAt: undefined },
    ],
  });
  assert.equal(mapZernioPost({ status: "published" }), null);
  assert.equal(mapZernioPost({ id: "p", status: "weird" })?.status, "publishing");
});

test("error, validation and account helpers", () => {
  assert.match(zernioV2ErrorMessage(401, null), /ZERNIO_API_KEY/);
  assert.equal(
    zernioV2ErrorMessage(400, { error: { code: "invalid", message: "Bad request.", issues: [{ message: "content is required" }] } }),
    "Bad request. content is required",
  );
  assert.deepEqual(
    validationProblems({
      valid: false,
      issues: [
        { severity: "error", platform: "instagram", message: "Media required" },
        { severity: "warning", platform: "twitter", message: "Long" },
      ],
    }),
    ["Instagram: Media required"],
  );
  assert.deepEqual(validationProblems({ valid: true, issues: [] }), []);
  assert.equal(mediaTypeForMime("image/gif"), "gif");
  assert.equal(mediaTypeForMime("video/mp4"), "video");
  assert.equal(mediaTypeForMime("application/zip"), null);
  assert.deepEqual(
    mapZernioAccount({ id: "a1", platform: "linkedin", username: "acme", displayName: null, status: "connected", platformStatus: "restricted" }),
    { zernioAccountId: "a1", platform: "linkedin", username: "acme", displayName: "acme", avatarUrl: undefined, profileUrl: undefined, status: "connected", restricted: true },
  );
});
