import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { forecastResend } from "./forecastEmails";
import { parseZernioWebhook, verifyZernioSignature } from "./whatsapp.lib";
import { parseFathomMeeting, verifyStandardWebhook } from "./conversations.lib";
import { mapZernioPost } from "./social.lib";
import { captureKeys, parseCaptureBody } from "./automations.lib";

const http = httpRouter();

async function calendarOAuthCallback(
  ctx: ActionCtx,
  request: Request,
  provider: "google_meet" | "zoom",
) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state")?.trim() ?? "";
  const code = url.searchParams.get("code")?.trim() || undefined;
  const providerError = url.searchParams.get("error")?.trim() || undefined;
  const isLeadIntelligence =
    provider === "google_meet" && state.startsWith("lead-intelligence.");
  try {
    if (!state) throw new Error("OAuth state is missing.");
    if (isLeadIntelligence) {
      const result = await ctx.runAction(internal.googleIntelligenceActions.completeOAuth, {
        state,
        code,
        providerError,
      });
      return Response.redirect(result.redirectUrl, 303);
    }
    const result = await ctx.runAction(internal.calendarIntegrations.completeOAuth, {
      provider,
      state,
      code,
      providerError,
    });
    return Response.redirect(result.redirectUrl, 303);
  } catch {
    const appUrl = isLeadIntelligence
      ? process.env.LEAD_INTELLIGENCE_APP_URL?.trim() || process.env.CALENDAR_APP_URL?.trim()
      : process.env.CALENDAR_APP_URL?.trim();
    if (!appUrl)
      return new Response("Calendar integration could not be completed.", { status: 400 });
    const redirect = new URL(
      isLeadIntelligence ? "/lead-intelligence/google-analytics" : "/calendar",
      appUrl,
    );
    if (!isLeadIntelligence) {
      redirect.searchParams.set("integration", provider === "zoom" ? "zoom" : "google");
    }
    redirect.searchParams.set("status", "error");
    return Response.redirect(redirect.toString(), 303);
  }
}

http.route({
  path: "/calendar-oauth/google/callback",
  method: "GET",
  handler: httpAction((ctx, request) => calendarOAuthCallback(ctx, request, "google_meet")),
});

http.route({
  path: "/calendar-oauth/zoom/callback",
  method: "GET",
  handler: httpAction((ctx, request) => calendarOAuthCallback(ctx, request, "zoom")),
});

http.route({
  path: "/meta-oauth/callback",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const state = url.searchParams.get("state")?.trim() ?? "";
    const code = url.searchParams.get("code")?.trim() || undefined;
    const providerError = url.searchParams.get("error")?.trim() || undefined;
    try {
      if (!state.startsWith("meta-intelligence.")) throw new Error("Invalid Meta OAuth state.");
      const result = await ctx.runAction(internal.metaIntelligenceActions.completeOAuth, {
        state,
        code,
        providerError,
      });
      return Response.redirect(result.redirectUrl, 303);
    } catch {
      const appUrl =
        process.env.META_ADS_APP_URL?.trim() ||
        process.env.LEAD_INTELLIGENCE_APP_URL?.trim() ||
        process.env.CALENDAR_APP_URL?.trim();
      if (!appUrl) return new Response("Meta Ads integration could not be completed.", { status: 400 });
      const redirect = new URL("/lead-intelligence/meta-ads", appUrl);
      redirect.searchParams.set("status", providerError ? "denied" : "error");
      return Response.redirect(redirect.toString(), 303);
    }
  }),
});

async function hmacHex(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

http.route({
  path: "/calendar-oauth/zoom/deauthorize",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const bodyText = await request.text();
    const timestamp = request.headers.get("x-zm-request-timestamp") ?? "";
    const suppliedSignature = request.headers.get("x-zm-signature") ?? "";
    const secret = process.env.ZOOM_WEBHOOK_SECRET_TOKEN?.trim() ?? "";
    const timestampSeconds = Number(timestamp);
    const timestampIsFresh =
      Number.isFinite(timestampSeconds) &&
      Math.abs(Date.now() - timestampSeconds * 1_000) <= 5 * 60 * 1_000;
    const expectedSignature = secret
      ? `v0=${await hmacHex(secret, `v0:${timestamp}:${bodyText}`)}`
      : "";
    if (!secret || !timestampIsFresh || suppliedSignature !== expectedSignature) {
      return new Response("Invalid Zoom webhook signature.", { status: 401 });
    }
    let body: {
      event?: string;
      payload?: {
        plainToken?: string;
        object?: { account_id?: string; user_id?: string };
      };
    };
    try {
      body = JSON.parse(bodyText) as typeof body;
    } catch {
      return new Response("Invalid Zoom webhook payload.", { status: 400 });
    }
    if (body.event === "endpoint.url_validation" && body.payload?.plainToken) {
      return Response.json({
        plainToken: body.payload.plainToken,
        encryptedToken: await hmacHex(secret, body.payload.plainToken),
      });
    }
    if (body.event === "app_deauthorized") {
      const providerAccountId = body.payload?.object?.user_id || body.payload?.object?.account_id;
      if (providerAccountId) {
        await ctx.runMutation(internal.calendar.removeZoomConnectionByProviderAccount, {
          providerAccountId,
        });
      }
    }
    return new Response(null, { status: 204 });
  }),
});

