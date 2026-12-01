import { ConvexError } from "convex/values";

export function metaOAuthRedirectUri(publicOrigin: string) {
  const origin = new URL(publicOrigin.trim());
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") {
    throw new ConvexError("The Meta Ads OAuth callback origin must use HTTPS.");
  }
  return new URL("/meta-oauth/callback", origin).toString();
}

export const META_SCOPES = ["ads_read", "leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_ads"] as const;

export function metaAuthorizationUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
  graphVersion?: string;
}) {
  const version = input.graphVersion ?? "v26.0";
  const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
  url.searchParams.set("client_id", input.appId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  // ads_read for reports; the rest let the lead form sync read lead ad answers (metaLeadForms.ts).
  url.searchParams.set("scope", META_SCOPES.join(","));
  url.searchParams.set("state", input.state);
  return url.toString();
}

export function validateMetaDateRange(startDate: string, endDate: string) {
  const pattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!pattern.test(startDate) || !pattern.test(endDate)) {
    throw new ConvexError("Report dates must use YYYY-MM-DD format.");
  }
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new ConvexError("The report date range is invalid.");
  }
  if ((end - start) / 86_400_000 > 365) {
    throw new ConvexError("Meta Ads reports are limited to 366 days.");
  }
}

export function metaPreviousPeriod(startDate: string, endDate: string) {
  validateMetaDateRange(startDate, endDate);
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

export function metaActionValue(
  actions: Array<{ action_type?: string; value?: string | number }> | undefined,
  actionType: string,
) {
  const action = actions?.find((item) => item.action_type === actionType);
  return Number(action?.value ?? 0);
}

export function metaPercentChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function isMetaApiAccessBlocked(error: { code?: number; message?: string }) {
  return error.code === 200 && /api access blocked/i.test(error.message ?? "");
}

export function metaApiAccessBlockedMessage(traceId?: string) {
  const reference = traceId ? ` Meta reference: ${traceId}.` : "";
  return `Meta has blocked API access for this app or Business Portfolio. An administrator must resolve the restriction in the Meta App Dashboard or Business Support Home, then reconnect Meta.${reference}`;
}
