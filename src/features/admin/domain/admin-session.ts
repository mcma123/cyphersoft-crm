export const adminSessionKinds = ["team", "admin"] as const;
export const adminSessionStatuses = ["active", "revoked", "expired"] as const;

export type AdminSessionKind = (typeof adminSessionKinds)[number];
export type AdminSessionStatus = (typeof adminSessionStatuses)[number];

export type AdminSession = {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  initials: string;
  profileKey: string;
  kind: AdminSessionKind;
  status: AdminSessionStatus;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  ipAddress: string | null;
  userAgent: string | null;
};
