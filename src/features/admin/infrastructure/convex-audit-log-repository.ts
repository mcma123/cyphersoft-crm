import type {
  AppendAdminAuditEvent,
  AuditLogRepository,
} from "@/features/admin/ports/audit-log-repository";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type AdminReadonlyDatabase,
  type AdminWritableDatabase,
  requireWritableDatabase,
} from "@/features/admin/infrastructure/convex-admin-database";
import { mapAdminAuditEventDoc } from "@/features/admin/infrastructure/convex-admin-mappers";

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexAuditLogRepository implements AuditLogRepository {
  constructor(
    private readonly database: AdminReadonlyDatabase | AdminWritableDatabase,
  ) {}

  async append(event: AppendAdminAuditEvent) {
    const database = requireWritableDatabase(this.database);
    const id = await database.insert("audit_events", {
      occurredAt: event.occurredAt,
      actorUserId: optionalUserId(event.actorUserId),
      actorDisplayName: event.actorDisplayName,
      eventType: event.eventType,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      detail: event.detail,
      data: event.data ?? undefined,
      metadata: event.metadata ?? undefined,
    });

    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created admin audit event.");
    }

    return mapAdminAuditEventDoc(created);
  }

  async listRecent(limit = 100) {
    const documents = await this.database
      .query("audit_events")
      .withIndex("by_occurredAt")
      .order("desc")
      .take(limit);

    return documents.map(mapAdminAuditEventDoc);
  }

  async listByActor(actorUserId: string, limit = 100) {
    const documents = await this.database
      .query("audit_events")
      .withIndex("by_actorUserId", (query) =>
        query.eq("actorUserId", actorUserId as Id<"users">),
      )
      .take(limit);

    return documents.map(mapAdminAuditEventDoc);
  }
}
