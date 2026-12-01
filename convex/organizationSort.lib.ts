// Organizations list sort options and accessors. Dependency-free (type-only imports): shared by
// `organizations.listOrganizations` / `organizations.listOrganizationIds` (sorted before pagination), the browser, and tests.
import type { ListSort, SortAccessors, SortOption } from "./listSort.lib";

export const ORGANIZATION_SORT_OPTIONS: readonly SortOption[] = [
  { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" },
  { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" },
  { key: "name", label: "Name", kind: "text", defaultDir: "asc" },
  { key: "employeeCount", label: "Employee count", kind: "number", defaultDir: "desc" },
  { key: "totalValueZar", label: "Total value", kind: "number", defaultDir: "desc" },
  { key: "lastContactAt", label: "Last contact", kind: "date", defaultDir: "desc" },
  { key: "nextFollowUpAt", label: "Next follow-up", kind: "date", defaultDir: "asc" },
];

export const DEFAULT_ORGANIZATION_SORT: ListSort = { key: "updatedAt", dir: "desc" };

// Works on both stored organization documents and the mapped client rows (same field names).
export type SortableOrganization = {
  name: string;
  employeeCount: number;
  totalValueZar?: number | null;
  lastContactAt?: string | null;
  nextFollowUpAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const ORGANIZATION_SORT_ACCESSORS: SortAccessors<SortableOrganization> = {
  updatedAt: (organization) => organization.updatedAt,
  createdAt: (organization) => organization.createdAt,
  name: (organization) => organization.name,
  employeeCount: (organization) => organization.employeeCount,
  totalValueZar: (organization) => organization.totalValueZar ?? null,
  lastContactAt: (organization) => organization.lastContactAt || null,
  nextFollowUpAt: (organization) => organization.nextFollowUpAt || null,
};
