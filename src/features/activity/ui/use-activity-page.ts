import { useEffect, useMemo, useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { api } from "../../../../convex/_generated/api";
import type {
  ActivityDashboard,
  ActivityDailyLog,
  ActivityLogFormValues,
  ActivityMetricReport,
  ActivityReportMetric,
  ActivityUserDirectory,
  TeamActivityReport,
} from "@/features/activity/domain/activity";
import { exportActivityReportFile } from "@/features/activity/infrastructure/export-activity-report";
import { useSession } from "@/lib/use-session";

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dateFromKey(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function currentWeekRange(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const weekday = start.getDay();
  start.setDate(start.getDate() + (weekday === 0 ? -6 : 1 - weekday));
  return { dateFrom: toDateKey(start), dateTo: toDateKey(date) };
}

export function useActivityPage({
  initialReport,
  initialUserId,
  initialRange,
  onReportChange,
}: {
  initialReport?: ActivityReportMetric;
  initialUserId?: string;
  initialRange?: { dateFrom: string; dateTo: string };
  onReportChange?: (value: {
    report?: ActivityReportMetric;
    userId?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => void;
} = {}) {
  const { can, session, profile, isLoading: isSessionLoading } = useSession();
  const canView = can("activity", "view");
  const canEdit = can("activity", "edit");
  const isAdmin = profile === "Admin";
  const [range, setRange] = useState(() => initialRange ?? currentWeekRange());
  const [selectedUserId, setSelectedUserId] = useState<string | null>(initialUserId ?? null);
  const [activeReport, setActiveReport] = useState<ActivityReportMetric | null>(
    initialReport ?? null,
  );
  const [reportCursor, setReportCursor] = useState<string | undefined>();
  const [reportHistory, setReportHistory] = useState<Array<string | undefined>>([]);
  const [logDialogOpen, setLogDialogOpen] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const convex = useConvex();
  const [logDate, setLogDate] = useState(() => toDateKey(new Date()));

  useEffect(() => {
    if (session?.userId && !selectedUserId) {
      setSelectedUserId(session.userId);
    }
  }, [selectedUserId, session?.userId]);

  useEffect(() => {
    setActiveReport(initialReport ?? null);
  }, [initialReport]);

  useEffect(() => {
    if (initialUserId) setSelectedUserId(initialUserId);
  }, [initialUserId]);

  useEffect(() => {
    if (initialRange) setRange(initialRange);
  }, [initialRange?.dateFrom, initialRange?.dateTo]);

  const dashboard = useQuery(
    api.activity.getDashboard,
    canView && session
      ? {
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
          userId: isAdmin && selectedUserId ? (selectedUserId as Id<"users">) : undefined,
        }
      : "skip",
  ) as ActivityDashboard | undefined;
  const userDirectory = useQuery(
    api.activity.listActivityUsers,
    canView && isAdmin ? {} : "skip",
  ) as ActivityUserDirectory | undefined;
  const dailyLogResult = useQuery(
    api.activity.getMyDailyLog,
    canEdit && logDialogOpen ? { activityDate: logDate } : "skip",
  ) as
    | { activityDate: string; today: string; timeZone: string; log: ActivityDailyLog | null }
    | undefined;
  const saveMyDailyLog = useMutation(api.activity.saveMyDailyLog);
  const reportSubjectUserId = isAdmin ? selectedUserId : (session?.userId ?? null);
  const metricReport = useQuery(
    api.activity.getMetricReport,
    canView && activeReport && reportSubjectUserId
      ? {
          metric: activeReport,
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
          ...(isAdmin ? { userId: reportSubjectUserId as Id<"users"> } : {}),
          cursor: reportCursor,
        }
      : "skip",
  ) as ActivityMetricReport | undefined;

  useEffect(() => {
    setReportCursor(undefined);
    setReportHistory([]);
  }, [activeReport, range.dateFrom, range.dateTo, selectedUserId]);

  const today = dashboard?.range.today ?? dailyLogResult?.today ?? toDateKey(new Date());
  const isCurrentWeek = useMemo(() => {
    const current = currentWeekRange(dateFromKey(today));
    return range.dateFrom === current.dateFrom && range.dateTo === current.dateTo;
  }, [range, today]);

  function showCurrentWeek() {
    setRange(currentWeekRange(dateFromKey(today)));
  }

  function showPreviousWeek() {
    const start = addDays(dateFromKey(range.dateFrom), -7);
    setRange({ dateFrom: toDateKey(start), dateTo: toDateKey(addDays(start, 6)) });
  }

  function showNextWeek() {
    const currentStart = dateFromKey(currentWeekRange(dateFromKey(today)).dateFrom);
    const nextStart = addDays(dateFromKey(range.dateFrom), 7);
    if (nextStart > currentStart) return;
    setRange({
      dateFrom: toDateKey(nextStart),
      dateTo: toDateKey(
        nextStart.getTime() === currentStart.getTime() ? dateFromKey(today) : addDays(nextStart, 6),
      ),
    });
  }

  function setDateFrom(value: string) {
    setRange((current) => ({
      dateFrom: value,
      dateTo: value > current.dateTo ? value : current.dateTo,
    }));
  }

  function setDateTo(value: string) {
    setRange((current) => ({
      dateFrom: value < current.dateFrom ? value : current.dateFrom,
      dateTo: value,
    }));
  }

  function openLogDialog(activityDate = today) {
    setLogDate(activityDate > today ? today : activityDate);
    setLogDialogOpen(true);
  }

  async function saveLog(values: ActivityLogFormValues) {
    return await saveMyDailyLog(values);
  }

  function openReport(metric: ActivityReportMetric) {
    if (!reportSubjectUserId) return;
    setActiveReport(metric);
    onReportChange?.({
      report: metric,
      ...(isAdmin ? { userId: reportSubjectUserId } : {}),
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
    });
  }

  // Admins: the selected person's totals for the page's current date range, as an Excel file.
  async function downloadTeamReport() {
    if (!isAdmin || isDownloadingReport || !selectedUserId) return null;
    setIsDownloadingReport(true);
    try {
      const report = (await convex.query(api.activity.getTeamActivityReport, {
        dateFrom: range.dateFrom,
        dateTo: range.dateTo,
        userId: selectedUserId as Id<"users">,
      })) as TeamActivityReport;
      exportActivityReportFile(report);
      return report.rows[0]?.fullName ?? "";
    } finally {
      setIsDownloadingReport(false);
    }
  }

  function closeReport() {
    setActiveReport(null);
    onReportChange?.({});
  }

  function showNextReportPage() {
    if (!metricReport?.page.continueCursor) return;
    setReportHistory((current) => [...current, reportCursor]);
    setReportCursor(metricReport.page.continueCursor);
  }

  function showPreviousReportPage() {
    setReportHistory((current) => {
      const next = [...current];
      setReportCursor(next.pop());
      return next;
    });
  }

  return {
    canView,
    canEdit,
    isAdmin,
    session,
    isSessionLoading,
    isDashboardLoading: canView && dashboard === undefined,
    isDirectoryLoading: isAdmin && userDirectory === undefined,
    dashboard,
    userDirectory,
    selectedUserId,
    setSelectedUserId,
    range,
    setDateFrom,
    setDateTo,
    showCurrentWeek,
    showPreviousWeek,
    showNextWeek,
    isCurrentWeek,
    today,
    logDialogOpen,
    setLogDialogOpen,
    logDate,
    setLogDate,
    openLogDialog,
    dailyLogResult,
    saveLog,
    activeReport,
    metricReport,
    isMetricReportLoading: Boolean(activeReport) && metricReport === undefined,
    reportPageNumber: reportHistory.length + 1,
    openReport,
    closeReport,
    downloadTeamReport,
    isDownloadingReport,
    showNextReportPage,
    showPreviousReportPage,
  };
}
