import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  DEFAULT_EMAIL_REPORT_PRESET,
  toEmailReportFilters,
  toEmailReportSearch,
  type EmailLogTab,
  type EmailReportFilters,
  type EmailReportSearch,
} from "../application/email-report-filters";
import { EmailLogTable } from "./email-log-table";
import {
  EmailReportCharts,
  EmailReportChartsSkeleton,
  EmailReportKpis,
  EmailReportKpisSkeleton,
} from "./email-report-charts";
import { EmailReportFiltersBar } from "./email-report-filters";
import { useEmailReport } from "./use-email-reports";

type Props = {
  search: EmailReportSearch;
  /** Replaces the report params in the URL. */
  onSearchChange: (search: EmailReportSearch) => void;
};

const rangeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
function formatDay(dayKey: string) {
  const date = new Date(`${dayKey}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? dayKey : rangeFormat.format(date);
}

/** Emails > Reports: filters, KPIs, charts, and the per-email log. Server scopes rows to the viewer. */
export function ReportsPanel({ search, onSearchChange }: Props) {
  const filters = toEmailReportFilters(search);
  const { report, rangeError, isLoading } = useEmailReport(filters);
  const update = (next: EmailReportFilters) => onSearchChange(toEmailReportSearch(next));
  const reset = () => onSearchChange(toEmailReportSearch(toEmailReportFilters({ preset: DEFAULT_EMAIL_REPORT_PRESET })));

  return (
    <div className="space-y-4">
      <EmailReportFiltersBar
        filters={filters}
        onChange={update}
        onReset={reset}
        canSeeAll={report?.canSeeAll ?? false}
        senders={report?.senders ?? []}
        currentRange={report?.range}
        rangeError={rangeError}
      />

      {report ? (
        <p className="text-xs text-muted-foreground">
          {formatDay(report.range.startDay)} – {formatDay(report.range.endDay)} ({report.timeZone}) ·{" "}
          {report.canSeeAll ? "All senders" : "Emails you sent"}
        </p>
      ) : null}

      {report?.truncated ? (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            This range has more than {report.rowLimit.toLocaleString()} emails, so the charts cover the newest{" "}
            {report.rowLimit.toLocaleString()}. Choose a shorter range or narrow the filters for complete totals.
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoading ? (
        <>
          <EmailReportKpisSkeleton />
          <EmailReportChartsSkeleton />
        </>
      ) : report ? (
        <>
          <EmailReportKpis report={report.report} />
          <EmailReportCharts report={report.report} period={report.period} showSenders={report.canSeeAll} />
        </>
      ) : null}

      <EmailLogTable
        filters={filters}
        rangeError={rangeError}
        onTabChange={(tab: EmailLogTab) => update({ ...filters, tab })}
      />
    </div>
  );
}
