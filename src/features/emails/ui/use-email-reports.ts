import { useConvex, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useCallback } from "react";
import { api } from "../../../../convex/_generated/api";
import {
  customRangeError,
  emailLogTableStatus,
  emailReportQueryArgs,
  type EmailReportFilters,
} from "../application/email-report-filters";
import { exportEmailLogFile, type EmailLogExportFormat } from "../infrastructure/export-email-log";

export type EmailReportResult = FunctionReturnType<typeof api.emailReports.getEmailReport>;
export type EmailLogRow = FunctionReturnType<typeof api.emailReports.listEmailLog>["page"][number];

export const EMAIL_LOG_PAGE_SIZE = 25;

/** Aggregated report for the filters; skipped while a custom range is invalid. */
export function useEmailReport(filters: EmailReportFilters) {
  const rangeError = customRangeError(filters);
  const report = useQuery(
    api.emailReports.getEmailReport,
    rangeError ? "skip" : { ...emailReportQueryArgs(filters), period: filters.period },
  );
  return { report, rangeError, isLoading: !rangeError && report === undefined };
}

/** Paginated newest-first email log; the table status comes from the global filter or the table tab. */
export function useEmailLog(filters: EmailReportFilters, search: string) {
  const rangeError = customRangeError(filters);
  const status = emailLogTableStatus(filters);
  const trimmed = search.trim();
  return usePaginatedQuery(
    api.emailReports.listEmailLog,
    rangeError
      ? "skip"
      : {
          ...emailReportQueryArgs(filters),
          ...(status ? { status } : {}),
          ...(trimmed ? { search: trimmed } : {}),
        },
    { initialNumItems: EMAIL_LOG_PAGE_SIZE },
  );
}

/** Fetches up to 10,000 matching rows on demand and downloads them as CSV or XLSX. */
export function useEmailLogExport(filters: EmailReportFilters, search: string) {
  const convex = useConvex();
  return useCallback(
    async (format: EmailLogExportFormat) => {
      const rangeError = customRangeError(filters);
      if (rangeError) throw new Error(rangeError);
      const status = emailLogTableStatus(filters);
      const trimmed = search.trim();
      const result = await convex.query(api.emailReports.exportEmailLog, {
        ...emailReportQueryArgs(filters),
        ...(status ? { status } : {}),
        ...(trimmed ? { search: trimmed } : {}),
      });
      exportEmailLogFile(result.rows, result.range, format);
      return { count: result.rows.length, truncated: result.truncated, limit: result.rowLimit };
    },
    [convex, filters, search],
  );
}
