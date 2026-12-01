import type { ContactRepository, ContactListFilters, CreateContactRecord, UpdateContactRecord } from "@/features/contacts/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type OrganizationManagementReadonlyDatabase,
  type OrganizationManagementWritableDatabase,
  requireOrganizationManagementWritableDatabase,
} from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapContactDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";
import type { Doc } from "../../../../convex/_generated/dataModel";

function toContactId(value: string) {
  return value as Id<"crm_contacts">;
}

function optionalOrganizationId(value: string | null) {
  return value ? (value as Id<"crm_organizations">) : undefined;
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
    private readonly database: OrganizationManagementReadonlyDatabase | OrganizationManagementWritableDatabase,
  ) {}

  async list(filters: ContactListFilters = {}) {
    if (filters.organizationId) {
      return this.listByOrganizationId(filters.organizationId);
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

  async listByOrganizationId(organizationId: string) {
    const documents = await this.database
      .query("crm_contacts")
      .withIndex("by_organizationId", (query) => query.eq("organizationId", optionalOrganizationId(organizationId)))
      .collect();
    return documents.map(mapContactDoc);
  }

  async create(record: CreateContactRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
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
      organizationId: optionalOrganizationId(record.organizationId),
      accountId: optionalAccountId(record.accountId),
      ownerUserId: optionalUserId(record.ownerUserId),
      ownerName: record.ownerName,
      decisionRole: (record.decisionRole ?? "") as ContactDoc["decisionRole"],
      influenceLevel: (record.influenceLevel ?? "") as ContactDoc["influenceLevel"],
      isPrimaryForOrganization: record.isPrimaryForOrganization,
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
    const database = requireOrganizationManagementWritableDatabase(this.database);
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
      organizationId: optionalOrganizationId(record.organizationId),
      accountId: optionalAccountId(record.accountId),
      ownerUserId: optionalUserId(record.ownerUserId),
      ownerName: record.ownerName,
      decisionRole: (record.decisionRole ?? "") as ContactDoc["decisionRole"],
      influenceLevel: (record.influenceLevel ?? "") as ContactDoc["influenceLevel"],
      isPrimaryForOrganization: record.isPrimaryForOrganization,
      notes: record.notes ?? "",
      updatedAt: record.updatedAt,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const updated = await database.get(toContactId(contactId));
    return updated ? mapContactDoc(updated) : null;
  }

  async delete(contactId: string) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const existing = await database.get(toContactId(contactId));
    if (!existing) {
      return false;
    }
    await database.delete(toContactId(contactId));
    return true;
  }
}
