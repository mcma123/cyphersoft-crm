// Zernio API v2 client (https://api.zernio.com/v2), used by the Social Media CMS. Same API key as the
// WhatsApp module (ZERNIO_API_KEY, server only). Writes carry an Idempotency-Key, as v2 requires.
import { ConvexError } from "convex/values";
import { zernioV2ErrorMessage } from "./social.lib";
import { zernioErrorMessage } from "./whatsapp.lib";

export const ZERNIO_V2_BASE = "https://api.zernio.com/v2";

export function zernioConfigured() {
  return Boolean(process.env.ZERNIO_API_KEY?.trim());
}

export async function zernioV2<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    idempotencyKey?: string;
    query?: Record<string, string | number | undefined>;
  } = {},
): Promise<T> {
  const key = process.env.ZERNIO_API_KEY?.trim();
  if (!key) throw new ConvexError("Zernio is not set up. An administrator needs to add ZERNIO_API_KEY on the server.");
  const method = options.method ?? "GET";
  const url = new URL(`${ZERNIO_V2_BASE}${path}`);
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(name, String(value));
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (method === "POST" || method === "PATCH") headers["Idempotency-Key"] = options.idempotencyKey ?? crypto.randomUUID();
  const response = await fetch(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    console.error("Zernio v2 request failed", { method, path, status: response.status });
    throw new ConvexError(zernioV2ErrorMessage(response.status, json));
  }
  return (json ?? {}) as T;
}

/**
 * Zernio API v1 (https://zernio.com/api/v1), for the fully documented workflow and comment-automation
 * endpoints the Automations module uses (supported by Zernio until March 2027).
 */
export async function zernioV1<T = Record<string, unknown>>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; query?: Record<string, string | number | undefined> } = {},
): Promise<T> {
  const key = process.env.ZERNIO_API_KEY?.trim();
  if (!key) throw new ConvexError("Zernio is not set up. An administrator needs to add ZERNIO_API_KEY on the server.");
  const method = options.method ?? "GET";
  const url = new URL(`https://zernio.com/api/v1${path}`);
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(name, String(value));
  }
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok) {
    console.error("Zernio v1 request failed", { method, path, status: response.status });
    throw new ConvexError(zernioErrorMessage(response.status, json));
  }
  return (json ?? {}) as T;
}
