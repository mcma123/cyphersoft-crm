"use node";

// Zernio (zernio.com) API client and WhatsApp > Settings actions. The key is the Convex deployment
// variable ZERNIO_API_KEY; it never reaches the browser.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, type ActionCtx } from "./_generated/server";
import {
  isTemplateSendable,
  ZERNIO_API_BASE,
  zernioErrorMessage,
  type WhatsAppTemplate,
  type WhatsAppTemplateComponent,
} from "./whatsapp.lib";
import { loadSystemSenderName } from "./companyProfileActions";

export class ZernioError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export function requireZernioKey() {
  const key = process.env.ZERNIO_API_KEY?.trim();
  if (!key) throw new ConvexError("WhatsApp is not configured. Set ZERNIO_API_KEY on the Convex deployment.");
  return key;
}

/** JSON request to Zernio; throws ZernioError with a readable message on a non-2xx response. */
export async function zernioFetch<T = Record<string, unknown>>(
  path: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string; query?: Record<string, string | undefined> } = {},
): Promise<T> {
  const url = new URL(`${ZERNIO_API_BASE}${path}`);
  for (const [key, value] of Object.entries(init.query ?? {})) if (value) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${requireZernioKey()}`,
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text.slice(0, 300) };
  }
  if (!response.ok) {
    const record = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    throw new ZernioError(
      zernioErrorMessage(response.status, body),
      response.status,
      typeof record.code === "string" ? record.code : null,
    );
  }
  return body as T;
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const text = (...values: unknown[]) => {
  for (const value of values) if (typeof value === "string" && value.trim()) return value.trim();
  return "";
};
function list(body: unknown, ...keys: string[]): Json[] {
  if (Array.isArray(body)) return body.map(record);
  const root = record(body);
  for (const key of keys) {
    const value = root[key] ?? record(root.data)[key];
    if (Array.isArray(value)) return value.map(record);
  }
  return Array.isArray(root.data) ? root.data.map(record) : [];
}

export type ZernioWhatsAppAccount = { accountId: string; label: string; phoneNumber: string | null; profileId: string | null };

async function whatsappAccounts(): Promise<ZernioWhatsAppAccount[]> {
  const body = await zernioFetch("/accounts");
  return list(body, "accounts")
    .filter((account) => text(account.platform).toLowerCase() === "whatsapp")
    .map((account) => {
      const metadata = record(account.metadata ?? account.platformData);
      const phoneNumber =
        text(account.phoneNumber, account.displayPhoneNumber, metadata.displayPhoneNumber, metadata.phoneNumber) || null;
      const profile = account.profileId ?? account.profile;
      return {
        accountId: text(account._id, account.id, account.accountId),
        label: text(account.displayName, account.name, account.username, phoneNumber ?? "", "WhatsApp"),
        phoneNumber,
        profileId: text(typeof profile === "string" ? profile : record(profile)._id, record(profile).id) || null,
      };
    })
    .filter((account) => account.accountId);
}

async function templatesFor(accountId: string): Promise<WhatsAppTemplate[]> {
  const body = await zernioFetch("/whatsapp/templates", { query: { accountId } });
  return list(body, "templates").map((template) => ({
    id: text(template.id, template._id) || undefined,
    name: text(template.name),
    language: text(template.language) || "en_US",
    status: text(template.status) || "UNKNOWN",
    category: text(template.category) || undefined,
    components: (Array.isArray(template.components) ? template.components : []).map((component) => {
      const item = record(component);
      return {
        type: text(item.type) || undefined,
        format: text(item.format) || undefined,
        text: text(item.text) || undefined,
        buttons: Array.isArray(item.buttons)
          ? item.buttons.map((button) => {
              const value = record(button);
              return { type: text(value.type) || undefined, text: text(value.text) || undefined, url: text(value.url) || undefined };
            })
          : undefined,
      } satisfies WhatsAppTemplateComponent;
    }),
  })).filter((template) => template.name);
}

async function requireUser(
  ctx: ActionCtx,
  manage = false,
): Promise<{ userId: Id<"users">; fullName: string; canManage: boolean }> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Not authenticated.");
  const viewer: { userId: Id<"users">; fullName: string; canManage: boolean } | null = await ctx.runQuery(
    internal.whatsapp.getViewerInternal,
    { userId },
  );
  if (!viewer) throw new ConvexError("This account is not active.");
  if (manage && !viewer.canManage) throw new ConvexError("Only Admins and Sales Managers can change WhatsApp settings.");
  return viewer;
}

function toConvexError(error: unknown): never {
  if (error instanceof ConvexError) throw error;
  throw new ConvexError(error instanceof Error ? error.message : String(error));
}

/** WhatsApp numbers connected in Zernio (Settings picker). */
export const listAccounts = action({
  args: {},
  handler: async (ctx): Promise<ZernioWhatsAppAccount[]> => {
    await requireUser(ctx, true);
    return whatsappAccounts().catch(toConvexError);
  },
});

/** Use this Zernio WhatsApp account for every send. */
export const selectAccount = action({
  args: { accountId: v.string() },
  handler: async (ctx, args): Promise<ZernioWhatsAppAccount> => {
    const viewer = await requireUser(ctx, true);
    const account = (await whatsappAccounts().catch(toConvexError)).find((item) => item.accountId === args.accountId);
    if (!account) throw new ConvexError("That WhatsApp number is not connected in Zernio.");
    await ctx.runMutation(internal.whatsapp.saveAccount, {
      userId: viewer.userId,
      accountId: account.accountId,
      accountLabel: account.label,
      ...(account.phoneNumber ? { phoneNumber: account.phoneNumber } : {}),
      ...(account.profileId ? { profileId: account.profileId } : {}),
    });
    return account;
  },
});

/** Templates of the connected number: all of them, and whether each can be sent (Approved). */
export const listTemplates = action({
  args: {},
  handler: async (ctx): Promise<Array<WhatsAppTemplate & { sendable: boolean }>> => {
    await requireUser(ctx);
    const settings: Doc<"crm_whatsapp_settings"> | null = await ctx.runQuery(internal.whatsapp.getSettingsInternal, {});
    if (!settings) return [];
    const templates = await templatesFor(settings.accountId).catch(toConvexError);
    return templates
      .map((template) => ({ ...template, sendable: isTemplateSendable(template) }))
      .sort((left, right) => Number(right.sendable) - Number(left.sendable) || left.name.localeCompare(right.name));
  },
});

/** Link that starts Meta's WhatsApp sign-up in Zernio to connect a (new) number. */
export const getConnectUrl = action({
  args: { redirectUrl: v.string() },
  handler: async (ctx, args): Promise<string> => {
    await requireUser(ctx, true);
    try {
      const settings: Doc<"crm_whatsapp_settings"> | null = await ctx.runQuery(internal.whatsapp.getSettingsInternal, {});
      let profileId = settings?.profileId ?? null;
      if (!profileId) {
        const profiles = list(await zernioFetch("/profiles"), "profiles");
        profileId = text(profiles[0]?._id, profiles[0]?.id) || null;
      }
      if (!profileId) throw new ConvexError("Create a profile in Zernio first, then try again.");
      const body = record(
        await zernioFetch("/connect/whatsapp", { query: { profileId, redirect_url: args.redirectUrl } }),
      );
      const url = text(body.authUrl, record(body.data).authUrl);
      if (!url) throw new ConvexError("Zernio did not return a sign-up link.");
      return url;
    } catch (error) {
      toConvexError(error);
    }
  },
});

function webhookUrl() {
  const origin = (process.env.CALENDAR_OAUTH_CALLBACK_ORIGIN || process.env.CONVEX_SITE_URL || "").trim().replace(/\/$/, "");
  if (!origin.startsWith("https://")) {
    throw new ConvexError("The public HTTPS Convex site URL is not set (CALENDAR_OAUTH_CALLBACK_ORIGIN).");
  }
  return `${origin}/zernio-webhook`;
}

const WEBHOOK_EVENTS = [
  "message.sent",
  "message.delivered",
  "message.read",
  "message.failed",
  "message.received",
];

async function registerWebhookFor(ctx: ActionCtx, userId: Id<"users">): Promise<{ webhookId: string; url: string }> {
  const secret = process.env.ZERNIO_WEBHOOK_SECRET?.trim();
  if (!secret) throw new ConvexError("Set ZERNIO_WEBHOOK_SECRET on the Convex deployment first.");
  const settings: Doc<"crm_whatsapp_settings"> | null = await ctx.runQuery(internal.whatsapp.getSettingsInternal, {});
  if (!settings) throw new ConvexError("Choose the WhatsApp number first.");
  const url = webhookUrl();
  const body = record(
    await zernioFetch("/webhooks/settings", {
      method: "POST",
      body: { name: await loadSystemSenderName(ctx), url, secret, events: WEBHOOK_EVENTS, accountIds: [settings.accountId] },
    }).catch(toConvexError),
  );
  const webhook = record(body.webhook ?? body.data ?? body);
  const webhookId = text(webhook._id, webhook.id, body.id) || "registered";
  await ctx.runMutation(internal.whatsapp.saveWebhook, { userId, webhookId, webhookUrl: url });
  return { webhookId, url };
}

/** Delivery and reply updates: registers /zernio-webhook with Zernio. */
export const registerWebhook = action({
  args: {},
  handler: async (ctx): Promise<{ webhookId: string; url: string }> => {
    const viewer = await requireUser(ctx, true);
    return registerWebhookFor(ctx, viewer.userId);
  },
});

/**
 * `npx convex run zernio:testConnection`: checks the key, lists WhatsApp numbers and templates, and
 * selects the number when exactly one is connected and none is chosen yet.
 */
export const testConnection = internalAction({
  args: { userId: v.optional(v.id("users")) },
  handler: async (
    ctx,
    args,
  ): Promise<{
    accounts: ZernioWhatsAppAccount[];
    selectedAccountId: string | null;
    templates: Array<{ name: string; language: string; status: string; category: string | null }>;
  }> => {
    const accounts = await whatsappAccounts();
    let settings: Doc<"crm_whatsapp_settings"> | null = await ctx.runQuery(internal.whatsapp.getSettingsInternal, {});
    if (!settings && accounts.length === 1 && args.userId) {
      const [account] = accounts;
      await ctx.runMutation(internal.whatsapp.saveAccount, {
        userId: args.userId,
        accountId: account.accountId,
        accountLabel: account.label,
        ...(account.phoneNumber ? { phoneNumber: account.phoneNumber } : {}),
        ...(account.profileId ? { profileId: account.profileId } : {}),
      });
      settings = await ctx.runQuery(internal.whatsapp.getSettingsInternal, {});
    }
    const templates = settings ? await templatesFor(settings.accountId) : [];
    return {
      accounts,
      selectedAccountId: settings?.accountId ?? null,
      templates: templates.map((template) => ({
        name: template.name,
        language: template.language,
        status: template.status,
        category: template.category ?? null,
      })),
    };
  },
});

/** `npx convex run zernio:registerWebhookInternal '{"userId":"…"}'` (same as the Settings button). */
export const registerWebhookInternal = internalAction({
  args: { userId: v.id("users") },
  handler: (ctx, args): Promise<{ webhookId: string; url: string }> => registerWebhookFor(ctx, args.userId),
});
