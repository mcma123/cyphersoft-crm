import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";

export const organizationManagementModuleKeys = [
  "organizations",
  "organization-contacts",
  "organogram",
  "contacts",
  "qualified-leads",
  "tasks",
  "demos",
  "calendar",
] as const;

export const organizationManagementActionKeys = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "assign",
] as const;

export type OrganizationManagementModuleKey = (typeof organizationManagementModuleKeys)[number];
export type OrganizationManagementActionKey = (typeof organizationManagementActionKeys)[number];

export interface OrganizationManagementPermissionService {
  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: OrganizationManagementModuleKey,
    actionKey?: OrganizationManagementActionKey,
  ): boolean;
}
