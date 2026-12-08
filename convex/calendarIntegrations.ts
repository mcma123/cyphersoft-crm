"use node";

import { getAuthUserId } from "@convex-dev/auth/server";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { Resend } from "resend";
import { internal } from "./_generated/api";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  calendarOAuthRedirectUri,
  canAutoTranscribeMeet,
  canOpenMeetAccess,
  endAtForDuration,
  excludeProviderAccountEmail,
  googleCalendarEventPayload,
  googleEventRef,
  googleInvitationMode,
  googleMirrorEventPayload,
  googleAuthorizationUrl,
  invitationStatusFor,
  meetingEmailContent,
  normalizeMeetingInput,
  normalizeOptionalAttendeeEmail,
  safeProviderError,
  type ConferenceProvider,
  zoomMeetingPayload,
  zoomAuthorizationUrl,
} from "./calendarIntegration.lib";
import { calendarLinks, withCalendarLinks } from "./addToCalendar.lib";
import { meetingInviteAttachment } from "./bookingSlots.lib";
import { getDemoTiming } from "./demoScheduling";
import { calendarInstant } from "./calendarBusy.lib";
import { emailErrorDetails, toResendSendError } from "./emailLog.lib";
import { externalDisplayName } from "./ownerMatching.lib";
import { googleAttendeeEmails } from "./meetingAttendees.lib";
import { loadSystemSenderName } from "./companyProfileActions";

const providerValidator = v.union(v.literal("google_meet"), v.literal("zoom"));
const meetingInputValidator = {
  title: v.string(),
  date: v.string(),
  time: v.string(),
  durationMinutes: v.number(),
  attendeeEmails: v.array(v.string()),
  attendeeUserIds: v.optional(v.array(v.id("users"))),
  sendInvitations: v.optional(v.boolean()),
  attendeeLabel: v.optional(v.string()),
  notes: v.optional(v.string()),
  requestKey: v.string(),
  // Links the meeting to an Online demo; it then replaces the demo's calendar projection.
  demoId: v.optional(v.id("crm_demos")),
  // Team meeting: invites every active user and blocks the time for everyone.
  wholeTeam: v.optional(v.boolean()),
};

export type StoredConnection = {
  _id: Id<"calendar_provider_connections">;
  provider: ConferenceProvider;
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  accessTokenExpiresAt: string;
  providerEmail: string;
  status: "connected" | "reauthorization_required";
  scopes?: string[];
};

type PreparedProviderContext = {
  actor: { _id: Id<"users">; fullName: string };
  connection: StoredConnection | null;
  existingEvent: {
    _id: Id<"crm_calendar_events">;
    joinUrl?: string;
  } | null;
  internalAttendees: Array<{
    userId: Id<"users">;
    fullName: string;
    email: string | null;
  }>;
  timeZone: string;
};

type ProviderMeetingResult = {
  calendarEventId: Id<"crm_calendar_events">;
  joinUrl: string | null;
  alreadyCreated: boolean;
  invitations: {
    sent: number;
    failed: number;
    managedByProvider?: boolean;
  } | null;
};

type InvitationDeliveryResult = {
  sent: number;
  failed: number;
  managedByProvider: boolean;
};

type PreparedInvitationContext = {
  actor: { fullName: string; emailDisplayName?: string; email?: string };
  event: Doc<"crm_calendar_events"> & { conferenceProvider: ConferenceProvider };
  connection: StoredConnection | null;
  timeZone: string;
};

function requireEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new ConvexError(`${name} is not configured on the Convex deployment.`);
  return value;
}

function appUrl() {
  const url = new URL(requireEnv("CALENDAR_APP_URL"));
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ConvexError("CALENDAR_APP_URL must use HTTPS.");
  }
  return url;
}

function redirectUri(provider: ConferenceProvider) {
  return calendarOAuthRedirectUri(
    provider,
    process.env.CALENDAR_OAUTH_CALLBACK_ORIGIN?.trim() || requireEnv("CONVEX_SITE_URL"),
  );
}

function encryptionKey() {
  const value = Buffer.from(requireEnv("CALENDAR_OAUTH_ENCRYPTION_KEY"), "base64");
  if (value.length !== 32) {
    throw new ConvexError("CALENDAR_OAUTH_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return value;
}

function encryptToken(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString("base64url")).join(".");
}

function decryptToken(value: string) {
  const [ivValue, tagValue, encryptedValue] = value.split(".");
  if (!ivValue || !tagValue || !encryptedValue)
    throw new ConvexError("Stored provider token is invalid.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivValue, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function stateHash(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

function providerCredentials(provider: ConferenceProvider) {
  return provider === "google_meet"
    ? {
        clientId: requireEnv("GOOGLE_CALENDAR_CLIENT_ID"),
        clientSecret: requireEnv("GOOGLE_CALENDAR_CLIENT_SECRET"),
      }
    : {
        clientId: requireEnv("ZOOM_CLIENT_ID"),
        clientSecret: requireEnv("ZOOM_CLIENT_SECRET"),
      };
}

async function responseJson(response: Response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { message: text.slice(0, 500) };
  }
}

async function requireSuccessfulJson(response: Response, provider: string) {
  const body = await responseJson(response);
  if (!response.ok) throw new ConvexError(safeProviderError(response.status, body, provider));
  return body;
}

async function exchangeAuthorizationCode(provider: ConferenceProvider, code: string) {
  const credentials = providerCredentials(provider);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(provider),
  });
  if (provider === "google_meet") {
    body.set("client_id", credentials.clientId);
    body.set("client_secret", credentials.clientSecret);
  }
  const response = await fetch(
    provider === "google_meet"
      ? "https://oauth2.googleapis.com/token"
      : "https://zoom.us/oauth/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(provider === "zoom"
          ? {
              Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString("base64")}`,
            }
          : {}),
      },
      body,
    },
  );
  return requireSuccessfulJson(response, provider === "zoom" ? "Zoom" : "Google");
}

async function providerIdentity(provider: ConferenceProvider, accessToken: string) {
  const response = await fetch(
    provider === "google_meet"
      ? "https://openidconnect.googleapis.com/v1/userinfo"
      : "https://api.zoom.us/v2/users/me",
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const body = await requireSuccessfulJson(response, provider === "zoom" ? "Zoom" : "Google");
  const accountId = String(body.sub ?? body.id ?? "").trim();
  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  if (!accountId || !email)
    throw new ConvexError("The provider did not return an account ID and email.");
  return { accountId, email };
}

export async function accessTokenForConnection(ctx: ActionCtx, connection: StoredConnection) {
  if (connection.status !== "connected") {
    throw new ConvexError(
      "Reconnect this calendar provider before creating or cancelling meetings.",
    );
  }
  if (Date.parse(connection.accessTokenExpiresAt) > Date.now() + 60_000) {
    return decryptToken(connection.encryptedAccessToken);
  }

  const provider = connection.provider;
  const credentials = providerCredentials(provider);
  const refreshToken = decryptToken(connection.encryptedRefreshToken);
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken });
  if (provider === "google_meet") {
    body.set("client_id", credentials.clientId);
    body.set("client_secret", credentials.clientSecret);
  }
  const response = await fetch(
    provider === "google_meet"
      ? "https://oauth2.googleapis.com/token"
      : "https://zoom.us/oauth/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        ...(provider === "zoom"
          ? {
              Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString("base64")}`,
            }
          : {}),
      },
      body,
    },
  );
  const tokenPayload = await responseJson(response);
  if (!response.ok) {
    await ctx.runMutation(internal.calendar.markProviderReauthorizationRequired, {
      connectionId: connection._id,
    });
    throw new ConvexError(
      "The calendar provider authorization expired. Reconnect the account and retry.",
    );
  }
  const accessToken = String(tokenPayload.access_token ?? "");
  const rotatedRefreshToken = String(tokenPayload.refresh_token ?? "");
  if (!accessToken) throw new ConvexError("The provider did not return a refreshed access token.");
  await ctx.runMutation(internal.calendar.updateProviderTokens, {
    connectionId: connection._id,
    encryptedAccessToken: encryptToken(accessToken),
    encryptedRefreshToken: rotatedRefreshToken ? encryptToken(rotatedRefreshToken) : undefined,
    accessTokenExpiresAt: new Date(
      Date.now() + Number(tokenPayload.expires_in ?? 3600) * 1_000,
    ).toISOString(),
  });
  return accessToken;
}

