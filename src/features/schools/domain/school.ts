export const SCHOOL_TYPES = [
  "Primary",
  "High School",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;

export const SCHOOL_STATUSES = [
  "Prospect",
  "Engaged",
  "Active customer",
  "At risk",
  "Lost",
] as const;

export const SCHOOL_TERMS = ["Third term", "Fourth term"] as const;

export type SchoolType = (typeof SCHOOL_TYPES)[number];
export type SchoolStatus = (typeof SCHOOL_STATUSES)[number];
export type SchoolTerm = (typeof SCHOOL_TERMS)[number];

export type School = {
  id: string;
  name: string;
  type: SchoolType;
  status: SchoolStatus;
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
  terms: SchoolTerm | null;
  archivedAt?: string | null;
};

export type UpsertSchoolCommand = {
  name: string;
  type?: string;
  status?: string;
  location?: string;
  region?: string;
  website?: string;
  phone?: string;
  email?: string;
  sizeLabel?: string;
  learnerCount?: string;
  gradeBands?: string[];
  currentSolutions?: string[];
  ownerName?: string;
  notes?: string;
  lastContactAt?: string;
  nextFollowUpAt?: string;
  contactName?: string;
  dealsCount?: string;
  openDeals?: string;
  touchpoints?: string;
  totalValueZar?: string;
  industry?: string;
  city?: string;
  employeeBand?: string;
  terms?: SchoolTerm;
};

export function isSchoolType(value: string): value is SchoolType {
  return SCHOOL_TYPES.includes(value as SchoolType);
}

export function isSchoolStatus(value: string): value is SchoolStatus {
  return SCHOOL_STATUSES.includes(value as SchoolStatus);
}

export function normalizeSchoolType(value?: string): SchoolType {
  return value && isSchoolType(value) ? value : "Primary";
}

export function normalizeSchoolStatus(value?: string): SchoolStatus {
  return value && isSchoolStatus(value) ? value : "Prospect";
}
