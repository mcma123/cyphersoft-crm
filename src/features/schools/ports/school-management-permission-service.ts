import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";

export const schoolManagementModuleKeys = [
  "schools",
  "school-contacts",
  "organogram",
  "contacts",
  "qualified-leads",
  "tasks",
  "demos",
  "calendar",
] as const;

export const schoolManagementActionKeys = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "assign",
] as const;

export type SchoolManagementModuleKey = (typeof schoolManagementModuleKeys)[number];
export type SchoolManagementActionKey = (typeof schoolManagementActionKeys)[number];

export interface SchoolManagementPermissionService {
  canAccess(
    profileKey: AdminProfileKey,
    moduleKey: SchoolManagementModuleKey,
    actionKey?: SchoolManagementActionKey,
  ): boolean;
}
