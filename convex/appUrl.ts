import { ConvexError } from "convex/values";

// Public CRM origin for links in emails (booking links, approval emails). The first configured of
// BOOKING_APP_URL, LEAD_INTELLIGENCE_APP_URL, CALENDAR_APP_URL; HTTPS unless on localhost.

function configuredAppUrl() {
  return (
    process.env.BOOKING_APP_URL?.trim() ||
    process.env.LEAD_INTELLIGENCE_APP_URL?.trim() ||
    process.env.CALENDAR_APP_URL?.trim() ||
    ""
  );
}

/** The CRM origin, or a clear error when it is missing or not HTTPS. */
export function requireCrmAppOrigin() {
  const raw = configuredAppUrl();
  if (!raw) throw new ConvexError("BOOKING_APP_URL is not configured on the Convex deployment.");
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ConvexError("BOOKING_APP_URL must use HTTPS.");
  }
  return url.origin;
}

/** The CRM origin, or null when it is missing or invalid (the email then goes out without a link). */
export function crmAppOrigin() {
  try {
    return requireCrmAppOrigin();
  } catch {
    return null;
  }
}
