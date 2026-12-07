"use node";

// Apify REST helpers shared by the Lead Hunter actions. The token lives only in the Convex env
// (APIFY_API_TOKEN) and is sent as a Bearer header, never in a URL. Helpers only: no Convex functions.
import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";
import type { ActionCtx } from "./_generated/server";

const APIFY_API = "https://api.apify.com/v2";

export function requireApifyToken() {
  const token = process.env.APIFY_API_TOKEN?.trim();
  if (!token) {
    throw new ConvexError("Lead Hunter is not configured. Set APIFY_API_TOKEN on the Convex deployment.");
  }
  return token;
}

export async function apifyFetch(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const response = await fetch(`${APIFY_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${requireApifyToken()}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const raw = await response.text();
  let parsed: unknown = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = raw;
  }
  if (!response.ok) {
    const error = (parsed as { error?: { message?: string } } | null)?.error?.message;
    throw new ConvexError(`Apify request failed (${response.status}): ${error ?? String(raw).slice(0, 300)}`);
  }
  return parsed;
}

export type ApifyRun = { id: string; status: string; defaultDatasetId?: string; statusMessage?: string };

export function readRun(payload: unknown): ApifyRun {
  const data = (payload as { data?: ApifyRun } | null)?.data;
  if (!data?.id) throw new ConvexError("Apify returned an unexpected response.");
  return data;
}

export async function requireActor(ctx: ActionCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("You must be signed in.");
  return userId;
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof ConvexError ? String(error.data) : fallback;
}
