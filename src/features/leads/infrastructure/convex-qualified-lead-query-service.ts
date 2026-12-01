import type {
  QualifiedLeadListFilters,
  QualifiedLeadQueryService,
} from "@/features/leads/ports";
import type { SchoolManagementReadonlyDatabase } from "@/features/schools/infrastructure/convex-school-management-database";
import { mapQualifiedLeadDoc } from "@/features/schools/infrastructure/convex-school-mappers";

const QUALIFIED_LEAD_SCORE_THRESHOLD = 75;

function scoreBandForLead(score: number) {
  if (score >= 90) {
    return "90+";
  }

  if (score >= 80) {
    return "80-89";
  }

  return "75-79";
}

export class ConvexQualifiedLeadQueryService implements QualifiedLeadQueryService {
  constructor(private readonly database: SchoolManagementReadonlyDatabase) {}

  async listQualified(filters: QualifiedLeadListFilters = {}) {
    const minScore = filters.minScore ?? QUALIFIED_LEAD_SCORE_THRESHOLD;
    const [documents, schools] = await Promise.all([
      this.database.query("crm_leads").collect(),
      this.database.query("crm_schools").collect(),
    ]);
    const schoolNameById = new Map(schools.map((school) => [school._id, school.name]));
    const search = filters.search?.trim().toLowerCase() ?? "";

    return documents
      .filter((document) => document.score >= minScore)
      .filter((document) => document.status !== "Disqualified")
      .filter((document) => (filters.ownerName ? document.ownerName === filters.ownerName : true))
      .filter((document) => (filters.source ? document.source === filters.source : true))
      .filter((document) => (filters.scoreBand ? scoreBandForLead(document.score) === filters.scoreBand : true))
      .filter((document) => (filters.schoolId ? document.schoolId === (filters.schoolId as never) : true))
      .filter((document) =>
        filters.converted === undefined
          ? true
          : filters.converted
            ? Boolean(document.convertedDealId)
            : !document.convertedDealId,
      )
      .filter((document) => {
        if (!search) {
          return true;
        }

        const schoolName = document.schoolId ? schoolNameById.get(document.schoolId as never) ?? "" : "";
        return [document.name, document.company, document.email, document.source, document.ownerName, schoolName]
          .join(" ")
          .toLowerCase()
          .includes(search);
      })
      .map((document) =>
        mapQualifiedLeadDoc({
          ...document,
          schoolName: document.schoolId ? schoolNameById.get(document.schoolId as never) ?? null : null,
          scoreBand: scoreBandForLead(document.score),
          status: document.status,
        }),
      );
  }

  async getSummary(filters: QualifiedLeadListFilters = {}) {
    const qualified = await this.listQualified(filters);
    return {
      totalQualifiedLeads: qualified.length,
      averageScore:
        qualified.length > 0
          ? Math.round(qualified.reduce((sum, lead) => sum + lead.score, 0) / qualified.length)
          : 0,
      pipelinePotentialZar: qualified.reduce((sum, lead) => sum + lead.value, 0),
    };
  }
}
