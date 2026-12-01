import type { SchoolDecisionProcessRepository, UpsertSchoolDecisionProcessRecord } from "@/features/schools/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  type SchoolManagementReadonlyDatabase,
  type SchoolManagementWritableDatabase,
  requireSchoolManagementWritableDatabase,
} from "@/features/schools/infrastructure/convex-school-management-database";
import { mapSchoolDecisionProcessDoc } from "@/features/schools/infrastructure/convex-school-mappers";

function toSchoolId(value: string) {
  return value as Id<"crm_schools">;
}

export class ConvexSchoolDecisionProcessRepository implements SchoolDecisionProcessRepository {
  constructor(
    private readonly database: SchoolManagementReadonlyDatabase | SchoolManagementWritableDatabase,
  ) {}

  async getBySchoolId(schoolId: string) {
    const document = await this.database
      .query("crm_school_decision_processes")
      .withIndex("by_schoolId", (query) => query.eq("schoolId", toSchoolId(schoolId)))
      .unique();
    return document ? mapSchoolDecisionProcessDoc(document) : null;
  }

  async upsert(record: UpsertSchoolDecisionProcessRecord) {
    const database = requireSchoolManagementWritableDatabase(this.database);
    const existing = await database
      .query("crm_school_decision_processes")
      .withIndex("by_schoolId", (query) => query.eq("schoolId", toSchoolId(record.schoolId)))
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
        throw new Error("Failed to load updated school decision process.");
      }
      return mapSchoolDecisionProcessDoc(updated);
    }

    const id = await database.insert("crm_school_decision_processes", {
      schoolId: toSchoolId(record.schoolId),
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
      throw new Error("Failed to load newly created school decision process.");
    }
    return mapSchoolDecisionProcessDoc(created);
  }
}
