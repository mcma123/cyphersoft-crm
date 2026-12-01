import type { OrganizationDecisionProcess } from "@/features/organizations/domain/organization-decision-process";

export type UpsertOrganizationDecisionProcessRecord = {
  organizationId: string;
  initiator: string;
  evaluator: string;
  budgetOwner: string;
  signOff: string;
  influencer: string;
  process: string;
  expectedDecisionAt: string | null;
  risks: string | null;
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export interface OrganizationDecisionProcessRepository {
  getByOrganizationId(organizationId: string): Promise<OrganizationDecisionProcess | null>;
  upsert(record: UpsertOrganizationDecisionProcessRecord): Promise<OrganizationDecisionProcess>;
}
