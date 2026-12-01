export type QualifiedLead = {
  id: string;
  name: string;
  company: string;
  organizationId: string | null;
  organizationName: string | null;
  score: number;
  scoreBand: string;
  source: string;
  value: number;
  ownerName: string;
  convertedDealId: string | null;
  status: string;
};

export type QualifiedLeadListFilters = {
  ownerName?: string;
  source?: string;
  minScore?: number;
  scoreBand?: string;
  organizationId?: string;
  converted?: boolean;
  search?: string;
};

export type QualifiedLeadSummary = {
  totalQualifiedLeads: number;
  averageScore: number;
  pipelinePotentialZar: number;
};

export interface QualifiedLeadQueryService {
  listQualified(filters?: QualifiedLeadListFilters): Promise<QualifiedLead[]>;
  getSummary(filters?: QualifiedLeadListFilters): Promise<QualifiedLeadSummary>;
}
