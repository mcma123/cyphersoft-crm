import type { AdminProfileKey } from "@/features/admin/domain/admin-profile";

export const adminModuleKeys = [
  "dashboard",
  "organizations",
  "organization-contacts",
  "organogram",
  "contacts",
  "leads",
  "qualified-leads",
  "deals",
  "forecast",
  "quotes",
  "activity",
  "demos",
  "tasks",
  "calendar",
  "products",
  "stock",
  "reports",
  "lead-intelligence",
  "lead-hunter",
  "conversations",
  "social",
  "automations",
  "messages",
  "dev-work",
  "tracker",
  "emails",
  "whatsapp",
  "settings",
  "admin",
  "audit-logs",
  "owner",
] as const;

export type AdminModuleKey = (typeof adminModuleKeys)[number];

export const adminActionKeys = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "assign",
  "approve",
  "manage_settings",
] as const;

export type AdminActionKey = (typeof adminActionKeys)[number];

export type PermissionPolicy = {
  profileKey: AdminProfileKey;
  modules: Partial<Record<AdminModuleKey, Partial<Record<AdminActionKey, boolean>>>>;
};

export function canAccess(
  policy: PermissionPolicy,
  moduleKey: AdminModuleKey,
  actionKey: AdminActionKey = "view",
) {
  return policy.modules[moduleKey]?.[actionKey] === true;
}