export const beginOAuth = action({
  args: { provider: providerValidator },
  handler: async (ctx, args) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const state = randomBytes(32).toString("base64url");
    await ctx.runMutation(internal.calendar.storeOAuthState, {
      actorUserId,
      provider: args.provider,
      stateHash: stateHash(state),
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    const credentials = providerCredentials(args.provider);
    const values = {
      clientId: credentials.clientId,
      redirectUri: redirectUri(args.provider),
      state,
    };
    return {
      authorizationUrl:
        args.provider === "google_meet"
          ? googleAuthorizationUrl({ ...values, meetAutoTranscripts: process.env.GOOGLE_MEET_AUTO_TRANSCRIPTS === "true" })
          : zoomAuthorizationUrl(values),
    };
  },
});

export const completeOAuth = internalAction({
  args: {
    provider: providerValidator,
    state: v.string(),
    code: v.optional(v.string()),
    providerError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const state = await ctx.runMutation(internal.calendar.consumeOAuthState, {
      stateHash: stateHash(args.state),
      provider: args.provider,
    });
    if (!state) {
      return {
        success: false,
        reason: "invalid_state",
        redirectUrl: calendarOAuthReturnUrl(args.provider, "error"),
      } as const;
    }
    if (args.providerError || !args.code) {
      return {
        success: false,
        reason: args.providerError || "authorization_denied",
        redirectUrl: calendarOAuthReturnUrl(args.provider, "denied"),
      } as const;
    }
    const tokens = await exchangeAuthorizationCode(args.provider, args.code);
    const accessToken = String(tokens.access_token ?? "");
    const refreshToken = String(tokens.refresh_token ?? "");
    if (!accessToken || !refreshToken) {
      throw new ConvexError("The provider did not return offline authorization tokens.");
    }
    const identity = await providerIdentity(args.provider, accessToken);
    await ctx.runMutation(internal.calendar.upsertProviderConnection, {
      actorUserId: state.userId,
      provider: args.provider,
      providerAccountId: identity.accountId,
      providerEmail: identity.email,
      encryptedAccessToken: encryptToken(accessToken),
      encryptedRefreshToken: encryptToken(refreshToken),
      accessTokenExpiresAt: new Date(
        Date.now() + Number(tokens.expires_in ?? 3600) * 1_000,
      ).toISOString(),
      scopes: String(tokens.scope ?? "")
        .split(/\s+/)
        .filter(Boolean),
    });
    return {
      success: true,
      redirectUrl: calendarOAuthReturnUrl(args.provider, "connected"),
    } as const;
  },
});

export const disconnectProvider = action({
  args: { provider: providerValidator },
  handler: async (ctx, args): Promise<{ disconnected: boolean }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = (await ctx.runQuery(internal.calendar.getProviderConnectionForAction, {
      actorUserId,
      provider: args.provider,
    })) as PreparedProviderContext;
    if (prepared.connection) {
      try {
        const token = decryptToken(prepared.connection.encryptedAccessToken);
        const credentials = providerCredentials(args.provider);
        const revokeUrl =
          args.provider === "google_meet"
            ? `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`
            : `https://zoom.us/oauth/revoke?token=${encodeURIComponent(token)}`;
        await fetch(revokeUrl, {
          method: "POST",
          headers:
            args.provider === "zoom"
              ? {
                  Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString("base64")}`,
                }
              : undefined,
        });
      } catch {
        // Local disconnection must still succeed when the provider token is already invalid.
      }
    }
    return (await ctx.runMutation(internal.calendar.removeProviderConnection, {
      actorUserId,
      provider: args.provider,
    })) as { disconnected: boolean };
  },
});

async function createGoogleMeeting(
  accessToken: string,
  input: ReturnType<typeof normalizeMeetingInput>,
  startAt: string,
  endAt: string,
  timeZone: string,
  options: { guestsCanInviteOthers?: boolean; createOpenSpace?: boolean; autoTranscribe?: boolean } = {},
) {
  // Create the Meet link ourselves as Open first; Calendar-made links are "Ask to join" for good.
  const space = options.createOpenSpace
    ? await createOpenMeetSpace(accessToken, { autoTranscribe: options.autoTranscribe })
    : ({ ok: false, error: "missing_permission" } as const);
  if (!space.ok && options.createOpenSpace) {
    console.warn(`Could not create an Open Google Meet link; using Calendar's default link: ${space.error}`);
  }
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("conferenceDataVersion", "1");
  url.searchParams.set(
    "sendUpdates",
    googleInvitationMode(input.sendInvitations, input.attendeeEmails.length),
  );
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(
      googleCalendarEventPayload({
        title: input.title,
        notes: input.notes,
        startAt,
        endAt,
        timeZone,
        attendeeEmails: input.attendeeEmails,
        requestKey: input.requestKey,
        guestsCanInviteOthers: options.guestsCanInviteOthers,
        meetSpace: space.ok ? space : null,
      }),
    ),
  });
  const body = await requireSuccessfulJson(response, "Google Calendar");
  const entryPoints =
    (
      body.conferenceData as
        | { entryPoints?: Array<{ entryPointType?: string; uri?: string }> }
        | undefined
    )?.entryPoints ?? [];
  const joinUrl = String(
    body.hangoutLink ?? entryPoints.find((entry) => entry.entryPointType === "video")?.uri ?? "",
  );
  return {
    providerMeetingId: undefined,
    providerCalendarId: "primary",
    providerEventId: String(body.id ?? ""),
    joinUrl: joinUrl || undefined,
    providerManageUrl: String(body.htmlLink ?? "") || undefined,
    linkStatus: joinUrl ? ("ready" as const) : ("provisioning" as const),
    meetAccess: space.ok ? ("open" as const) : options.createOpenSpace ? ("failed" as const) : undefined,
    meetAccessError: !space.ok && options.createOpenSpace ? space.error.slice(0, 300) : undefined,
  };
}

/**
 * Creates a Google Meet space with access type Open through the Meet REST API
 * (meetings.space.created scope): anyone with the link joins without knocking. The space is then
 * attached to the Calendar event (googleCalendarEventPayload meetSpace). Never throws.
 */
async function createOpenMeetSpace(
  accessToken: string,
  options: { autoTranscribe?: boolean } = {},
): Promise<{ ok: true; meetingCode: string; meetingUri: string } | { ok: false; error: string }> {
  try {
    const create = (autoTranscribe: boolean) =>
      fetch("https://meet.googleapis.com/v2/spaces", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          config: {
            accessType: "OPEN",
            // Transcribe automatically (Conversations reads the transcript after the meeting).
            ...(autoTranscribe ? { artifactConfig: { transcriptionConfig: { autoTranscriptionGeneration: "ON" } } } : {}),
          },
        }),
      });
    let response = await create(Boolean(options.autoTranscribe));
    // An edition without transcripts may refuse the artifact setting: still create the Open link.
    if (!response.ok && options.autoTranscribe) response = await create(false);
    const body = await responseJson(response);
    if (!response.ok) return { ok: false, error: safeProviderError(response.status, body, "Google Meet") };
    const meetingCode = String(body.meetingCode ?? "");
    const meetingUri = String(body.meetingUri ?? "");
    if (!meetingCode || !meetingUri.startsWith("https://meet.google.com/")) {
      return { ok: false, error: "Google Meet did not return a meeting link." };
    }
    return { ok: true, meetingCode, meetingUri };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Google Meet request failed." };
  }
}

