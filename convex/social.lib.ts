// Social Media CMS: pure rules for composing posts and talking to Zernio's v2 posts API.
// No Convex imports, so the browser (live validation), Convex functions and node tests share it.

export const SOCIAL_PLATFORM_KEYS = [
  "facebook",
  "instagram",
  "linkedin",
  "tiktok",
  "youtube",
  "twitter",
  "threads",
  "bluesky",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORM_KEYS)[number];

type PlatformRule = {
  label: string;
  /** Characters allowed in the post text. */
  maxChars: number;
  /** "any": at least one image or video; "video": a video. */
  needsMedia?: "any" | "video";
  allowsDocument?: boolean;
  maxMedia: number;
};

export const SOCIAL_PLATFORMS: Record<SocialPlatform, PlatformRule> = {
  facebook: { label: "Facebook", maxChars: 63_206, maxMedia: 10 },
  instagram: { label: "Instagram", maxChars: 2_200, needsMedia: "any", maxMedia: 10 },
  linkedin: { label: "LinkedIn", maxChars: 3_000, allowsDocument: true, maxMedia: 9 },
  tiktok: { label: "TikTok", maxChars: 2_200, needsMedia: "any", maxMedia: 35 },
  youtube: { label: "YouTube", maxChars: 5_000, needsMedia: "video", maxMedia: 1 },
  twitter: { label: "X (Twitter)", maxChars: 280, maxMedia: 4 },
  threads: { label: "Threads", maxChars: 500, maxMedia: 10 },
  bluesky: { label: "Bluesky", maxChars: 300, maxMedia: 4 },
};

export function isSocialPlatform(value: string): value is SocialPlatform {
  return (SOCIAL_PLATFORM_KEYS as readonly string[]).includes(value);
}

export type SocialMediaItem = { url: string; type: "image" | "video" | "gif" | "document"; filename: string; size: number };

export type SocialDestinationOptions = {
  firstComment?: string;
  tiktokPrivacy?: string;
  tiktokAllowComment?: boolean;
  tiktokCommercial?: "none" | "brand_organic" | "brand_content";
  /** The user ticked TikTok's content preview + music usage consent. */
  tiktokConsent?: boolean;
  youtubeTitle?: string;
  youtubeVisibility?: "public" | "private" | "unlisted";
  instagramStory?: boolean;
};

export type SocialDestination = {
  zernioAccountId: string;
  platform: SocialPlatform;
  customContent?: string;
  options: SocialDestinationOptions;
};

export type SocialDraft = {
  content: string;
  media: SocialMediaItem[];
  destinations: SocialDestination[];
  mode: "draft" | "now" | "scheduled";
  scheduledFor?: number;
  timezone?: string;
};

export const MAX_POST_CONTENT = 63_206;
export const MAX_DESTINATIONS = 20;
export const MAX_MEDIA = 10;

export function mediaTypeForMime(mime: string): SocialMediaItem["type"] | null {
  if (mime === "image/gif") return "gif";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "document";
  return null;
}

/** Text that goes to one destination (its own text when customised). */
export function destinationText(draft: Pick<SocialDraft, "content">, destination: SocialDestination) {
  const custom = destination.customContent?.trim();
  return custom ? custom : draft.content.trim();
}

/**
 * Everything wrong with a post before it is sent, in plain words. Empty when it can go out.
 * `now` is passed in so the check is deterministic (and usable in tests).
 */
