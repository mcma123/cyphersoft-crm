import type {
  CreateSchoolRecord,
  SchoolRepository,
  UpdateSchoolRecord,
} from "@/features/schools/ports/school-repository";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type SchoolManagementReadonlyDatabase,
  type SchoolManagementWritableDatabase,
  requireSchoolManagementWritableDatabase,
} from "@/features/schools/infrastructure/convex-school-management-database";
import { mapSchoolDoc } from "@/features/schools/infrastructure/convex-school-mappers";

function toSchoolId(value: string) {
  return value as Id<"crm_schools">;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexSchoolRepository implements SchoolRepository {
  constructor(
    private readonly database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
  ) {}

  async list() {
    const documents = await this.database.query("crm_schools").collect();
    return documents.map(mapSchoolDoc);
  }

  async getById(schoolId: string) {
    const document = await this.database.get(toSchoolId(schoolId));
    return document ? mapSchoolDoc(document) : null;
  }

  async getByName(name: string) {
    const document = await this.database
      .query("crm_schools")
      .withIndex("by_name", (query) => query.eq("name", name))
      .unique();
    return document ? mapSchoolDoc(document) : null;
  }

  async create(record: CreateSchoolRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const id = await database.insert("crm_schools", {
      ...record,
      website: record.website ?? "",
      phone: record.phone ?? "",
      email: record.email ?? "",
      sizeLabel: record.sizeLabel ?? "",
      ownerUserId: optionalUserId(record.ownerUserId),
      notes: record.notes ?? "",
      lastContactAt: record.lastContactAt ?? "",
      nextFollowUpAt: record.nextFollowUpAt ?? "",
      contactName: record.contactName ?? "",
      industry: record.industry ?? "",
      city: record.city ?? "",
      employeeBand: record.employeeBand ?? "",
      terms: record.terms ?? undefined,
      createdByUserId: record.createdByUserId as Id<"users">,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created school.");
    }
    return mapSchoolDoc(created);
  }

  async update(schoolId: string, record: UpdateSchoolRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toSchoolId(schoolId));
    if (!existing) {
      return null;
    }
    await database.patch(toSchoolId(schoolId), {
      ...record,
      website: record.website ?? "",
      phone: record.phone ?? "",
      email: record.email ?? "",
      sizeLabel: record.sizeLabel ?? "",
      ownerUserId: optionalUserId(record.ownerUserId),
      notes: record.notes ?? "",
      lastContactAt: record.lastContactAt ?? "",
      nextFollowUpAt: record.nextFollowUpAt ?? "",
      contactName: record.contactName ?? "",
      industry: record.industry ?? "",
      city: record.city ?? "",
      employeeBand: record.employeeBand ?? "",
      terms: record.terms ?? undefined,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const updated = await database.get(toSchoolId(schoolId));
    return updated ? mapSchoolDoc(updated) : null;
  }
}
