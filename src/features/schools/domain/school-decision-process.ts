export type SchoolDecisionProcess = {
  id: string;
  schoolId: string;
  initiator: string;
  evaluator: string;
  budgetOwner: string;
  signOff: string;
  influencer: string;
  process: string;
  expectedDecisionAt: string | null;
  risks: string | null;
};

export type UpsertSchoolDecisionProcessCommand = {
  schoolId: string;
  initiator?: string;
  evaluator?: string;
  budgetOwner?: string;
  signOff?: string;
  influencer?: string;
  process?: string;
  expectedDecisionAt?: string;
  risks?: string;
};
