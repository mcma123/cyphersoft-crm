import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import type {
  AdminUser,
  AdminUserStatus,
} from "@/features/admin/domain/admin-user";

export type CreateAdminUserRecord = {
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

export interface UserRepository {
  list(): Promise<AdminUser[]>;
  getById(userId: string): Promise<AdminUser | null>;
  getByUsername(username: string): Promise<AdminUser | null>;
  create(user: CreateAdminUserRecord): Promise<AdminUser>;
  updateProfile(
    userId: string,
    profileKey: AdminProfileKey,
    updatedAt: string,
    updatedByUserId: string | null,
  ): Promise<AdminUser | null>;
  updateStatus(
    userId: string,
    status: AdminUserStatus,
    updatedAt: string,
    updatedByUserId: string | null,
  ): Promise<AdminUser | null>;
  updateLastLoginAt(userId: string, lastLoginAt: string): Promise<AdminUser | null>;
}
