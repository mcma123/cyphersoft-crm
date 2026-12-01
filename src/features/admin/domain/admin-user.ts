import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";

export const adminUserStatuses = ["active", "invited", "disabled"] as const;

export type AdminUserStatus = (typeof adminUserStatuses)[number];

export type AdminUser = {
  id: string;
  fullName: string;
  username: string;
  passwordHash: string | null;
  status: AdminUserStatus;
  profileKey: AdminProfileKey;
  initials: string;
  createdAt: string;
  createdByUserId: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
  lastLoginAt: string | null;
  isBootstrapAdmin: boolean;
};

export type CreateAdminUserCommand = {
  fullName: string;
  username: string;
  password: string;
  profileKey: AdminProfileKey;
};

export type UpdateAdminUserProfileCommand = {
  userId: string;
  profileKey: AdminProfileKey;
};