async function createZoomMeeting(
  accessToken: string,
  input: ReturnType<typeof normalizeMeetingInput>,
  startAt: string,
) {
  const response = await fetch("https://api.zoom.us/v2/users/me/meetings", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(
      zoomMeetingPayload({
        title: input.title,
        notes: input.notes,
        startAt,
        durationMinutes: input.durationMinutes,
      }),
    ),
  });
  const body = await requireSuccessfulJson(response, "Zoom");
  const meetingId = String(body.id ?? "");
  const joinUrl = String(body.join_url ?? "");
  if (!meetingId || !joinUrl)
    throw new ConvexError("Zoom did not return a meeting ID and join URL.");
  return {
    providerMeetingId: meetingId,
    providerCalendarId: undefined,
    providerEventId: undefined,
    joinUrl,
    providerManageUrl: undefined,
    linkStatus: "ready" as const,
  };
}

async function deleteProviderMeetingBestEffort(
  provider: ConferenceProvider,
  accessToken: string,
  meeting: {
    providerEventId?: string;
    providerMeetingId?: string;
  },
) {
  try {
    if (provider === "google_meet" && meeting.providerEventId) {
      await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(meeting.providerEventId)}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
      );
    } else if (provider === "zoom" && meeting.providerMeetingId) {
      await fetch(
        `https://api.zoom.us/v2/meetings/${encodeURIComponent(meeting.providerMeetingId)}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } },
      );
    }
  } catch {
    // This cleanup protects against orphaned provider records but cannot mask the original result.
  }
}

async function sendMeetingEmails(
  ctx: ActionCtx,
  input: {
    calendarEventId: Id<"crm_calendar_events">;
    provider: ConferenceProvider;
    recipientEmails: string[];
    title: string;
    ownerName: string;
    startAt: string;
    endAt: string;
    joinUrl: string;
    timeZone: string;
    notes?: string;
    replyTo?: string;
    cancelled?: boolean;
    fallback?: boolean;
    rescheduled?: boolean;
    deliveryKey?: string;
  },
) {
  if (!input.recipientEmails.length) return { sent: 0, failed: 0 };
  const apiKey = requireEnv("RESEND_API_KEY");
  // Send as the meeting creator when they have an address on the verified sending domain;
  // otherwise fall back to the workspace sender with replies going to the organizer.
  const creatorSender = await ctx.runQuery(internal.calendar.getMeetingEmailSender, {
    calendarEventId: input.calendarEventId,
  });
  const from =
    creatorSender?.from ||
    process.env.RESEND_FROM_EMAIL?.trim() ||
    `${await loadSystemSenderName(ctx)} <onboarding@resend.dev>`;
  const replyTo = creatorSender?.email ?? input.replyTo;
  const testMode = process.env.RESEND_TEST_MODE?.trim().toLowerCase() !== "false";
  const resend = new Resend(apiKey);
  let sent = 0;
  let failed = 0;
  // Invitations (not cancellations) carry "Add to my calendar" links and an invite.ics.
  const links = input.cancelled
    ? null
    : calendarLinks({
        title: input.title,
        startAt: input.startAt,
        endAt: input.endAt,
        details: input.notes,
        location: input.joinUrl,
      });
  const senderEmail = from.match(/<([^>]+)>/)?.[1] ?? from;
  const withInvite = Boolean(links && senderEmail);
  const content = withCalendarLinks(meetingEmailContent(input), links, { inviteAttached: withInvite });
  // STANDARD: every invitation with a join link attaches invite.ics, Google Meet included. A Google
  // Meet invite uses Google's own UID, so it merges with Google's invitation instead of duplicating.
  const inviteUid = withInvite
    ? await ctx.runQuery(internal.calendar.getMeetingInviteUid, { calendarEventId: input.calendarEventId })
    : null;
  const inviteFor = (recipientEmail: string) => {
    if (!withInvite || !inviteUid) return undefined;
    const invite = meetingInviteAttachment({
      uid: inviteUid,
      startAt: input.startAt,
      endAt: input.endAt,
      title: input.title,
      description: input.notes,
      joinUrl: input.joinUrl,
      organizerName: input.ownerName,
      organizerEmail: senderEmail,
      attendeeEmail: recipientEmail,
    });
    return [{ ...invite, content: Buffer.from(invite.content, "utf8") }];
  };
  for (const recipientEmail of input.recipientEmails) {
    try {
      if (testMode && !recipientEmail.endsWith("@resend.dev")) {
        throw new Error("Resend test mode only permits @resend.dev recipients.");
      }
      const { data, error } = await resend.emails.send({
        from,
        to: recipientEmail,
        ...content,
        ...(inviteFor(recipientEmail) ? { attachments: inviteFor(recipientEmail) } : {}),
        ...(replyTo ? { replyTo: [replyTo] } : {}),
        headers: {
          "Idempotency-Key": `${input.calendarEventId}:${input.cancelled ? "cancellation" : "invitation"}:${input.deliveryKey ?? "initial"}:${recipientEmail}`,
        },
      });
      if (error || !data?.id) throw toResendSendError(error, "Resend did not accept the email.");
      // Also records the attempt in crm_email_log (calendar_invitation:<invitationId>:<attemptCount>).
      await ctx.runMutation(internal.calendar.recordMeetingInvitationAttempt, {
        calendarEventId: input.calendarEventId,
        recipientEmail,
        kind: input.cancelled ? "cancellation" : "invitation",
        status: "accepted",
        providerMessageId: data.id,
        lastError: "",
        senderEmail: senderEmail || undefined,
        subject: content.subject,
      });
      sent += 1;
    } catch (error) {
      await ctx.runMutation(internal.calendar.recordMeetingInvitationAttempt, {
        calendarEventId: input.calendarEventId,
        recipientEmail,
        kind: input.cancelled ? "cancellation" : "invitation",
        status: "failed",
        lastError: error instanceof Error ? error.message : "Invitation delivery failed.",
        senderEmail: senderEmail || undefined,
        subject: content.subject,
        errorCode: emailErrorDetails(error).errorCode ?? undefined,
        errorStatus: emailErrorDetails(error).errorStatus ?? undefined,
      });
      failed += 1;
    }
  }
  return { sent, failed };
}

type MeetingRequest = {
  provider: ConferenceProvider;
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  attendeeEmails: string[];
  attendeeUserIds?: Id<"users">[];
  sendInvitations?: boolean;
  attendeeLabel?: string;
  notes?: string;
  requestKey: string;
  demoId?: Id<"crm_demos">;
  guestsCanInviteOthers?: boolean;
  wholeTeam?: boolean;
};

export const createProviderMeeting = action({
  args: { provider: providerValidator, ...meetingInputValidator },
  handler: async (ctx, args): Promise<ProviderMeetingResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    return createProviderMeetingForUser(ctx, actorUserId, args);
  },
});

/** Busy intervals (epoch ms) on the connection's primary Google Calendar. */
export async function googleBusyIntervals(
  ctx: ActionCtx,
  connection: StoredConnection,
  timeMin: string,
  timeMax: string,
) {
  const accessToken = await accessTokenForConnection(ctx, connection);
  const response = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeMin, timeMax, items: [{ id: "primary" }] }),
  });
  const body = (await requireSuccessfulJson(response, "Google Calendar")) as {
    calendars?: Record<string, { busy?: Array<{ start: string; end: string }>; errors?: unknown[] }>;
  };
  const calendar = body.calendars?.primary;
  if (calendar?.errors?.length) throw new ConvexError("Google Calendar did not return availability.");
  return (calendar?.busy ?? []).map((item) => ({ start: Date.parse(item.start), end: Date.parse(item.end) }));
}

/**
 * Creates a provider meeting as `actorUserId` (their connection and calendar). Used by the signed-in
 * action above and by public booking links, which act as the link's salesperson.
 */
export async function createProviderMeetingForUser(
  ctx: ActionCtx,
  actorUserId: Id<"users">,
  args: MeetingRequest,
): Promise<ProviderMeetingResult> {
    const normalizedInput = normalizeMeetingInput({
      ...args,
      attendeeUserIds: args.attendeeUserIds ?? [],
      sendInvitations: args.sendInvitations ?? true,
      conferenceProvider: args.provider,
    });
    const prepared = (await ctx.runQuery(internal.calendar.getProviderConnectionForAction, {
      actorUserId,
      provider: args.provider,
      requestKey: normalizedInput.requestKey,
      attendeeUserIds: normalizedInput.attendeeUserIds as Array<Id<"users">>,
      demoId: args.demoId,
      wholeTeam: args.wholeTeam,
    })) as PreparedProviderContext;
    if (prepared.existingEvent) {
      return {
        calendarEventId: prepared.existingEvent._id,
        joinUrl: prepared.existingEvent.joinUrl ?? null,
        alreadyCreated: true,
        invitations: null,
      };
    }
    if (!prepared.connection)
      throw new ConvexError("Connect this calendar provider before creating a meeting.");
    const input = normalizeMeetingInput({
      ...normalizedInput,
      attendeeEmails: excludeProviderAccountEmail(
        [
          ...normalizedInput.attendeeEmails,
          ...prepared.internalAttendees.flatMap((attendee) =>
            attendee.email ? [attendee.email] : [],
          ),
        ],
        prepared.connection?.providerEmail,
      ),
    });
    const timing = getDemoTiming(input.date, input.time, prepared.timeZone, {
      requireFuture: true,
    });
    const endAt = endAtForDuration(timing.scheduledAt, input.durationMinutes);
    const accessToken = await accessTokenForConnection(ctx, prepared.connection);
    const providerMeeting =
      args.provider === "google_meet"
        ? await createGoogleMeeting(
            accessToken,
            input,
            timing.scheduledAt,
            endAt,
            prepared.timeZone,
            {
              guestsCanInviteOthers: args.guestsCanInviteOthers,
              createOpenSpace: canOpenMeetAccess({
                ...prepared.connection,
                scopes: prepared.connection.scopes ?? [],
              }),
              autoTranscribe: canAutoTranscribeMeet({
                ...prepared.connection,
                scopes: prepared.connection.scopes ?? [],
              }),
            },
          )
        : await createZoomMeeting(accessToken, input, timing.scheduledAt);

    let stored: {
      calendarEventId: Id<"crm_calendar_events">;
      joinUrl: string | null;
      alreadyCreated: boolean;
    };
    try {
      stored = (await ctx.runMutation(internal.calendar.persistMeetingFromAction, {
        actorUserId,
        requestKey: input.requestKey,
        title: input.title,
        startAt: timing.scheduledAt,
        endAt,
        attendeeLabel: input.attendeeLabel || input.attendeeEmails.join(", "),
        attendeeEmails: input.attendeeEmails,
        attendeeUserIds: prepared.internalAttendees.map((attendee) => attendee.userId),
        durationMinutes: input.durationMinutes,
        locationMode: "Video",
        notes: input.notes,
        conferenceProvider: args.provider,
        ...providerMeeting,
        invitationStatus:
          args.provider === "google_meet"
            ? input.sendInvitations && input.attendeeEmails.length
              ? "provider_managed"
              : "not_applicable"
            : input.sendInvitations && input.attendeeEmails.length
              ? "pending"
              : "not_applicable",
        sendInvitations: input.sendInvitations,
        demoId: args.demoId,
        ...(args.wholeTeam ? { blockScope: "team" as const } : {}),
      })) as typeof stored;
    } catch (error) {
      await deleteProviderMeetingBestEffort(args.provider, accessToken, providerMeeting);
      throw error;
    }

    if (stored.alreadyCreated) {
      await deleteProviderMeetingBestEffort(args.provider, accessToken, providerMeeting);
      return { ...stored, invitations: null };
    }

    let invitations = null;
    if (args.provider === "zoom" && providerMeeting.joinUrl && input.sendInvitations) {
      invitations = await sendMeetingEmails(ctx, {
        calendarEventId: stored.calendarEventId,
        provider: "zoom",
        recipientEmails: input.attendeeEmails,
        title: input.title,
        ownerName: externalDisplayName(prepared.actor),
        startAt: timing.scheduledAt,
        endAt,
        joinUrl: providerMeeting.joinUrl,
        timeZone: prepared.timeZone,
        notes: input.notes,
        replyTo: prepared.connection.providerEmail,
      });
      const invitationStatus = invitationStatusFor(invitations.sent, invitations.failed);
      await ctx.runMutation(internal.calendar.setMeetingInvitationStatus, {
        calendarEventId: stored.calendarEventId,
        invitationStatus,
      });
    }
    if (args.provider === "google_meet" && input.sendInvitations && input.attendeeEmails.length) {
      invitations = {
        sent: input.attendeeEmails.length,
        failed: 0,
        managedByProvider: true,
      };
    }
    if (args.provider === "google_meet" && providerMeeting.linkStatus === "provisioning") {
      await ctx.scheduler.runAfter(2_000, internal.calendarIntegrations.refreshGoogleMeetingLink, {
        calendarEventId: stored.calendarEventId,
        attempt: 1,
      });
    }
    return { ...stored, invitations };
}

export const resendMeetingInvitations = action({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args): Promise<InvitationDeliveryResult> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = (await ctx.runQuery(internal.calendar.prepareMeetingInvitationDelivery, {
      actorUserId,
      calendarEventId: args.calendarEventId,
    })) as PreparedInvitationContext;
    const recipientEmails: string[] = prepared.event.attendeeEmails ?? [];
    if (!prepared.event.joinUrl) {
      throw new ConvexError("The meeting link is not ready yet. Please try again shortly.");
    }

    const result = await sendMeetingEmails(ctx, {
      calendarEventId: args.calendarEventId,
      provider: prepared.event.conferenceProvider,
      recipientEmails,
      title: prepared.event.title,
      ownerName: externalDisplayName(prepared.actor),
      startAt: prepared.event.startAt,
      endAt: prepared.event.endAt,
      joinUrl: prepared.event.joinUrl,
      timeZone: prepared.timeZone,
      notes: prepared.event.notes,
      replyTo:
        normalizeOptionalAttendeeEmail(
          prepared.connection?.providerEmail || prepared.actor.email,
        ) ?? undefined,
      fallback: prepared.event.conferenceProvider === "google_meet",
      deliveryKey: "resend-" + randomBytes(8).toString("hex"),
    });
    await ctx.runMutation(internal.calendar.setMeetingInvitationStatus, {
      calendarEventId: args.calendarEventId,
      invitationStatus: invitationStatusFor(result.sent, result.failed),
    });
    return { ...result, managedByProvider: false };
  },
});

async function deleteProviderEvent(
  ctx: ActionCtx,
  event: Doc<"crm_calendar_events">,
  connection: StoredConnection | null,
) {
  if (!event.conferenceProvider) {
    // A meeting without a video link: remove its Google Calendar copy (Google tells the guests).
    if (event.googleEventId) await deleteGoogleEvent(ctx, connection, event.googleEventId);
    return;
  }
  if (!connection)
    throw new ConvexError("Reconnect the meeting owner's provider account before cancelling.");
  const token = await accessTokenForConnection(ctx, connection);
  let response: Response;
  if (event.conferenceProvider === "google_meet") {
    if (!event.providerEventId) throw new ConvexError("Google event ID is missing.");
    const url = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(event.providerCalendarId || "primary")}/events/${encodeURIComponent(event.providerEventId)}`,
    );
    url.searchParams.set("sendUpdates", "all");
    response = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
  } else {
    if (!event.providerMeetingId) throw new ConvexError("Zoom meeting ID is missing.");
    response = await fetch(
      `https://api.zoom.us/v2/meetings/${encodeURIComponent(event.providerMeetingId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
    );
  }
  if (!response.ok && response.status !== 404) {
    throw new ConvexError(
      safeProviderError(
        response.status,
        await responseJson(response),
        event.conferenceProvider === "zoom" ? "Zoom" : "Google Calendar",
      ),
    );
  }
}

async function sendZoomCancellationEmails(
  ctx: ActionCtx,
  event: Doc<"crm_calendar_events">,
  connection: StoredConnection | null,
  timeZone: string,
) {
  if (event.conferenceProvider !== "zoom" || !event.attendeeEmails?.length) return 0;
  const result = await sendMeetingEmails(ctx, {
    calendarEventId: event._id,
    provider: "zoom",
    recipientEmails: event.attendeeEmails,
    title: event.title,
    ownerName: event.ownerName,
    startAt: event.startAt,
    endAt: event.endAt,
    joinUrl: event.joinUrl ?? "",
    timeZone,
    notes: event.notes,
    replyTo: connection?.providerEmail,
    cancelled: true,
  });
  return result.failed;
}

// Scheduled by demo cancel / reschedule / delete. If the provider call fails the meeting
// stays active, and the demo details show it so it can be cancelled from Calendar.
export const cancelDemoMeeting = internalAction({
  args: { calendarEventId: v.id("crm_calendar_events"), actorUserId: v.id("users") },
  handler: async (ctx, args): Promise<{ cancelled: boolean }> => {
    const prepared = await ctx.runQuery(internal.calendar.prepareDemoMeetingCancellation, {
      calendarEventId: args.calendarEventId,
    });
    if (!prepared || prepared.event.eventStatus === "cancelled") return { cancelled: false };
    const connection = prepared.connection as StoredConnection | null;
    await deleteProviderEvent(ctx, prepared.event, connection);
    const result: { cancelled: boolean } = await ctx.runMutation(internal.calendar.markDemoMeetingCancelled, {
      calendarEventId: args.calendarEventId,
      actorUserId: args.actorUserId,
    });
    if (result.cancelled) {
      await sendZoomCancellationEmails(ctx, prepared.event, connection, prepared.timeZone);
    }
    return result;
  },
});

export const cancelMeeting = action({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = await ctx.runQuery(internal.calendar.prepareMeetingCancellation, {
      actorUserId,
      calendarEventId: args.calendarEventId,
    });
    if (prepared.event.eventStatus === "cancelled") return { cancelled: false, emailFailures: 0 };
    const connection = prepared.connection as StoredConnection | null;
    await deleteProviderEvent(ctx, prepared.event, connection);
    await ctx.runMutation(internal.calendar.markMeetingCancelled, {
      actorUserId,
      calendarEventId: args.calendarEventId,
    });
    const emailFailures = await sendZoomCancellationEmails(
      ctx,
      prepared.event,
      connection,
      prepared.timeZone,
    );
    return { cancelled: true, emailFailures };
  },
});

/** cancelMeeting for a given user (admin tools such as bookingLinkActions.moveGroupSession). */
export const cancelMeetingAsUser = internalAction({
  args: { actorUserId: v.id("users"), calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args): Promise<{ cancelled: boolean }> => {
    const prepared = await ctx.runQuery(internal.calendar.prepareMeetingCancellation, args);
    if (prepared.event.eventStatus === "cancelled") return { cancelled: false };
    const connection = prepared.connection as StoredConnection | null;
    await deleteProviderEvent(ctx, prepared.event, connection);
    await ctx.runMutation(internal.calendar.markMeetingCancelled, args);
    await sendZoomCancellationEmails(ctx, prepared.event, connection, prepared.timeZone);
    return { cancelled: true };
  },
});

export const retryFailedInvitations = action({
  args: { calendarEventId: v.id("crm_calendar_events") },
  handler: async (ctx, args) => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = await ctx.runQuery(internal.calendar.getFailedMeetingInvitations, {
      actorUserId,
      calendarEventId: args.calendarEventId,
    });
    const provider = prepared.event.conferenceProvider;
    if (!provider || !prepared.event.joinUrl) {
      throw new ConvexError("The provider meeting link is not ready for invitation delivery.");
    }
    const result = await sendMeetingEmails(ctx, {
      calendarEventId: args.calendarEventId,
      provider,
      recipientEmails: prepared.recipientEmails,
      title: prepared.event.title,
      ownerName: externalDisplayName(prepared.actor),
      startAt: prepared.event.startAt,
      endAt: prepared.event.endAt,
      joinUrl: prepared.event.joinUrl,
      timeZone: prepared.timeZone,
      notes: prepared.event.notes,
      replyTo:
        normalizeOptionalAttendeeEmail(
          prepared.connection?.providerEmail || prepared.actor.email,
        ) ?? undefined,
      fallback: provider === "google_meet",
      deliveryKey: "retry-" + randomBytes(8).toString("hex"),
    });
    const refreshed = await ctx.runQuery(internal.calendar.getFailedMeetingInvitations, {
      actorUserId,
      calendarEventId: args.calendarEventId,
    });
    const remainingFailures = refreshed.recipientEmails.length;
    const totalRecipients = refreshed.event.attendeeEmails?.length ?? 0;
    await ctx.runMutation(internal.calendar.setMeetingInvitationStatus, {
      calendarEventId: args.calendarEventId,
      invitationStatus: invitationStatusFor(totalRecipients - remainingFailures, remainingFailures),
    });
    return result;
  },
});

type PreparedAttendeeChange = {
  actor: { _id: Id<"users">; fullName: string; email?: string };
  event: Doc<"crm_calendar_events"> | null;
  organizerName: string;
  connection: StoredConnection | null;
  people: Array<{ userId: Id<"users">; fullName: string; email: string | null }>;
  externalEmails: string[];
  previous: { userIds: string[]; emails: string[] };
  timeZone: string;
};

/**
 * Options > Add people on a meeting or demo. `attendeeUserIds` / `externalEmails` are the full new
 * list. Google Meet events are updated on the organizer's Google Calendar first (Google emails the
 * new guests their invitation), Zoom meetings email the link to newly added people, and only then
 * is the CRM updated; newly added team members also get a CRM notice (meetingAttendeeEmails.ts).
 */
export const updateMeetingAttendees = action({
  args: {
    meetingId: v.string(),
    attendeeUserIds: v.array(v.id("users")),
    externalEmails: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<{ added: number; removed: number; invitesFailed: number }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = (await ctx.runQuery(internal.calendar.prepareAttendeeChange, {
      actorUserId,
      meetingId: args.meetingId,
      attendeeUserIds: args.attendeeUserIds,
      externalEmails: args.externalEmails,
    })) as PreparedAttendeeChange;
    const event = prepared.event;
    const teamEmails = prepared.people.flatMap((person) => (person.email ? [person.email] : []));
    const allEmails = event ? googleAttendeeEmails([...teamEmails, ...prepared.externalEmails]) : [];
    const previousEmails = new Set(prepared.previous.emails.map((email) => email.toLowerCase()));
    const addedEmails = allEmails.filter((email) => !previousEmails.has(email));
    let invitesFailed = 0;

    const googleRef = event ? googleEventRef(event) : null;
    if (event && googleRef) {
      if (!prepared.connection || prepared.connection.status !== "connected") {
        throw new ConvexError(
          `${prepared.organizerName} needs to reconnect Google Calendar in Calendar > Integrations before people can be added.`,
        );
      }
      const token = await accessTokenForConnection(ctx, prepared.connection);
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(googleRef.calendarId)}/events/${encodeURIComponent(googleRef.eventId)}`,
      );
      url.searchParams.set("sendUpdates", "all");
      const response = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          attendees: googleAttendeeEmails(allEmails, prepared.connection.providerEmail).map((email) => ({ email })),
        }),
      });
      if (!response.ok) {
        throw new ConvexError(
          safeProviderError(response.status, await responseJson(response), "Google Calendar"),
        );
      }
    } else if (event?.conferenceProvider === "zoom" && event.joinUrl && addedEmails.length) {
      const result = await sendMeetingEmails(ctx, {
        calendarEventId: event._id,
        provider: "zoom",
        recipientEmails: addedEmails,
        title: event.title,
        ownerName: prepared.organizerName,
        startAt: event.startAt,
        endAt: event.endAt,
        joinUrl: event.joinUrl,
        timeZone: prepared.timeZone,
        notes: event.notes,
        replyTo: prepared.connection?.providerEmail,
        deliveryKey: "added-" + randomBytes(8).toString("hex"),
      });
      invitesFailed = result.failed;
    }

    const diff = await ctx.runMutation(internal.calendar.applyAttendeeChange, {
      actorUserId,
      meetingId: args.meetingId,
      attendeeUserIds: prepared.people.map((person) => person.userId),
      // A demo without an online meeting lists outside people by email in its attendee names.
      attendeeEmails: event ? allEmails : prepared.externalEmails,
      googleInvite: Boolean(googleRef),
      // No Google or Zoom invitation reaches outside guests of a demo / local meeting: the CRM emails them.
      // (A meeting copied to Google Calendar gets Google's invitation instead.)
      notifyOutside: !event?.conferenceProvider && !googleRef,
    });
    return {
      added: diff.addedUserIds.length + diff.addedEmails.filter((email) => !teamEmails.includes(email)).length,
      removed: diff.removedUserIds.length + diff.removedEmails.length,
      invitesFailed,
    };
  },
});

