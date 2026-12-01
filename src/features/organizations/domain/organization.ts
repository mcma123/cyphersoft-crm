export const ORGANIZATION_TYPES = [
  "Primary",
  "High Organization",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;

export const ORGANIZATION_STATUSES = [
  "Prospect",
  "Engaged",
  "Active customer",
  "At risk",
  "Lost",
] as const;

export const ORGANIZATION_TERMS = ["Third term", "Fourth term"] as const;

export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];
export type OrganizationStatus = (typeof ORGANIZATION_STATUSES)[number];
export type OrganizationTerm = (typeof ORGANIZATION_TERMS)[number];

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
  terms: OrganizationTerm | null;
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
  terms?: OrganizationTerm;
};

export function isOrganizationType(value: string): value is OrganizationType {
  return ORGANIZATION_TYPES.includes(value as OrganizationType);
}

export function isOrganizationStatus(value: string): value is OrganizationStatus {
  return ORGANIZATION_STATUSES.includes(value as OrganizationStatus);
}

export function normalizeOrganizationType(value?: string): OrganizationType {
  return value && isOrganizationType(value) ? value : "Primary";
}

export function normalizeOrganizationStatus(value?: string): OrganizationStatus {
  return value && isOrganizationStatus(value) ? value : "Prospect";
}
