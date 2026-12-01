import type { AdminAuditEvent } from "@/features/admin/domain/admin-audit-event";

export type AppendAdminAuditEvent = Omit<AdminAuditEvent, "id">;

export interface AuditLogRepository {
  append(event: AppendAdminAuditEvent): Promise<AdminAuditEvent>;
  listRecent(limit?: number): Promise<AdminAuditEvent[]>;
  listByActor(actorUserId: string, limit?: number): Promise<AdminAuditEvent[]>;
}
