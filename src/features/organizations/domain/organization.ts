export const ORGANIZATION_TYPES = [
  "Private company",
  "Public company",
  "Sole proprietor",
  "Partnership",
  "Non-profit",
  "Government",
  "Other",
] as const;

export const ORGANIZATION_STATUSES = [
  "Prospect",
  "Engaged",
  "Active customer",
  "At risk",
  "Lost",
] as const;

export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];

export type Organization = {
  id: string;
  name: string;
  type: OrganizationType;
  status: OrganizationStatus;
  location: string;
  region: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  employeeCount: number;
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
  archivedAt?: string | null;
};

export type UpsertOrganizationCommand = {
  name: string;
  type?: string;
  status?: string;
  location?: string;
  region?: string;
  website?: string;
  phone?: string;
  email?: string;
  employeeCount?: string;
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
};

export function isOrganizationType(value: string): value is OrganizationType {
  return ORGANIZATION_TYPES.includes(value as OrganizationType);
}

export function isOrganizationStatus(value: string): value is OrganizationStatus {
  return ORGANIZATION_STATUSES.includes(value as OrganizationStatus);
}

export function normalizeOrganizationType(value?: string): OrganizationType {
  return value && isOrganizationType(value) ? value : "Private company";
}

export function normalizeOrganizationStatus(value?: string): OrganizationStatus {
  return value && isOrganizationStatus(value) ? value : "Prospect";
}
