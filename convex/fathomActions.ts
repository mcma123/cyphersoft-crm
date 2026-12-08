"use node";

// Fathom connector setup. A user pastes their Fathom API key (Fathom > Settings > API Access); we
// register a webhook in their Fathom account that sends each finished meeting (transcript, summary and
// action items) to /fathom-webhook?c=<routeToken> (see http.ts). Fathom keys are per user and payloads
// don't say whose account they came from, so each user gets their own unguessable route token.
//
// The API key is kept AES-256-GCM encrypted with CALENDAR_OAUTH_ENCRYPTION_KEY, only so the webhook
// can be removed on disconnect. It is never sent to the browser.
import { getAuthUserId } from "@convex-dev/auth/server";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, type ActionCtx } from "./_generated/server";

const FATHOM_API = "https://api.fathom.ai/external/v1";

function encryptionKey() {
  const raw = process.env.CALENDAR_OAUTH_ENCRYPTION_KEY;
  const value = raw ? Buffer.from(raw, "base64") : Buffer.alloc(0);
  if (value.length !== 32) {
    throw new ConvexError("The CRM's encryption key is not set up. Ask an administrator to set CALENDAR_OAUTH_ENCRYPTION_KEY.");
  }
  return value;
}

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

function decrypt(value: string) {
  const [iv, tag, encrypted] = value.split(".");
  if (!iv || !tag || !encrypted) throw new Error("Stored Fathom key is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

async function requireUser(ctx: ActionCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  const user = await ctx.runQuery(internal.conversations.getActiveUserForAction, { userId });
  if (!user) throw new ConvexError("Your account is not active.");
  return userId;
}

async function deleteWebhook(apiKey: string, webhookId: string) {
  const response = await fetch(`${FATHOM_API}/webhooks/${encodeURIComponent(webhookId)}`, {
    method: "DELETE",
    headers: { "X-Api-Key": apiKey },
  });
  return response.ok || response.status === 404;
}

export const connectFathom = action({
  args: { apiKey: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const userId = await requireUser(ctx);
    const apiKey = args.apiKey.trim();
    if (apiKey.length < 10 || apiKey.length > 500 || /\s/.test(apiKey)) {
      throw new ConvexError("That doesn't look like a Fathom API key. Copy it from Fathom > Settings > API Access.");
    }
    const siteUrl = process.env.CONVEX_SITE_URL;
    if (!siteUrl) throw new ConvexError("The CRM's public URL is not available.");
    const encryptedApiKey = encrypt(apiKey);

    // Reconnecting replaces the old webhook so meetings aren't delivered twice.
    const existing = await ctx.runQuery(internal.conversations.getFathomConnectionForUser, { userId });
    if (existing?.status === "active" && existing.encryptedApiKey) {
      try {
        await deleteWebhook(decrypt(existing.encryptedApiKey), existing.webhookId);
      } catch (error) {
        console.warn("Could not remove the previous Fathom webhook", { error: String(error) });
      }
    }

    const routeToken = randomBytes(24).toString("base64url");
    const response = await fetch(`${FATHOM_API}/webhooks`, {
      method: "POST",
      headers: { "X-Api-Key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        destination_url: `${siteUrl}/fathom-webhook?c=${routeToken}`,
        triggered_for: ["my_recordings"],
        include_transcript: true,
        include_summary: true,
        include_action_items: true,
        include_crm_matches: false,
      }),
    });
    if (response.status === 401 || response.status === 403) {
      throw new ConvexError("Fathom rejected that API key. Check it in Fathom > Settings > API Access.");
    }
    if (response.status === 429) throw new ConvexError("Fathom is busy right now. Try again in a minute.");
    if (!response.ok) {
      console.error("Fathom webhook creation failed", { status: response.status });
      throw new ConvexError("Couldn't connect to Fathom. Please try again.");
    }
    const webhook = (await response.json()) as { id?: unknown; secret?: unknown };
    if (typeof webhook.id !== "string" || typeof webhook.secret !== "string" || !webhook.secret) {
      throw new ConvexError("Fathom didn't return the webhook details. Please try again.");
    }
    await ctx.runMutation(internal.conversations.saveFathomConnection, {
      userId,
      routeToken,
      webhookId: webhook.id,
      webhookSecret: webhook.secret,
      encryptedApiKey,
    });
    return null;
  },
});

export const disconnectFathom = action({
  args: {},
  handler: async (ctx): Promise<{ webhookRemoved: boolean }> => {
    const userId = await requireUser(ctx);
    const connection = await ctx.runQuery(internal.conversations.getFathomConnectionForUser, { userId });
    let webhookRemoved = false;
    if (connection?.status === "active" && connection.encryptedApiKey) {
      try {
        webhookRemoved = await deleteWebhook(decrypt(connection.encryptedApiKey), connection.webhookId);
      } catch (error) {
        console.warn("Could not remove the Fathom webhook", { error: String(error) });
      }
    }
    await ctx.runMutation(internal.conversations.markFathomDisconnected, { userId });
    return { webhookRemoved };
  },
});
