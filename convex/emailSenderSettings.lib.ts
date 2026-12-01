import { DEFAULT_COMPANY_PROFILE } from "./brand.lib.ts";

export const EMAIL_SENDER_DOMAIN = DEFAULT_COMPANY_PROFILE.emailSenderDomain;

export function normalizeEmailSenderLocalPart(value: string) {
  const localPart = value.trim().toLowerCase();
  if (!localPart) throw new Error("Enter the part of your email address before @.");
  if (localPart.length > 64) throw new Error("Email names must be 64 characters or fewer.");
  if (localPart.includes("@"))
    throw new Error(`Enter only the part before @${EMAIL_SENDER_DOMAIN}.`);
  if (!/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(localPart) || localPart.includes("..")) {
    throw new Error("Use letters, numbers, dots, underscores, or hyphens in the email name.");
  }
  return localPart;
}

export function buildEmailSenderAddress(localPart: string) {
  return `${normalizeEmailSenderLocalPart(localPart)}@${EMAIL_SENDER_DOMAIN}`;
}

export function buildEmailFrom(displayName: string, emailAddress: string) {
  const safeName = displayName
    .replace(/[\r\n<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${safeName || DEFAULT_COMPANY_PROFILE.companyName} <${emailAddress}>`;
}
