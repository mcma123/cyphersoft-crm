import type { AuditLogRepository } from "@/features/admin/ports/audit-log-repository";
import type { PasswordAuthService } from "@/features/admin/ports/password-auth-service";
import type { PermissionService } from "@/features/admin/ports/permission-service";
import type { SettingsRepository } from "@/features/admin/ports/settings-repository";
import type { UserRepository } from "@/features/admin/ports/user-repository";

export type AdminBackendDependencies = {
  userRepository: UserRepository;
  auditLogRepository: AuditLogRepository;
  settingsRepository: SettingsRepository;
  permissionService: PermissionService;
};

export type AdminAuthenticationDependencies = AdminBackendDependencies & {
  passwordAuthService: PasswordAuthService;
};
