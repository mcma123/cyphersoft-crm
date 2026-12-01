import type { OrganizationDecisionProcessRepository, UpsertOrganizationDecisionProcessRecord } from "@/features/organizations/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type OrganizationManagementReadonlyDatabase,
  type OrganizationManagementWritableDatabase,
  requireOrganizationManagementWritableDatabase,
} from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapOrganizationDecisionProcessDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";

function toOrganizationId(value: string) {
  return value as Id<"crm_organizations">;
}

export class ConvexOrganizationDecisionProcessRepository implements OrganizationDecisionProcessRepository {
  constructor(
    private readonly database: OrganizationManagementReadonlyDatabase | OrganizationManagementWritableDatabase,
  ) {}

  async getByOrganizationId(organizationId: string) {
    const document = await this.database
      .query("crm_organization_decision_processes")
      .withIndex("by_organizationId", (query) => query.eq("organizationId", toOrganizationId(organizationId)))
      .unique();
    return document ? mapOrganizationDecisionProcessDoc(document) : null;
  }

  async upsert(record: UpsertOrganizationDecisionProcessRecord) {
    const database = requireOrganizationManagementWritableDatabase(this.database);
    const existing = await database
      .query("crm_organization_decision_processes")
      .withIndex("by_organizationId", (query) => query.eq("organizationId", toOrganizationId(record.organizationId)))
      .unique();

    if (existing) {
      await database.patch(existing._id, {
        initiator: record.initiator,
        evaluator: record.evaluator,
        budgetOwner: record.budgetOwner,
        signOff: record.signOff,
        influencer: record.influencer,
        process: record.process,
        expectedDecisionAt: record.expectedDecisionAt ?? "",
        risks: record.risks ?? "",
        updatedAt: record.updatedAt,
        updatedByUserId: record.updatedByUserId as Id<"users">,
      });
      const updated = await database.get(existing._id);
      if (!updated) {
        throw new Error("Failed to load updated organization decision process.");
      }
      return mapOrganizationDecisionProcessDoc(updated);
    }

    const id = await database.insert("crm_organization_decision_processes", {
      organizationId: toOrganizationId(record.organizationId),
      initiator: record.initiator,
      evaluator: record.evaluator,
      budgetOwner: record.budgetOwner,
      signOff: record.signOff,
      influencer: record.influencer,
      process: record.process,
      expectedDecisionAt: record.expectedDecisionAt ?? "",
      risks: record.risks ?? "",
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      createdByUserId: record.createdByUserId as Id<"users">,
      updatedByUserId: record.updatedByUserId as Id<"users">,
    });
    const created = await database.get(id);
    if (!created) {
      throw new Error("Failed to load newly created organization decision process.");
    }
    return mapOrganizationDecisionProcessDoc(created);
  }
}
