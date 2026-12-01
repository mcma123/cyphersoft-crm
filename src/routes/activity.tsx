import { createFileRoute } from "@tanstack/react-router";
import { ActivityPage } from "@/features/activity/ui/activity-page";
import {
  ACTIVITY_REPORT_METRICS,
  type ActivityReportMetric,
} from "@/features/activity/domain/activity";

type ActivitySearch = {
  report?: ActivityReportMetric;
  userId?: string;
  dateFrom?: string;
  dateTo?: string;
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/activity")({
  validateSearch: (search: Record<string, unknown>): ActivitySearch => ({
    ...(typeof search.report === "string" &&
    ACTIVITY_REPORT_METRICS.includes(search.report as ActivityReportMetric)
      ? { report: search.report as ActivityReportMetric }
      : {}),
    ...(typeof search.userId === "string" ? { userId: search.userId } : {}),
    ...(typeof search.dateFrom === "string" && datePattern.test(search.dateFrom)
      ? { dateFrom: search.dateFrom }
      : {}),
    ...(typeof search.dateTo === "string" && datePattern.test(search.dateTo)
      ? { dateTo: search.dateTo }
      : {}),
  }),
  head: () => ({ meta: [{ title: "Activity - Cyphersoft CRM" }] }),
  component: ActivityRoute,
});

function ActivityRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ActivityPage
      report={search.report}
      initialUserId={search.userId}
      initialRange={
        search.dateFrom && search.dateTo
          ? { dateFrom: search.dateFrom, dateTo: search.dateTo }
          : undefined
      }
      onReportChange={(next) => navigate({ search: next })}
    />
  );
}
