import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";
import type {
  AdminActionKey,
  AdminModuleKey,
  PermissionPolicy,
} from "@/features/admin/domain/permission-policy";

export interface PermissionService {
  getPolicy(profileKey: AdminProfileKey): PermissionPolicy;
  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: AdminModuleKey,
    actionKey?: AdminActionKey,
  ): boolean;
}
