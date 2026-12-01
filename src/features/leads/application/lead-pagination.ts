export const LEAD_PAGE_SIZE_OPTIONS = [30, 50, 100] as const;

export type LeadPageSize = (typeof LEAD_PAGE_SIZE_OPTIONS)[number];

export const DEFAULT_LEAD_PAGE_SIZE: LeadPageSize = 100;

export function parseLeadPageSize(value: string): LeadPageSize {
  const pageSize = Number(value);
  return LEAD_PAGE_SIZE_OPTIONS.includes(pageSize as LeadPageSize)
    ? (pageSize as LeadPageSize)
    : DEFAULT_LEAD_PAGE_SIZE;
}
