import { ConvexReactClient } from "convex/react";

declare global {
  interface Window {
    __APP_PUBLIC_ENV__?: {
      VITE_CONVEX_URL?: string;
      CONVEX_CLOUD_ORIGIN?: string;
      NEXT_PUBLIC_DEPLOYMENT_URL?: string;
    };
  }
}

function readRuntimeConvexUrl() {
  if (typeof window !== "undefined") {
    return (
      window.__APP_PUBLIC_ENV__?.VITE_CONVEX_URL ??
      window.__APP_PUBLIC_ENV__?.CONVEX_CLOUD_ORIGIN ??
      window.__APP_PUBLIC_ENV__?.NEXT_PUBLIC_DEPLOYMENT_URL
    );
  }

  if (typeof process !== "undefined") {
    return (
      process.env.VITE_CONVEX_URL ??
      process.env.CONVEX_CLOUD_ORIGIN ??
      process.env.NEXT_PUBLIC_DEPLOYMENT_URL
    );
  }

  return undefined;
}

function normalizeConvexUrl(rawUrl: string | undefined) {
  if (!rawUrl) {
    return undefined;
  }

  try {
    const url = new URL(rawUrl);
    const shouldUpgrade =
      url.protocol === "http:" || url.protocol === "ws:";
    const isProduction = import.meta.env.PROD || process.env.NODE_ENV === "production";

    if (shouldUpgrade && isProduction) {
      url.protocol = url.protocol === "ws:" ? "wss:" : "https:";
    }

    return url.toString().replace(/\/$/, "");
  } catch {
    return rawUrl.trim();
  }
}

const convexUrl = normalizeConvexUrl(
  (import.meta.env.VITE_CONVEX_URL as string | undefined) ?? readRuntimeConvexUrl(),
);

if (!convexUrl) {
  throw new Error(
    "Convex URL is not configured. Set VITE_CONVEX_URL, CONVEX_CLOUD_ORIGIN, or NEXT_PUBLIC_DEPLOYMENT_URL in Dokploy.",
  );
}

export const convex = new ConvexReactClient(convexUrl);
