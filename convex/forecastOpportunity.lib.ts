export const FORECAST_OPPORTUNITY_PAGE_SIZE = 30;

export function paginateForecastOpportunities<T>(records: T[], cursor: string | null) {
  const offset = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error("Invalid opportunity page cursor.");
  }
  const opportunities = records.slice(offset, offset + FORECAST_OPPORTUNITY_PAGE_SIZE);
  const nextOffset = offset + opportunities.length;
  return {
    opportunities,
    continueCursor: nextOffset < records.length ? String(nextOffset) : null,
    isDone: nextOffset >= records.length,
  };
}

export function isForecastImportedLeadOpportunity(
  deal: { id: string; status: string; sourceLeadId?: string | null },
  forecastImportIds: ReadonlySet<string>,
) {
  return (
    deal.status !== "Closed Lost" && Boolean(deal.sourceLeadId) && forecastImportIds.has(deal.id)
  );
}
