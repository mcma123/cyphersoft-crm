/**
 * Product name and the default company identity printed on documents and used for system email.
 *
 * The company identity is a fallback only: admins override it in Company Profile settings, so
 * customer-facing details (address, VAT, banking) intentionally default to empty instead of
 * inventing values.
 */
export const PRODUCT_NAME = "Cyphersoft CRM";

/** Display name for automated CRM email (reminders, alerts, approvals) and the Zernio webhook. */
export const SYSTEM_SENDER_NAME = PRODUCT_NAME;

export const DEFAULT_COMPANY_DOMAIN = "cyphersoft.co.za";

export type CompanyProfile = {
  companyName: string;
  website: string;
  email: string;
  addressLines: readonly string[];
  phone: string;
  vatNumber: string;
  banking: {
    accountName: string;
    bankName: string;
    branchName: string;
    accountNumber: string;
    terms: string;
  };
  emailSenderDomain: string;
  emailSignOff: string;
};

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: "Cyphersoft",
  website: `https://${DEFAULT_COMPANY_DOMAIN}`,
  email: `info@${DEFAULT_COMPANY_DOMAIN}`,
  addressLines: [],
  phone: "",
  vatNumber: "",
  banking: {
    accountName: "Cyphersoft",
    bankName: "",
    branchName: "",
    accountNumber: "",
    terms: "30 Days from Invoice",
  },
  emailSenderDomain: DEFAULT_COMPANY_DOMAIN,
  emailSignOff: "Cyphersoft",
};
