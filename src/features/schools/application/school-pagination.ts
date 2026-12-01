export const SCHOOL_PAGE_SIZE_OPTIONS = [30, 50, 100] as const;

export type SchoolPageSize = (typeof SCHOOL_PAGE_SIZE_OPTIONS)[number];

export const DEFAULT_SCHOOL_PAGE_SIZE: SchoolPageSize = 100;

export function parseSchoolPageSize(value: string): SchoolPageSize {
  const pageSize = Number(value);
  return SCHOOL_PAGE_SIZE_OPTIONS.includes(pageSize as SchoolPageSize)
    ? (pageSize as SchoolPageSize)
    : DEFAULT_SCHOOL_PAGE_SIZE;
}