export const refreshGoogleMeetingLink = internalAction({
  args: { calendarEventId: v.id("crm_calendar_events"), attempt: v.number() },
  handler: async (ctx, args) => {
    const prepared = await ctx.runQuery(internal.calendar.getMeetingForLinkRefresh, {
      calendarEventId: args.calendarEventId,
    });
    if (!prepared || prepared.event.linkStatus !== "provisioning" || !prepared.connection) return;
    const token = await accessTokenForConnection(ctx, prepared.connection);
    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(prepared.event.providerCalendarId || "primary")}/events/${encodeURIComponent(prepared.event.providerEventId || "")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (response.ok) {
      const body = await responseJson(response);
      const conferenceData = body.conferenceData as
        | { entryPoints?: Array<{ entryPointType?: string; uri?: string }> }
        | undefined;
      const videoEntryPoint = conferenceData?.entryPoints?.find(
        (entryPoint) => entryPoint.entryPointType === "video",
      );
      const joinUrl = String(body.hangoutLink ?? videoEntryPoint?.uri ?? "");
      if (joinUrl) {
        await ctx.runMutation(internal.calendar.updateMeetingLink, {
          calendarEventId: args.calendarEventId,
          joinUrl,
          linkStatus: "ready",
        });
        return;
      }
    }
    if (args.attempt < 5) {
      await ctx.scheduler.runAfter(
        args.attempt * 3_000,
        internal.calendarIntegrations.refreshGoogleMeetingLink,
        {
          calendarEventId: args.calendarEventId,
          attempt: args.attempt + 1,
        },
      );
    } else {
      await ctx.runMutation(internal.calendar.updateMeetingLink, {
        calendarEventId: args.calendarEventId,
        joinUrl: "",
        linkStatus: "failed",
      });
    }
  },
});

