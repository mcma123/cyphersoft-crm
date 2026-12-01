import type { CreateDemoRecord, DemoListFilters, DemoRepository, UpdateDemoRecord } from "@/features/demos/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type OrganizationManagementReadonlyDatabase,
  type OrganizationManagementWritableDatabase,
  requireOrganizationManagementWritableDatabase,
} from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapDemoDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";

function toDemoId(value: string) {
  return value as Id<"crm_demos">;
}

function optionalOrganizationId(value: string | undefined) {
  return value as Id<"crm_organizations">;
}

function optionalContactId(value: string | null | undefined) {
  return value ? (value as Id<"crm_contacts">) : undefined;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexDemoRepository implements DemoRepository {
  constructor(
    private readonly database: OrganizationManagementReadonlyDatabase | OrganizationManagementWritableDatabase,
  ) {}

  async list(filters: DemoListFilters = {}) {
    let documents = await this.database.query("crm_demos").collect();
    if (filters.organizationId) {
      documents = documents.filter((document) => document.organizationId === optionalOrganizationId(filters.organizationId));
    }
    if (filters.contactId) {
      documents = documents.filter((document) => document.contactId === optionalContactId(filters.contactId));
    }
    if (filters.salespersonName) {
      documents = documents.filter((document) => document.salespersonName === filters.salespersonName);
    }
    if (filters.status) {
      documents = documents.filter((document) => document.status === filters.status);
    }
    return documents.map(mapDemoDoc);
  }

  async getById(demoId: string) {
    const document = await this.database.get(toDemoId(demoId));
    return document ? mapDemoDoc(document) : null;
  }

  async listByOrganizationId(organizationId: string) {
    const documents = await this.database
      .query("crm_demos")
      .withIndex("by_organizationId", (query) => query.eq("organizationId", optionalOrganizationId(organizationId)))
      .collect();
    return documents.map(mapDemoDoc);
  }

  async create(record: CreateDemoRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const id = await database.insert("crm_demos", {
      organizationId: optionalOrganizationId(record.organizationId),
      contactId: optionalContactId(record.contactId),
      salespersonUserId: optionalUserId(record.salespersonUserId),
      salespersonName: record.salespersonName,
      scheduledDate: record.scheduledDate,
      scheduledTime: record.scheduledTime,
      type: record.type,
      productLabel: record.productLabel,
      attendees: record.attendeeLabels,
      status: record.status,
      outcome: record.outcome ?? "",
      notes: record.notes ?? "",
      nextAction: record.nextAction ?? "",
      followUpDate: record.followUpDate ?? "",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      createdByUserId: record.createdByUserId as Id<"users">,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created demo.");
    }
    return mapDemoDoc(created);
  }

  async update(demoId: string, record: UpdateDemoRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const existing = await database.get(toDemoId(demoId));
    if (!existing) {
      return null;
    }
    await database.patch(toDemoId(demoId), {
      organizationId: optionalOrganizationId(record.organizationId),
      contactId: optionalContactId(record.contactId),
      salespersonUserId: optionalUserId(record.salespersonUserId),
      salespersonName: record.salespersonName,
      scheduledDate: record.scheduledDate,
      scheduledTime: record.scheduledTime,
      type: record.type,
      productLabel: record.productLabel,
      attendees: record.attendeeLabels,
      status: record.status,
      outcome: record.outcome ?? "",
      notes: record.notes ?? "",
      nextAction: record.nextAction ?? "",
      followUpDate: record.followUpDate ?? "",
      updatedAt: record.updatedAt,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const updated = await database.get(toDemoId(demoId));
    return updated ? mapDemoDoc(updated) : null;
  }

  async delete(demoId: string) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const existing = await database.get(toDemoId(demoId));
    if (!existing) {
      return false;
    }
    await database.delete(toDemoId(demoId));
    return true;
  }
}
