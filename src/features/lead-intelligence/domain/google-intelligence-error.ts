import { ConvexError } from "convex/values";

export type GoogleIntelligenceLoadError = {
  code: "google_ads_project_access_required" | "unknown";
  message: string;
  projectNumber?: string;
  requestId?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function normalizeGoogleIntelligenceError(error: unknown): GoogleIntelligenceLoadError {
  if (error instanceof ConvexError) {
    const data = asRecord(error.data);
    if (data?.code === "google_ads_project_access_required") {
      return {
        code: "google_ads_project_access_required",
        message:
          typeof data.message === "string"
            ? data.message
            : "Google Ads production API access must be enabled by an administrator.",
        projectNumber: typeof data.projectNumber === "string" ? data.projectNumber : undefined,
        requestId: typeof data.requestId === "string" ? data.requestId : undefined,
      };
    }
    if (typeof error.data === "string") {
      return { code: "unknown", message: error.data };
    }
  }

  return {
    code: "unknown",
    message: error instanceof Error ? error.message : "The Google report could not be loaded.",
  };
}

export function googleAdsApiOverviewUrl(projectNumber?: string) {
  const url = new URL("https://console.cloud.google.com/google/ads-apis/overview");
  if (projectNumber) url.searchParams.set("project", projectNumber);
  return url.toString();
}
