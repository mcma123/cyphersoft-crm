/**
 * Product name and the default company identity printed on documents and used for system email.
 *
 * The company identity is a fallback only: admins override it in Company Profile settings, so
 * customer-facing details (address, VAT, banking) intentionally default to empty instead of
 * inventing values.
 */
export const PRODUCT_NAME = "Cyphersoft CRM";

/** Default display name for automated CRM email and the Zernio webhook (`CompanyProfile.systemSenderName`). */
export const SYSTEM_SENDER_NAME = PRODUCT_NAME;

// The domain verified in Resend for CRM email (notifications@, and each salesperson's name@).
export const DEFAULT_COMPANY_DOMAIN = "cypher-soft.co.za";

export type CompanyProfile = {
  companyName: string;
  /** Registered legal name; printed under the company name on documents when it differs. */
  legalName: string;
  website: string;
  email: string;
  addressLines: readonly string[];
  phone: string;
  vatNumber: string;
  registrationNumber: string;
  banking: {
    accountName: string;
    bankName: string;
    branchName: string;
    accountNumber: string;
    terms: string;
  };
  emailSenderDomain: string;
  /** Display name for automated CRM email (reminders, alerts, approvals) and the Zernio webhook. */
  systemSenderName: string;
  emailSignOff: string;
  /** Uploaded document logo (`_storage` id); null prints no logo. */
  logoStorageId: string | null;
};

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: "Cyphersoft",
  legalName: "",
  website: `https://${DEFAULT_COMPANY_DOMAIN}`,
  email: `info@${DEFAULT_COMPANY_DOMAIN}`,
  addressLines: [],
  phone: "",
  vatNumber: "",
  registrationNumber: "",
  banking: {
    accountName: "Cyphersoft",
    bankName: "",
    branchName: "",
    accountNumber: "",
    terms: "30 Days from Invoice",
  },
  emailSenderDomain: DEFAULT_COMPANY_DOMAIN,
  systemSenderName: SYSTEM_SENDER_NAME,
  emailSignOff: "Cyphersoft",
  logoStorageId: null,
};