function calendarOAuthReturnUrl(provider: ConferenceProvider, status: string) {
  const url = new URL("/calendar", appUrl());
  url.searchParams.set("integration", provider === "google_meet" ? "google" : "zoom");
  url.searchParams.set("status", status);
  return url.toString();
}

/**
 * Group sessions (booking link for a time): puts every registrant on the shared Google event so they
 * can join without being let in. Guests cannot see each other, and Google sends no emails (the CRM
 * sends each registrant their own confirmation). Rewrites the full list from the CRM each run, so
 * a burst of registrations settles on everyone.
 */
export const syncGroupSessionAttendees = internalAction({
  args: { timeLinkId: v.id("crm_time_booking_links") },
  handler: async (ctx, args) => {
    const sync = await ctx.runQuery(internal.bookingLinks.getGroupSessionSync, { timeLinkId: args.timeLinkId });
    if (!sync || sync.connection.status !== "connected") return null;
    try {
      const token = await accessTokenForConnection(ctx, sync.connection as StoredConnection);
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(sync.providerCalendarId)}/events/${encodeURIComponent(sync.providerEventId)}`,
      );
      url.searchParams.set("sendUpdates", "none");
      const response = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          attendees: googleAttendeeEmails(sync.emails, sync.connection.providerEmail).map((email) => ({ email })),
          guestsCanSeeOtherGuests: false,
          guestsCanInviteOthers: false,
        }),
      });
      if (!response.ok) {
        console.error(`Group session attendee sync failed: ${safeProviderError(response.status, await responseJson(response), "Google Calendar")}`);
      }
    } catch (error) {
      console.error(`Group session attendee sync failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Meetings without a video link on Google Calendar, and Change date & time for meetings.

const GOOGLE_EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars";

/** Deletes a Google Calendar event (Google emails its guests); a missing event counts as deleted. */
async function deleteGoogleEvent(ctx: ActionCtx, connection: StoredConnection | null, googleEventId: string) {
  if (!connection) throw new ConvexError("Reconnect the organizer's Google Calendar before cancelling.");
  const token = await accessTokenForConnection(ctx, connection);
  const url = new URL(`${GOOGLE_EVENTS_URL}/primary/events/${encodeURIComponent(googleEventId)}`);
  url.searchParams.set("sendUpdates", "all");
  const response = await fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new ConvexError(safeProviderError(response.status, await responseJson(response), "Google Calendar"));
  }
}

/**
 * Copies a meeting without a video link (calendar.createCalendarEvent) to the organizer's Google
 * Calendar, with its guests and team members invited. `sendUpdates: "all"` emails them Google's
 * invitation. Never throws: a failure is stored on the meeting (googleSyncStatus "failed").
 */
async function mirrorMeeting(
  ctx: ActionCtx,
  calendarEventId: Id<"crm_calendar_events">,
  sendUpdates: "all" | "none",
): Promise<"synced" | "failed" | "skipped"> {
  const context = await ctx.runQuery(internal.calendar.getGoogleMirrorContext, { calendarEventId });
  if (!context) return "skipped";
  const connection = context.connection as StoredConnection;
  try {
    const { event, timeZone } = context;
    const start = calendarInstant(event.startAt, timeZone);
    if (!Number.isFinite(start)) throw new Error("The meeting time could not be read.");
    const endParsed = event.endAt ? calendarInstant(event.endAt, timeZone) : NaN;
    const end =
      Number.isFinite(endParsed) && endParsed > start
        ? endParsed
        : start + (event.durationMinutes ?? 60) * 60_000;
    const token = await accessTokenForConnection(ctx, connection);
    const url = new URL(`${GOOGLE_EVENTS_URL}/primary/events`);
    url.searchParams.set("sendUpdates", sendUpdates);
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        googleMirrorEventPayload({
          title: event.title,
          notes: event.notes,
          startAt: new Date(start).toISOString(),
          endAt: new Date(end).toISOString(),
          timeZone,
          attendeeEmails: googleAttendeeEmails(context.guestEmails, connection.providerEmail),
          locationMode: event.locationMode,
        }),
      ),
    });
    const body = await requireSuccessfulJson(response, "Google Calendar");
    const googleEventId = String(body.id ?? "");
    if (!googleEventId) throw new Error("Google Calendar did not return the event.");
    const saved = await ctx.runMutation(internal.calendar.setGoogleMirror, { calendarEventId, googleEventId });
    // The meeting was deleted meanwhile: don't leave an orphan on Google Calendar.
    if (!saved.stored) await deleteGoogleEvent(ctx, connection, googleEventId).catch(() => {});
    return "synced";
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google Calendar request failed.";
    console.warn(`Could not add meeting ${calendarEventId} to Google Calendar: ${message}`);
    await ctx.runMutation(internal.calendar.setGoogleMirror, { calendarEventId, error: message });
    return "failed";
  }
}

