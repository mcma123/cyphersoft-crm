import type { AdminAuditEvent } from "@/features/admin/domain/admin-audit-event";
import type { AdminAuditEventType } from "@/features/admin/domain/admin-audit-event";
import type {
  SecuritySettings,
  WorkspaceSettings,
} from "@/features/admin/domain/admin-settings";
import type { AdminUser } from "@/features/admin/domain/admin-user";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";

function optionalIdToString(value: Id<"users"> | undefined) {
  return value ?? null;
}

export function mapAdminUserDoc(document: Doc<"users">): AdminUser {
  return {
    id: document._id,
    fullName: document.fullName,
    username: document.username,
    passwordHash: document.passwordHash ?? null,
    status: document.status,
    profileKey: document.profileKey,
    initials: document.initials,
    createdAt: document.createdAt,
    createdByUserId: optionalIdToString(document.createdByUserId),
    updatedAt: document.updatedAt ?? null,
    updatedByUserId: optionalIdToString(document.updatedByUserId),
    lastLoginAt: document.lastLoginAt ?? null,
    isBootstrapAdmin: document.isBootstrapAdmin ?? false,
  };
}

export function mapAdminAuditEventDoc(
  document: Doc<"audit_events">,
): AdminAuditEvent {
  return {
    id: document._id,
    occurredAt: document.occurredAt,
    actorUserId: optionalIdToString(document.actorUserId),
    actorDisplayName: document.actorDisplayName,
    eventType: document.eventType as AdminAuditEventType,
    aggregateType: document.aggregateType,
    aggregateId: document.aggregateId,
    detail: document.detail,
    data:
      document.data && typeof document.data === "object"
        ? (document.data as Record<string, unknown>)
        : null,
    metadata:
      document.metadata && typeof document.metadata === "object"
        ? (document.metadata as Record<string, unknown>)
        : null,
  };
}

export function mapWorkspaceSettingsDoc(
  document: Doc<"workspace_settings">,
): WorkspaceSettings {
  return {
    id: document._id,
    companyName: document.companyName,
    website: document.website,
    currency: document.currency,
    timeZone: document.timeZone,
    updatedAt: document.updatedAt,
    updatedByUserId: optionalIdToString(document.updatedByUserId),
  };
}

export function mapSecuritySettingsDoc(
  document: Doc<"security_settings">,
): SecuritySettings {
  return {
    id: document._id,
    requireStrongPasswords: document.requireStrongPasswords,
    requireTwoFactorAuth: document.requireTwoFactorAuth,
    autoSignOutMinutes: document.autoSignOutMinutes,
    updatedAt: document.updatedAt,
    updatedByUserId: optionalIdToString(document.updatedByUserId),
  };
}
