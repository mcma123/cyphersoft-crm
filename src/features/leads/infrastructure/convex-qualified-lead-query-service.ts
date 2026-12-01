import type {
  QualifiedLeadListFilters,
  QualifiedLeadQueryService,
} from "@/features/leads/ports";
import type { OrganizationManagementReadonlyDatabase } from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapQualifiedLeadDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";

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
  constructor(private readonly database: OrganizationManagementReadonlyDatabase) {}

  async listQualified(filters: QualifiedLeadListFilters = {}) {
    const minScore = filters.minScore ?? QUALIFIED_LEAD_SCORE_THRESHOLD;
    const [documents, organizations] = await Promise.all([
      this.database.query("crm_leads").collect(),
      this.database.query("crm_organizations").collect(),
    ]);
    const organizationNameById = new Map(organizations.map((organization) => [organization._id, organization.name]));
    const search = filters.search?.trim().toLowerCase() ?? "";

    return documents
      .filter((document) => document.score >= minScore)
      .filter((document) => document.status !== "Disqualified")
      .filter((document) => (filters.ownerName ? document.ownerName === filters.ownerName : true))
      .filter((document) => (filters.source ? document.source === filters.source : true))
      .filter((document) => (filters.scoreBand ? scoreBandForLead(document.score) === filters.scoreBand : true))
      .filter((document) => (filters.organizationId ? document.organizationId === (filters.organizationId as never) : true))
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

        const organizationName = document.organizationId ? organizationNameById.get(document.organizationId as never) ?? "" : "";
        return [document.name, document.company, document.email, document.source, document.ownerName, organizationName]
          .join(" ")
          .toLowerCase()
          .includes(search);
      })
      .map((document) =>
        mapQualifiedLeadDoc({
          ...document,
          organizationName: document.organizationId ? organizationNameById.get(document.organizationId as never) ?? null : null,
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
