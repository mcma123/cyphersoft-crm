export type OrganizationDecisionProcess = {
  id: string;
  organizationId: string;
  initiator: string;
  evaluator: string;
  budgetOwner: string;
  signOff: string;
  influencer: string;
  process: string;
  expectedDecisionAt: string | null;
  risks: string | null;
};

export type UpsertOrganizationDecisionProcessCommand = {
  organizationId: string;
  initiator?: string;
  evaluator?: string;
  budgetOwner?: string;
  signOff?: string;
  influencer?: string;
  process?: string;
  expectedDecisionAt?: string;
  risks?: string;
};
