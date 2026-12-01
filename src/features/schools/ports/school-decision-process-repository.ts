import type { SchoolDecisionProcess } from "@/features/schools/domain/school-decision-process";

export type UpsertSchoolDecisionProcessRecord = {
  schoolId: string;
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

export interface SchoolDecisionProcessRepository {
  getBySchoolId(schoolId: string): Promise<SchoolDecisionProcess | null>;
  upsert(record: UpsertSchoolDecisionProcessRecord): Promise<SchoolDecisionProcess>;
}
