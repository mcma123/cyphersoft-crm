// Schools list sort options and accessors. Dependency-free (type-only imports): shared by
// `schools.listSchools` / `schools.listSchoolIds` (sorted before pagination), the browser, and tests.
import type { ListSort, SortAccessors, SortOption } from "./listSort.lib";

export const SCHOOL_SORT_OPTIONS: readonly SortOption[] = [
  { key: "updatedAt", label: "Recently updated", kind: "date", defaultDir: "desc" },
  { key: "createdAt", label: "Date added", kind: "date", defaultDir: "desc" },
  { key: "name", label: "Name", kind: "text", defaultDir: "asc" },
  { key: "learnerCount", label: "Learner count", kind: "number", defaultDir: "desc" },
  { key: "totalValueZar", label: "Total value", kind: "number", defaultDir: "desc" },
  { key: "lastContactAt", label: "Last contact", kind: "date", defaultDir: "desc" },
  { key: "nextFollowUpAt", label: "Next follow-up", kind: "date", defaultDir: "asc" },
];

export const DEFAULT_SCHOOL_SORT: ListSort = { key: "updatedAt", dir: "desc" };

// Works on both stored school documents and the mapped client rows (same field names).
export type SortableSchool = {
  name: string;
  learnerCount: number;
  totalValueZar?: number | null;
  lastContactAt?: string | null;
  nextFollowUpAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const SCHOOL_SORT_ACCESSORS: SortAccessors<SortableSchool> = {
  updatedAt: (school) => school.updatedAt,
  createdAt: (school) => school.createdAt,
  name: (school) => school.name,
  learnerCount: (school) => school.learnerCount,
  totalValueZar: (school) => school.totalValueZar ?? null,
  lastContactAt: (school) => school.lastContactAt || null,
  nextFollowUpAt: (school) => school.nextFollowUpAt || null,
};
