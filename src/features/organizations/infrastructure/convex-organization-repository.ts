import type {
  CreateOrganizationRecord,
  OrganizationRepository,
  UpdateOrganizationRecord,
} from "@/features/organizations/ports/organization-repository";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type OrganizationManagementReadonlyDatabase,
  type OrganizationManagementWritableDatabase,
  requireOrganizationManagementWritableDatabase,
} from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapOrganizationDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";

function toOrganizationId(value: string) {
  return value as Id<"crm_organizations">;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

export class ConvexOrganizationRepository implements OrganizationRepository {
  constructor(
    private readonly database: OrganizationManagementReadonlyDatabase | OrganizationManagementWritableDatabase,
  ) {}

  async list() {
    const documents = await this.database.query("crm_organizations").collect();
    return documents.map(mapOrganizationDoc);
  }

  async getById(organizationId: string) {
    const document = await this.database.get(toOrganizationId(organizationId));
    return document ? mapOrganizationDoc(document) : null;
  }

  async getByName(name: string) {
    const document = await this.database
      .query("crm_organizations")
      .withIndex("by_name", (query) => query.eq("name", name))
      .unique();
    return document ? mapOrganizationDoc(document) : null;
  }

  async create(record: CreateOrganizationRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const id = await database.insert("crm_organizations", {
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
      throw new Error("Failed to load newly created organization.");
    }
    return mapOrganizationDoc(created);
  }

  async update(organizationId: string, record: UpdateOrganizationRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const existing = await database.get(toOrganizationId(organizationId));
    if (!existing) {
      return null;
    }
    await database.patch(toOrganizationId(organizationId), {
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
    const updated = await database.get(toOrganizationId(organizationId));
    return updated ? mapOrganizationDoc(updated) : null;
  }
}
