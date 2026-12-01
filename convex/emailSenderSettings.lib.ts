import { DEFAULT_COMPANY_PROFILE } from "./brand.lib.ts";

/**
 * Personal sender addresses are `<local part>@<company sender domain>`. The domain is the live
 * Company Profile's `emailSenderDomain` (callers load the profile and pass it); the default here is
 * only the fallback for a deployment that has not set one.
 */
export function normalizeEmailSenderLocalPart(
  value: string,
  domain: string = DEFAULT_COMPANY_PROFILE.emailSenderDomain,
) {
  const localPart = value.trim().toLowerCase();
  if (!localPart) throw new Error("Enter the part of your email address before @.");
  if (localPart.length > 64) throw new Error("Email names must be 64 characters or fewer.");
  if (localPart.includes("@"))
    throw new Error(`Enter only the part before @${domain}.`);
  if (!/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(localPart) || localPart.includes("..")) {
    throw new Error("Use letters, numbers, dots, underscores, or hyphens in the email name.");
  }
  return localPart;
}

export function buildEmailSenderAddress(localPart: string, domain: string) {
  return `${normalizeEmailSenderLocalPart(localPart, domain)}@${domain.trim().toLowerCase()}`;
}

/** `Name <address>`; a blank name uses `fallbackName` (the company name from the live profile). */
export function buildEmailFrom(
  displayName: string,
  emailAddress: string,
  fallbackName: string = DEFAULT_COMPANY_PROFILE.companyName,
) {
  const clean = (value: string) =>
    value
      .replace(/[\r\n<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  return `${clean(displayName) || clean(fallbackName)} <${emailAddress}>`;
}
