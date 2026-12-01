export type WorkspaceSettings = {
  id: string;
  companyName: string;
  website: string;
  currency: string;
  timeZone: string;
  updatedAt: string;
  updatedByUserId: string | null;
};

export type SecuritySettings = {
  id: string;
  requireStrongPasswords: boolean;
  requireTwoFactorAuth: boolean;
  autoSignOutMinutes: number;
  updatedAt: string;
  updatedByUserId: string | null;
};

export type QuotePaymentSettings = {
  id: string;
  bankName: string;
  branchName: string;
  accountNumber: string;
  updatedAt: string;
  updatedByUserId: string | null;
};