export const mirrorMeetingToGoogle = internalAction({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    sendUpdates: v.union(v.literal("all"), v.literal("none")),
  },
  handler: async (ctx, args): Promise<{ result: "synced" | "failed" | "skipped" }> => ({
    result: await mirrorMeeting(ctx, args.calendarEventId, args.sendUpdates),
  }),
});

/** Removes a deleted meeting's Google Calendar copy (calendar.deleteCalendarEvent). */
export const deleteGoogleMirror = internalAction({
  args: { organizerUserId: v.id("users"), googleEventId: v.string() },
  handler: async (ctx, args): Promise<{ deleted: boolean }> => {
    const connection = (await ctx.runQuery(internal.calendar.getConnectedGoogleForUser, {
      userId: args.organizerUserId,
    })) as StoredConnection | null;
    if (!connection) return { deleted: false };
    try {
      await deleteGoogleEvent(ctx, connection, args.googleEventId);
      return { deleted: true };
    } catch (error) {
      console.warn(`Could not remove Google Calendar event ${args.googleEventId}: ${String(error)}`);
      return { deleted: false };
    }
  },
});

/**
 * One-off: puts upcoming meetings without a video link on their organizer's Google Calendar
 * (made before meetings were copied there). Guests are not emailed again (sendUpdates "none").
 *   npx convex run calendarIntegrations:backfillGoogleMirrors '{"dryRun":true}'
 */
