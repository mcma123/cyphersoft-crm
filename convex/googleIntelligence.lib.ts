import { ConvexError } from "convex/values";

export const googleIntelligenceReports = [
  "analytics",
  "insights",
  "brand",
  "search_terms",
  "when_where",
] as const;

export type GoogleIntelligenceReport = (typeof googleIntelligenceReports)[number];
export const googleAdsProjectAccessErrorCode = "google_ads_project_access_required";

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

export function googleAdsSearchRequest(query: string) {
  return { query };
}

export function googleAdsErrorMessage(
  body: unknown,
  fallback: string,
  responseRequestId?: string | null,
) {
  const details = googleAdsErrorDetails(body, fallback, responseRequestId);
  return (
    details.requestId
      ? `${details.message} (Google Ads request ID: ${details.requestId})`
      : details.message
  ).replace(/[\r\n]+/g, " ");
}

export function googleAdsErrorDetails(
  body: unknown,
  fallback: string,
  responseRequestId?: string | null,
) {
  const root = asRecord(body);
  const rootError = asRecord(root?.error);
  const details = Array.isArray(rootError?.details) ? rootError.details : [];
  const messages: string[] = [];
  const codes: string[] = [];
  let requestId = responseRequestId?.trim() || "";

  for (const rawDetail of details) {
    const detail = asRecord(rawDetail);
    if (!detail) continue;
    if (!requestId && typeof detail.requestId === "string") {
      requestId = detail.requestId.trim();
    }
    if (!Array.isArray(detail.errors)) continue;
    for (const rawError of detail.errors) {
      const error = asRecord(rawError);
      if (!error) continue;
      const errorCode = asRecord(error.errorCode);
      const code = errorCode
        ? Object.values(errorCode).find((value): value is string => typeof value === "string")
        : undefined;
      const message = typeof error.message === "string" ? error.message.trim() : "";
      if (code && !codes.includes(code)) codes.push(code);
      const rendered = code && message ? `${code}: ${message}` : message || code;
      if (rendered && !messages.includes(rendered)) messages.push(rendered);
    }
  }

  const topLevelMessage =
    (typeof rootError?.message === "string" && rootError.message.trim()) ||
    (typeof root?.message === "string" && root.message.trim()) ||
    fallback;
  const message = messages.length ? messages.join("; ") : topLevelMessage;
  return {
    code: codes[0],
    codes,
    message: message.replace(/[\r\n]+/g, " "),
    requestId: requestId || undefined,
  };
}

export function googleCloudProjectNumber(clientId: string) {
  return clientId.trim().match(/^(\d+)-/)?.[1];
}

export function isGoogleAdsProjectAccessErrorData(value: unknown) {
  return asRecord(value)?.code === googleAdsProjectAccessErrorCode;
}

export function isGoogleIntelligenceReady(
  status: string | undefined,
  adsCustomerId: string | undefined,
) {
  return status === "connected" && Boolean(adsCustomerId?.trim());
}

export function validateGoogleReportSources(
  report: GoogleIntelligenceReport,
  sources: { gaPropertyId?: string; adsCustomerId?: string },
) {
  if (report === "analytics" && !sources.gaPropertyId?.trim()) {
    throw new ConvexError("Connect a GA4 property to view Google Analytics reports.");
  }
  if (report !== "analytics" && !sources.adsCustomerId?.trim()) {
    throw new ConvexError("An administrator must select a Google Ads customer.");
  }
}

type AnalyticsAccountSummary = {
  propertySummaries?: Array<{
    property?: string;
    displayName?: string;
  }>;
};

export function summarizeAnalyticsSources(
  accountSummaries: readonly AnalyticsAccountSummary[] = [],
) {
  const properties = accountSummaries.flatMap((account) =>
    (account.propertySummaries ?? [])
      .map((property) => ({
        id: String(property.property ?? "").replace(/^properties\//, ""),
        name: String(property.displayName ?? property.property ?? ""),
      }))
      .filter((property) => property.id),
  );
  return { accountCount: accountSummaries.length, properties };
}

export function intelligenceOAuthRedirectUri(publicOrigin: string) {
  const origin = new URL(publicOrigin.trim());
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") {
    throw new ConvexError("The Lead Intelligence OAuth callback origin must use HTTPS.");
  }
  // Reuse the Google OAuth callback URI already registered for Calendar. The
  // state prefix routes the response to the isolated Lead Intelligence flow.
  return new URL("/calendar-oauth/google/callback", origin).toString();
}

export function intelligenceAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
}) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    "openid email https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/adwords",
  );
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  // The browser can contain several Google sessions. Always require an account
  // choice so the workspace is not silently connected to a user without access
  // to the organization's Analytics and Ads properties.
  url.searchParams.set("prompt", "select_account consent");
  url.searchParams.set("state", input.state);
  return url.toString();
}

export function normalizeBrandTerms(values: readonly string[]) {
  const normalized = values
    .flatMap((value) => value.split(/[\n,]/))
    .map((value) => value.trim().toLocaleLowerCase())
    .filter(Boolean);
  return Array.from(new Set(normalized)).slice(0, 100);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isBrandSearchTerm(searchTerm: string, brandTerms: readonly string[]) {
  const candidate = searchTerm.trim().toLocaleLowerCase();
  return normalizeBrandTerms(brandTerms).some((term) => {
    const pattern = term
      .split(/\s+/)
      .map(escapeRegExp)
      .join("\\s+");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${pattern}($|[^\\p{L}\\p{N}])`, "iu").test(
      candidate,
    );
  });
}

export function validateIntelligenceDateRange(startDate: string, endDate: string) {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(startDate) || !datePattern.test(endDate)) {
    throw new ConvexError("Report dates must use YYYY-MM-DD format.");
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new ConvexError("The report date range is invalid.");
  }
  if ((end - start) / 86_400_000 > 365) {
    throw new ConvexError("Lead Intelligence reports are limited to 366 days.");
  }
}

export function previousPeriod(startDate: string, endDate: string) {
  validateIntelligenceDateRange(startDate, endDate);
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const previousEnd = new Date(start.getTime() - 86_400_000);
  const previousStart = new Date(previousEnd.getTime() - (days - 1) * 86_400_000);
  return {
    startDate: previousStart.toISOString().slice(0, 10),
    endDate: previousEnd.toISOString().slice(0, 10),
  };
}

export function percentChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
