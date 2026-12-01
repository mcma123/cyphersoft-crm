import { DEFAULT_COMPANY_PROFILE, type CompanyProfile } from "./brand.lib.ts";

/**
 * The company-profile part of the single `workspace_settings` row. Every field is optional so a
 * row saved before a field existed (or by the older workspace form) still merges cleanly.
 */
export type CompanyProfileRow = {
  companyName?: string;
  legalName?: string;
  website?: string;
  email?: string;
  addressLines?: readonly string[];
  phone?: string;
  vatNumber?: string;
  registrationNumber?: string;
  logoStorageId?: string | null;
  bankAccountName?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountNumber?: string;
  paymentTerms?: string;
  emailSenderDomain?: string;
  systemSenderName?: string;
  emailSignOff?: string;
};

function text(value: string | undefined) {
  return (value ?? "").trim();
}

/**
 * The live company identity: the saved row over `DEFAULT_COMPANY_PROFILE`.
 *
 * - No row yet: the defaults, unchanged.
 * - With a row: a blank company name, website, sender domain or system sender name falls back to
 *   the default; a blank sign-off falls back to the company name. Address, phone, email, legal
 *   name, VAT/registration numbers and banking stay blank when blank, so another company's details
 *   are never printed on this company's documents.
 */
export function mergeCompanyProfile(row: CompanyProfileRow | null | undefined): CompanyProfile {
  const defaults = DEFAULT_COMPANY_PROFILE;
  if (!row) {
    return { ...defaults, addressLines: [...defaults.addressLines], banking: { ...defaults.banking } };
  }
  const companyName = text(row.companyName) || defaults.companyName;
  return {
    companyName,
    legalName: text(row.legalName),
    website: text(row.website) || defaults.website,
    email: text(row.email),
    addressLines: (row.addressLines ?? []).map((line) => line.trim()).filter(Boolean),
    phone: text(row.phone),
    vatNumber: text(row.vatNumber),
    registrationNumber: text(row.registrationNumber),
    banking: {
      accountName: text(row.bankAccountName),
      bankName: text(row.bankName),
      branchName: text(row.bankBranch),
      accountNumber: text(row.bankAccountNumber),
      terms: text(row.paymentTerms),
    },
    emailSenderDomain: text(row.emailSenderDomain).toLowerCase() || defaults.emailSenderDomain,
    systemSenderName: text(row.systemSenderName) || defaults.systemSenderName,
    emailSignOff: text(row.emailSignOff) || companyName,
    logoStorageId: row.logoStorageId ?? null,
  };
}

/** Company identity lines under the name on quotes, invoices, delivery notes and statements. */
export function companyDocumentLines(details: {
  companyName?: string;
  legalName?: string | null;
  addressLines: readonly string[];
  phone: string;
  email: string;
  vatNumber: string;
  registrationNumber?: string | null;
}) {
  const legalName = details.legalName?.trim() ?? "";
  const showLegalName = legalName && legalName.toLowerCase() !== (details.companyName ?? "").trim().toLowerCase();
  return [
    showLegalName ? legalName : "",
    ...details.addressLines,
    details.phone,
    details.email,
    details.vatNumber.trim() ? `VAT Registration No. ${details.vatNumber.trim()}` : "",
    details.registrationNumber?.trim() ? `Company Reg. No. ${details.registrationNumber.trim()}` : "",
  ]
    .map((line) => line.trim())
    .filter(Boolean);
}

/** A bare hostname such as `example.co.za` (no scheme, path, port or @). */
export function isBareHostname(value: string) {
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value);
}

export function isValidEmailAddress(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Multi-line address text (one line per row) to stored address lines. */
export function addressLinesFromText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
