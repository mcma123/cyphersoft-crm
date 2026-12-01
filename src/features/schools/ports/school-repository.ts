import type { School } from "@/features/schools/domain/school";

export type CreateSchoolRecord = {
  name: string;
  type: School["type"];
  status: School["status"];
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
  terms: School["terms"];
  createdAt: string;
  updatedAt: string;
  createdByUserId: string;
  updatedByUserId: string;
};

export type UpdateSchoolRecord = Omit<CreateSchoolRecord, "createdAt" | "createdByUserId">;

export interface SchoolRepository {
  list(): Promise<School[]>;
  getById(schoolId: string): Promise<School | null>;
  getByName(name: string): Promise<School | null>;
  create(record: CreateSchoolRecord): Promise<School>;
  update(schoolId: string, record: UpdateSchoolRecord): Promise<School | null>;
}