// Zernio WhatsApp delivery and reply updates (registered from WhatsApp > Settings).
http.route({
  path: "/zernio-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const bodyText = await request.text();
    const secret = process.env.ZERNIO_WEBHOOK_SECRET?.trim() ?? "";
    const signature = request.headers.get("x-zernio-signature") ?? request.headers.get("x-late-signature");
    if (!(await verifyZernioSignature(secret, bodyText, signature))) {
      return new Response("Invalid signature.", { status: 401 });
    }
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return new Response("Invalid payload.", { status: 400 });
    }
    const parsed = parseZernioWebhook(body);
    if (parsed.event) await ctx.runMutation(internal.whatsapp.handleWebhookEvent, parsed);
    return new Response(null, { status: 204 });
  }),
});

// Fathom "new meeting content ready" deliveries (Conversations). Each user's webhook has its own
// route token (?c=...) because payloads don't say whose Fathom account they came from.
http.route({
  path: "/fathom-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const routeToken = new URL(request.url).searchParams.get("c") ?? "";
    if (!routeToken || routeToken.length > 100) return new Response("Unknown webhook.", { status: 404 });
    const connection = await ctx.runQuery(internal.conversations.getFathomConnectionByToken, { routeToken });
    // 404 for a disconnected user, so Fathom stops retrying a webhook that is no longer wanted.
    if (!connection) return new Response("Unknown webhook.", { status: 404 });
    const bodyText = await request.text();
    const valid = await verifyStandardWebhook(
      connection.webhookSecret,
      {
        id: request.headers.get("webhook-id"),
        timestamp: request.headers.get("webhook-timestamp"),
        signature: request.headers.get("webhook-signature"),
      },
      bodyText,
    );
    if (!valid) return new Response("Invalid signature.", { status: 401 });
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return new Response("Invalid payload.", { status: 400 });
    }
    const meeting = parseFathomMeeting(body);
    // Test payloads and other events without a recording are acknowledged and ignored.
    if (meeting) await ctx.runMutation(internal.conversations.ingestFathomMeeting, { connectionId: connection._id, meeting });
    return new Response(null, { status: 204 });
  }),
});

// Zernio v2 publishing results for the Social Media CMS (Standard Webhooks signature; the secret
// came back when socialActions.registerWebhook created the webhook).
http.route({
  path: "/zernio-social-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = await ctx.runQuery(internal.social.getWebhookSecret, {});
    if (!secret) return new Response("Not configured.", { status: 404 });
    const bodyText = await request.text();
    const valid = await verifyStandardWebhook(
      secret,
      {
        id: request.headers.get("webhook-id"),
        timestamp: request.headers.get("webhook-timestamp"),
        signature: request.headers.get("webhook-signature"),
      },
      bodyText,
    );
    if (!valid) return new Response("Invalid signature.", { status: 401 });
    let body: { type?: unknown; data?: { object?: unknown } };
    try {
      body = JSON.parse(bodyText) as typeof body;
    } catch {
      return new Response("Invalid payload.", { status: 400 });
    }
    if (typeof body.type === "string" && body.type.startsWith("post.")) {
      const object = body.data?.object as { id?: unknown; platforms?: unknown } | undefined;
      const mapped = object && Array.isArray(object.platforms) ? mapZernioPost(object) : null;
      if (mapped) await ctx.runMutation(internal.social.applyZernioResult, mapped);
      else if (typeof object?.id === "string") {
        // Truncated delivery: read the full post from Zernio.
        await ctx.scheduler.runAfter(0, internal.socialActions.refreshByZernioId, { zernioPostId: object.id });
      }
    }
    return new Response(null, { status: 204 });
  }),
});

// Lead-capture automations (Zernio workflow webhook node): the chat answers of one contact.
// ?a= picks the automation; the X-CRM-Token header must match its secret.
http.route({
  path: "/zernio-automation-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const routeToken = new URL(request.url).searchParams.get("a") ?? "";
    if (!routeToken || routeToken.length > 100) return new Response("Unknown automation.", { status: 404 });
    const automation = await ctx.runQuery(internal.automations.getByRouteToken, { routeToken });
    if (!automation) return new Response("Unknown automation.", { status: 404 });
    const supplied = request.headers.get("x-crm-token") ?? "";
    let diff = supplied.length === automation.captureSecret.length ? 0 : 1;
    for (let i = 0; i < Math.min(supplied.length, automation.captureSecret.length); i++) {
      diff |= supplied.charCodeAt(i) ^ automation.captureSecret.charCodeAt(i);
    }
    if (diff !== 0) return new Response("Invalid token.", { status: 401 });
    const bodyText = (await request.text()).slice(0, 200_000);
    const values = parseCaptureBody(bodyText, captureKeys(automation.questionCount));
    await ctx.runMutation(internal.automations.recordCapturedLead, { automationId: automation._id, values });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }),
});

