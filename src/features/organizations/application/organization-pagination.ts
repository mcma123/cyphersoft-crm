export const ORGANIZATION_PAGE_SIZE_OPTIONS = [30, 50, 100] as const;

export type OrganizationPageSize = (typeof ORGANIZATION_PAGE_SIZE_OPTIONS)[number];

export const DEFAULT_ORGANIZATION_PAGE_SIZE: OrganizationPageSize = 100;

export function parseOrganizationPageSize(value: string): OrganizationPageSize {
  const pageSize = Number(value);
  return ORGANIZATION_PAGE_SIZE_OPTIONS.includes(pageSize as OrganizationPageSize)
    ? (pageSize as OrganizationPageSize)
    : DEFAULT_ORGANIZATION_PAGE_SIZE;
}
