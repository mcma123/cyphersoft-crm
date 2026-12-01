import type { CreateDemoRecord, DemoListFilters, DemoRepository, UpdateDemoRecord } from "@/features/demos/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type SchoolManagementReadonlyDatabase,
  type SchoolManagementWritableDatabase,
  requireSchoolManagementWritableDatabase,
} from "@/features/schools/infrastructure/convex-school-management-database";
import { mapDemoDoc } from "@/features/schools/infrastructure/convex-school-mappers";

function toDemoId(value: string) {
  return value as Id<"crm_demos">;
}

function optionalSchoolId(value: string | undefined) {
  return value as Id<"crm_schools">;
}

function optionalContactId(value: string | null | undefined) {
  return value ? (value as Id<"crm_contacts">) : undefined;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexDemoRepository implements DemoRepository {
  constructor(
    private readonly database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
  ) {}

  async list(filters: DemoListFilters = {}) {
    let documents = await this.database.query("crm_demos").collect();
    if (filters.schoolId) {
      documents = documents.filter((document) => document.schoolId === optionalSchoolId(filters.schoolId));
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

  async listBySchoolId(schoolId: string) {
    const documents = await this.database
      .query("crm_demos")
      .withIndex("by_schoolId", (query) => query.eq("schoolId", optionalSchoolId(schoolId)))
      .collect();
    return documents.map(mapDemoDoc);
  }

  async create(record: CreateDemoRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const id = await database.insert("crm_demos", {
      schoolId: optionalSchoolId(record.schoolId),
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
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toDemoId(demoId));
    if (!existing) {
      return null;
    }
    await database.patch(toDemoId(demoId), {
      schoolId: optionalSchoolId(record.schoolId),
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
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toDemoId(demoId));
    if (!existing) {
      return false;
    }
    await database.delete(toDemoId(demoId));
    return true;
  }
}