export const backfillGoogleMirrors = internalAction({
  args: { dryRun: v.boolean() },
  handler: async (
    ctx,
    args,
  ): Promise<{ targets: number; synced: number; failed: number; skipped: number; meetings: string[] }> => {
    const targets: Array<{ calendarEventId: Id<"crm_calendar_events">; title: string; startAt: string; organizer: string }> =
      await ctx.runQuery(internal.calendar.listGoogleMirrorBackfillTargets, {});
    const summary = { targets: targets.length, synced: 0, failed: 0, skipped: 0, meetings: [] as string[] };
    for (const target of targets) {
      summary.meetings.push(`${target.startAt} ${target.title} (${target.organizer})`);
      if (args.dryRun) continue;
      summary[await mirrorMeeting(ctx, target.calendarEventId, "none")] += 1;
    }
    console.log(JSON.stringify({ dryRun: args.dryRun, ...summary }));
    return summary;
  },
});

/**
 * Change date & time on a meeting. Google events (Meet meetings and copies of meetings without a
 * video link) move on the organizer's Google Calendar first, and Google emails the guests the new
 * time; Zoom meetings move in Zoom and the guests get a CRM email with the new time. Then the CRM
 * meeting is updated (reminders follow the new time).
 */
export const rescheduleMeeting = action({
  args: {
    calendarEventId: v.id("crm_calendar_events"),
    date: v.string(),
    time: v.string(),
    durationMinutes: v.number(),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ rescheduled: true; guestsNotified: boolean; emailFailures: number }> => {
    const actorUserId = await getAuthUserId(ctx);
    if (!actorUserId) throw new ConvexError("Not authenticated.");
    const prepared = await ctx.runQuery(internal.calendar.prepareMeetingReschedule, {
      actorUserId,
      ...args,
    });
    const { event, timeZone } = prepared;
    const connection = prepared.connection as StoredConnection | null;
    const googleRef = googleEventRef(event);
    const needsProvider = Boolean(googleRef || event.conferenceProvider === "zoom");
    if (needsProvider && (!connection || connection.status !== "connected")) {
      throw new ConvexError(
        `${prepared.organizerName} needs to reconnect ${event.conferenceProvider === "zoom" ? "Zoom" : "Google Calendar"} in Calendar > Integrations before this meeting can be moved.`,
      );
    }

    let providerUpdatedAt: string | undefined;
    let guestsNotified = false;
    let emailFailures = 0;
    const hasGuests =
      (event.attendeeEmails?.length ?? 0) > 0 || (event.attendeeUserIds?.length ?? 0) > 0;
    if (googleRef && connection) {
      const token = await accessTokenForConnection(ctx, connection);
      const url = new URL(
        `${GOOGLE_EVENTS_URL}/${encodeURIComponent(googleRef.calendarId)}/events/${encodeURIComponent(googleRef.eventId)}`,
      );
      // Guests Google invited get the new time; quietly copied meetings stay quiet.
      const notify = hasGuests && (googleRef.mirror ? Boolean(event.sendInvitations) : true);
      url.searchParams.set("sendUpdates", notify ? "all" : "none");
      const response = await fetch(url, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          start: { dateTime: prepared.startAt, timeZone },
          end: { dateTime: prepared.endAt, timeZone },
        }),
      });
      const body = await requireSuccessfulJson(response, "Google Calendar");
      providerUpdatedAt = typeof body.updated === "string" ? body.updated : undefined;
      guestsNotified = notify;
    } else if (event.conferenceProvider === "zoom" && connection) {
      if (!event.providerMeetingId) throw new ConvexError("Zoom meeting ID is missing.");
      const token = await accessTokenForConnection(ctx, connection);
      const response = await fetch(
        `https://api.zoom.us/v2/meetings/${encodeURIComponent(event.providerMeetingId)}`,
        {
          method: "PATCH",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            start_time: prepared.startAt.replace(/\.\d{3}Z$/, "Z"),
            duration: prepared.durationMinutes,
            timezone: "UTC",
          }),
        },
      );
      if (!response.ok) {
        throw new ConvexError(safeProviderError(response.status, await responseJson(response), "Zoom"));
      }
    }

    // Provider meetings and Google copies store UTC instants; local meetings keep wall time.
    const utc = Boolean(event.conferenceProvider || event.googleEventId);
    await ctx.runMutation(internal.calendar.applyMeetingReschedule, {
      actorUserId,
      calendarEventId: event._id,
      startAt: utc ? prepared.startAt : prepared.wallStartAt,
      endAt: utc ? prepared.endAt : prepared.wallEndAt,
      durationMinutes: prepared.durationMinutes,
      providerUpdatedAt,
    });

    if (
      event.conferenceProvider === "zoom" &&
      event.joinUrl &&
      event.sendInvitations &&
      event.attendeeEmails?.length
    ) {
      const result = await sendMeetingEmails(ctx, {
        calendarEventId: event._id,
        provider: "zoom",
        recipientEmails: event.attendeeEmails,
        title: event.title,
        ownerName: prepared.organizerName,
        startAt: prepared.startAt,
        endAt: prepared.endAt,
        joinUrl: event.joinUrl,
        timeZone,
        notes: event.notes,
        replyTo: connection?.providerEmail,
        rescheduled: true,
        deliveryKey: "reschedule-" + randomBytes(8).toString("hex"),
      });
      guestsNotified = result.sent > 0;
      emailFailures = result.failed;
    }
    return { rescheduled: true, guestsNotified, emailFailures };
  },
});