export function validateSocialDraft(draft: SocialDraft, now: number): string[] {
  const problems: string[] = [];
  if (draft.destinations.length === 0) problems.push("Choose at least one account to post to.");
  if (draft.destinations.length > MAX_DESTINATIONS) problems.push(`Post to at most ${MAX_DESTINATIONS} accounts at once.`);
  if (draft.media.length > MAX_MEDIA) problems.push(`Attach at most ${MAX_MEDIA} files.`);
  if (draft.mode === "scheduled") {
    if (!draft.scheduledFor || !Number.isFinite(draft.scheduledFor)) problems.push("Pick a date and time to schedule it.");
    else if (draft.scheduledFor < now + 60_000) problems.push("The scheduled time must be at least a minute from now.");
  }
  const hasVideo = draft.media.some((item) => item.type === "video");
  const hasVisual = draft.media.some((item) => item.type !== "document");
  const hasDocument = draft.media.some((item) => item.type === "document");

  for (const destination of draft.destinations) {
    const rule = SOCIAL_PLATFORMS[destination.platform];
    const label = rule.label;
    const text = destinationText(draft, destination);
    if (!text && draft.media.length === 0) problems.push(`${label}: write something or add media.`);
    if (text.length > rule.maxChars) {
      problems.push(`${label} allows ${rule.maxChars.toLocaleString("en-ZA")} characters (this has ${text.length.toLocaleString("en-ZA")}).`);
    }
    if (rule.needsMedia === "video" && !hasVideo) problems.push(`${label} needs a video.`);
    if (rule.needsMedia === "any" && !hasVisual) problems.push(`${label} needs an image or video.`);
    if (hasDocument && !rule.allowsDocument) problems.push(`${label} can't post PDF documents (only LinkedIn can).`);
    if (draft.media.length > rule.maxMedia) problems.push(`${label} allows at most ${rule.maxMedia} files.`);
    const options = destination.options;
    if (destination.platform === "tiktok") {
      if (!options.tiktokPrivacy) problems.push("TikTok: choose who can view the video.");
      if (!options.tiktokConsent) problems.push("TikTok: tick the consent box (TikTok requires it).");
      if (options.tiktokCommercial === "brand_content" && options.tiktokPrivacy === "SELF_ONLY") {
        problems.push("TikTok: branded content can't be private.");
      }
    }
    if (destination.platform === "youtube") {
      const title = options.youtubeTitle?.trim() ?? "";
      if (!title) problems.push("YouTube: add a video title.");
      if (title.length > 100) problems.push("YouTube titles can be at most 100 characters.");
    }
    if (destination.platform === "instagram" && options.instagramStory && draft.media.length !== 1) {
      problems.push("Instagram stories take exactly one image or video.");
    }
  }
  return problems;
}

function platformOptions(destination: SocialDestination): Record<string, unknown> | undefined {
  const o = destination.options;
  const firstComment = o.firstComment?.trim() || undefined;
  switch (destination.platform) {
    case "tiktok":
      return {
        privacyLevel: o.tiktokPrivacy,
        allowComment: o.tiktokAllowComment ?? true,
        allowDuet: false,
        allowStitch: false,
        commercialContentType: o.tiktokCommercial ?? "none",
        contentPreviewConfirmed: Boolean(o.tiktokConsent),
        expressConsentGiven: Boolean(o.tiktokConsent),
      };
    case "youtube":
      return { title: o.youtubeTitle?.trim(), visibility: o.youtubeVisibility ?? "public", firstComment };
    case "instagram":
      return { ...(o.instagramStory ? { contentType: "story" } : {}), ...(firstComment ? { firstComment } : {}) };
    case "facebook":
    case "linkedin":
    case "threads":
      return firstComment ? { firstComment } : undefined;
    default:
      return undefined;
  }
}

/** The JSON body for Zernio's POST /v2/posts (and /posts/validations). */
export function buildZernioPost(draft: SocialDraft, extra: { profileId?: string; externalId?: string } = {}) {
  const body: Record<string, unknown> = {
    content: draft.content.trim(),
    mediaItems: draft.media.map((item) => ({ type: item.type, url: item.url, filename: item.filename, size: item.size })),
    platforms: draft.destinations.map((destination) => {
      const options = platformOptions(destination);
      const custom = destination.customContent?.trim();
      return {
        platform: destination.platform,
        accountId: destination.zernioAccountId,
        ...(custom ? { customContent: custom } : {}),
        ...(options ? { platformOptions: options } : {}),
      };
    }),
    ...(extra.profileId ? { profileId: extra.profileId } : {}),
    ...(extra.externalId ? { externalId: extra.externalId } : {}),
  };
  if (draft.mode === "now") body.publishNow = true;
  else if (draft.mode === "scheduled" && draft.scheduledFor) {
    body.scheduledFor = new Date(draft.scheduledFor).toISOString();
    if (draft.timezone) body.timezone = draft.timezone;
  } else body.isDraft = true;
  return body;
}

