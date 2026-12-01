import type { ContactRepository, ContactListFilters, CreateContactRecord, UpdateContactRecord } from "@/features/contacts/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type SchoolManagementReadonlyDatabase,
  type SchoolManagementWritableDatabase,
  requireSchoolManagementWritableDatabase,
} from "@/features/schools/infrastructure/convex-school-management-database";
import { mapContactDoc } from "@/features/schools/infrastructure/convex-school-mappers";
import type { Doc } from "../../../../convex/_generated/dataModel";

function toContactId(value: string) {
  return value as Id<"crm_contacts">;
}

function optionalSchoolId(value: string | null) {
  return value ? (value as Id<"crm_schools">) : undefined;
}

function optionalAccountId(value: string | null) {
  return value ? (value as Id<"crm_accounts">) : undefined;
}

function optionalUserId(value: string | null) {
  return value ? (value as Id<"users">) : undefined;
}

type ContactDoc = Doc<"crm_contacts">;

export class ConvexContactRepository implements ContactRepository {
  constructor(
    private readonly database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
  ) {}

  async list(filters: ContactListFilters = {}) {
    if (filters.schoolId) {
      return this.listBySchoolId(filters.schoolId);
    }

    const documents = await this.database.query("crm_contacts").collect();
    return documents
      .filter((document) => (filters.accountId ? document.accountId === optionalAccountId(filters.accountId) : true))
      .filter((document) => (filters.email ? document.email === filters.email : true))
      .filter((document) => (filters.ownerName ? document.ownerName === filters.ownerName : true))
      .map(mapContactDoc);
  }

  async getById(contactId: string) {
    const document = await this.database.get(toContactId(contactId));
    return document ? mapContactDoc(document) : null;
  }

  async listBySchoolId(schoolId: string) {
    const documents = await this.database
      .query("crm_contacts")
      .withIndex("by_schoolId", (query) => query.eq("schoolId", optionalSchoolId(schoolId)))
      .collect();
    return documents.map(mapContactDoc);
  }

  async create(record: CreateContactRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const id = await database.insert("crm_contacts", {
      fullName: record.fullName,
      contactRole: record.contactRole as ContactDoc["contactRole"],
      title: record.title ?? "",
      position: record.position as ContactDoc["position"],
      department: record.department ?? "",
      email: record.email ?? "",
      phone: record.phone ?? "",
      whatsapp: record.whatsapp ?? "",
      preferredCommunicationMethod:
        (record.preferredCommunicationMethod ?? "") as ContactDoc["preferredCommunicationMethod"],
      relationshipStrength: (record.relationshipStrength ?? "") as ContactDoc["relationshipStrength"],
      schoolId: optionalSchoolId(record.schoolId),
      accountId: optionalAccountId(record.accountId),
      ownerUserId: optionalUserId(record.ownerUserId),
      ownerName: record.ownerName,
      decisionRole: (record.decisionRole ?? "") as ContactDoc["decisionRole"],
      influenceLevel: (record.influenceLevel ?? "") as ContactDoc["influenceLevel"],
      isPrimaryForSchool: record.isPrimaryForSchool,
      notes: record.notes ?? "",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      createdByUserId: record.createdByUserId as Id<"users">,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created contact.");
    }
    return mapContactDoc(created);
  }

  async update(contactId: string, record: UpdateContactRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toContactId(contactId));
    if (!existing) {
      return null;
    }
    await database.patch(toContactId(contactId), {
      fullName: record.fullName,
      contactRole: record.contactRole as ContactDoc["contactRole"],
      title: record.title ?? "",
      position: record.position as ContactDoc["position"],
      department: record.department ?? "",
      email: record.email ?? "",
      phone: record.phone ?? "",
      whatsapp: record.whatsapp ?? "",
      preferredCommunicationMethod:
        (record.preferredCommunicationMethod ?? "") as ContactDoc["preferredCommunicationMethod"],
      relationshipStrength: (record.relationshipStrength ?? "") as ContactDoc["relationshipStrength"],
      schoolId: optionalSchoolId(record.schoolId),
      accountId: optionalAccountId(record.accountId),
      ownerUserId: optionalUserId(record.ownerUserId),
      ownerName: record.ownerName,
      decisionRole: (record.decisionRole ?? "") as ContactDoc["decisionRole"],
      influenceLevel: (record.influenceLevel ?? "") as ContactDoc["influenceLevel"],
      isPrimaryForSchool: record.isPrimaryForSchool,
      notes: record.notes ?? "",
      updatedAt: record.updatedAt,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const updated = await database.get(toContactId(contactId));
    return updated ? mapContactDoc(updated) : null;
  }

  async delete(contactId: string) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database.get(toContactId(contactId));
    if (!existing) {
      return false;
    }
    await database.delete(toContactId(contactId));
    return true;
  }
}
