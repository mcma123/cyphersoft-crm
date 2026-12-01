import type { Organization } from "@/features/organizations/domain/organization";

export type CreateOrganizationRecord = {
  name: string;
  type: Organization["type"];
  status: Organization["status"];
  location: string;
  region: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  sizeLabel: string | null;
  learnerCount: number;
  gradeBands: string[];
  currentSolutions: string[];
  ownerUserId: string | null;
  ownerName: string;
  notes: string | null;
  lastContactAt: string | null;
  nextFollowUpAt: string | null;
  contactName: string | null;
  dealsCount: number;
  openDeals: number;
  touchpoints: number;
  totalValueZar: number;
  industry: string | null;
  city: string | null;
  employeeBand: string | null;
  terms: Organization["terms"];
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export type UpdateOrganizationRecord = Omit<CreateOrganizationRecord, "createdAt" | "createdByUserId">;

export interface OrganizationRepository {
  list(): Promise<Organization[]>;
  getById(organizationId: string): Promise<Organization | null>;
  getByName(name: string): Promise<Organization | null>;
  create(record: CreateOrganizationRecord): Promise<Organization>;
  update(organizationId: string, record: UpdateOrganizationRecord): Promise<Organization | null>;
}