http.route({
  path: "/resend-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    return forecastResend.handleResendEventWebhook(ctx, request);
  }),
});

type EmailPreferenceState = "invalid" | "eligible" | "unsubscribed" | "blocked";

function emailPreferencePage(options: {
  state: EmailPreferenceState;
  token?: string;
  reason?: string | null;
  changed?: boolean;
}) {
  const encodedToken = options.token ? encodeURIComponent(options.token) : "";
  const content = {
    invalid: {
      title: "Preference link unavailable",
      message: "This email preference link is invalid. Please use the link from a recent email.",
      form: "",
    },
    eligible: {
      title: options.changed ? "You are subscribed" : "Email preferences",
      message: "This email address can receive Forecast outreach emails.",
      form: encodedToken
        ? `<form method="post" action="/forecast-unsubscribe?token=${encodedToken}"><button class="danger" type="submit">Unsubscribe</button></form>`
        : "",
    },
    unsubscribed: {
      title: "You are unsubscribed",
      message: "This email address will no longer receive Forecast outreach emails.",
      form: encodedToken
        ? `<form method="post" action="/forecast-unsubscribe?token=${encodedToken}&amp;action=subscribe"><button type="submit">Subscribe again</button></form>`
        : "",
    },
    blocked: {
      title: "Email delivery is paused",
      message:
        options.reason ||
        "This address cannot receive Forecast outreach because of a delivery or complaint block.",
      form: "",
    },
  }[options.state];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${content.title}</title><style>body{margin:0;background:#f8fafc;color:#1f2937;font-family:Arial,Helvetica,sans-serif}.card{max-width:560px;margin:12vh auto;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;box-shadow:0 12px 32px rgba(15,23,42,.08)}h1{margin:0 0 12px;font-size:24px}p{color:#4b5563;line-height:1.6}button{margin-top:16px;border:0;border-radius:8px;background:#2563eb;color:#fff;padding:11px 18px;font-weight:700;cursor:pointer}.danger{background:#dc2626}</style></head><body><main class="card"><h1>${content.title}</h1><p>${content.message}</p>${content.form}</main></body></html>`;
}

const unsubscribeHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
};

http.route({
  path: "/forecast-unsubscribe",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const token = new URL(request.url).searchParams.get("token")?.trim();
    const preference = token
      ? await ctx.runQuery(internal.forecastEmails.getEmailPreferenceByToken, { token })
      : ({ valid: false } as const);
    return new Response(
      emailPreferencePage({
        state: preference.valid ? preference.state : "invalid",
        token: preference.valid ? token : undefined,
        reason: preference.valid ? preference.reason : null,
      }),
      {
        status: preference.valid ? 200 : 404,
        headers: unsubscribeHeaders,
      },
    );
  }),
});

http.route({
  path: "/forecast-unsubscribe",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const token = url.searchParams.get("token")?.trim();
    if (!token) {
      return new Response(emailPreferencePage({ state: "invalid" }), {
        status: 404,
        headers: unsubscribeHeaders,
      });
    }
    const action = url.searchParams.get("action");
    const result =
      action === "subscribe"
        ? await ctx.runMutation(internal.forecastEmails.resubscribeByToken, { token })
        : await ctx.runMutation(internal.forecastEmails.unsubscribeByToken, { token });
    if (!result.accepted && !("state" in result && result.state === "blocked")) {
      return new Response(emailPreferencePage({ state: "invalid" }), {
        status: 404,
        headers: unsubscribeHeaders,
      });
    }
    const preference = await ctx.runQuery(internal.forecastEmails.getEmailPreferenceByToken, {
      token,
    });
    return new Response(
      emailPreferencePage({
        state: preference.valid ? preference.state : "invalid",
        token: preference.valid ? token : undefined,
        reason: preference.valid ? preference.reason : null,
        changed: result.accepted,
      }),
      {
        status: preference.valid ? 200 : 404,
        headers: unsubscribeHeaders,
      },
    );
  }),
});

function requireEnv(name: string) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }
  return value;
}

http.route({
  path: "/.well-known/openid-configuration",
  method: "GET",
  handler: httpAction(async () => {
    const issuerUrl = requireEnv("CONVEX_SITE_URL");

    return new Response(
      JSON.stringify({
        issuer: issuerUrl,
        jwks_uri: `${issuerUrl}/.well-known/jwks.json`,
        authorization_endpoint: `${issuerUrl}/oauth/authorize`,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=15, stale-while-revalidate=15, stale-if-error=86400",
        },
      },
    );
  }),
});

http.route({
  path: "/.well-known/jwks.json",
  method: "GET",
  // The public half of this deployment's JWT_PRIVATE_KEY (deployment variable JWKS). It must come from
  // the deployment, never the source: each deployment signs session tokens with its own key.
  handler: httpAction(async () => {
    return new Response(requireEnv("JWKS"), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=15, stale-while-revalidate=15, stale-if-error=86400",
      },
    });
  }),
});

export default http;