export const SOCIAL_POST_STATUSES = [
  "draft",
  "pending_approval",
  "scheduled",
  "publishing",
  "published",
  "partial",
  "failed",
  "cancelled",
] as const;
export type SocialPostStatus = (typeof SOCIAL_POST_STATUSES)[number];

export type SocialPlatformResult = {
  platform: string;
  zernioAccountId: string;
  status: string;
  url?: string;
  error?: string;
  publishedAt?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Reads a Zernio post (API reply or webhook object) into our status and per-platform results. */
export function mapZernioPost(value: unknown): { zernioPostId: string; status: SocialPostStatus; results: SocialPlatformResult[] } | null {
  const post = asRecord(value);
  const id = post ? str(post.id) : undefined;
  if (!post || !id) return null;
  const rawStatus = str(post.status) ?? "scheduled";
  const status = (SOCIAL_POST_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as SocialPostStatus) : "publishing";
  const results: SocialPlatformResult[] = [];
  if (Array.isArray(post.platforms)) {
    for (const raw of post.platforms) {
      const leg = asRecord(raw);
      if (!leg) continue;
      const error = asRecord(leg.error);
      results.push({
        platform: str(leg.platform) ?? "unknown",
        zernioAccountId: str(leg.accountId) ?? "",
        status: str(leg.status) ?? status,
        url: str(leg.platformPostUrl),
        error: error ? (str(error.message) ?? "Publishing failed.").slice(0, 500) : undefined,
        publishedAt: str(leg.publishedAt),
      });
    }
  }
  return { zernioPostId: id, status, results };
}

/** Human summary of a Zernio v2 error body ({ error: { code, message, issues } }). */
export function zernioV2ErrorMessage(status: number, body: unknown): string {
  const error = asRecord(asRecord(body)?.error);
  const message = str(error?.message);
  const code = str(error?.code);
  const issues = Array.isArray(error?.issues)
    ? (error.issues as unknown[])
        .map((issue) => str(asRecord(issue)?.message))
        .filter((m): m is string => Boolean(m))
        .slice(0, 3)
    : [];
  if (status === 401) return "Zernio rejected the API key. Check ZERNIO_API_KEY on the server.";
  if (status === 402) return "Zernio needs billing set up for this workspace before it can post.";
  if (status === 429) return "Zernio is rate limiting us. Try again in a minute.";
  if (code === "duplicate_content" || status === 409) {
    return message ?? "This exact post was already sent to that account in the last 24 hours.";
  }
  const detail = [message, ...issues].filter(Boolean).join(" ");
  return detail || `Zernio returned an error (HTTP ${status}).`;
}

/** Problems Zernio's /posts/validations reported, as readable lines (errors only). */
export function validationProblems(body: unknown): string[] {
  const data = asRecord(body);
  if (!data || data.valid === true) return [];
  const issues = Array.isArray(data.issues) ? data.issues : [];
  const problems = issues
    .map((raw) => asRecord(raw))
    .filter((issue): issue is Record<string, unknown> => Boolean(issue) && issue?.severity !== "warning")
    .map((issue) => {
      const platform = str(issue.platform);
      const label = platform && isSocialPlatform(platform) ? SOCIAL_PLATFORMS[platform].label : platform;
      return `${label ? `${label}: ` : ""}${str(issue.message) ?? "Not valid."}`;
    });
  return problems.length ? problems : data.valid === false ? ["Zernio says this post isn't valid."] : [];
}

/** Zernio account fields we keep. */
export function mapZernioAccount(value: unknown) {
  const account = asRecord(value);
  const id = account ? str(account.id) : undefined;
  const platform = account ? str(account.platform) : undefined;
  if (!account || !id || !platform) return null;
  return {
    zernioAccountId: id,
    platform,
    username: str(account.username) ?? "",
    displayName: str(account.displayName) ?? str(account.username) ?? platform,
    avatarUrl: str(account.profilePicture),
    profileUrl: str(account.profileUrl),
    status: account.status === "disconnected" ? ("disconnected" as const) : ("connected" as const),
    restricted: account.platformStatus === "restricted",
  };
}
