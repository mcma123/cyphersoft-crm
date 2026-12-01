import { useState, type ComponentType } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  MessageSquareText,
  Mail,
  Pencil,
  PhoneCall,
  PlayCircle,
  Megaphone,
  Handshake,
  Video,
  Plus,
  RotateCcw,
  Send,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  ActivityReportMetric,
  ActivityUser,
  ActivityUserStatus,
} from "@/features/activity/domain/activity";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ActivityLogDialog } from "./activity-log-dialog";
import { LeadNotesDialog } from "./lead-notes-dialog";
import { dateFromKey, useActivityPage } from "./use-activity-page";

const statusStyles: Record<ActivityUserStatus, string> = {
  active:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  invited:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  disabled: "border-muted bg-muted text-muted-foreground",
};

export function ActivityPage({
  report,
  initialUserId,
  initialRange,
  onReportChange,
}: {
  report?: ActivityReportMetric;
  initialUserId?: string;
  initialRange?: { dateFrom: string; dateTo: string };
  onReportChange?: (value: {
    report?: ActivityReportMetric;
    userId?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => void;
} = {}) {
  const page = useActivityPage({
    initialReport: report,
    initialUserId,
    initialRange,
    onReportChange,
  });

  if (!page.canView && !page.isSessionLoading) {
    return <NoAccess moduleName="Activity" />;
  }

  if (page.activeReport) {
    return <ActivityMetricReportPage page={page} />;
  }

  const dashboard = page.dashboard;
  const isViewingSelf = dashboard?.subject.id === page.session?.userId;
  const hasMetrics = dashboard
    ? dashboard.totals.callsMade + dashboard.totals.demosBooked + dashboard.totals.demosGiven > 0
    : false;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <PhoneCall className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
                <Badge variant="outline">Daily logs</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                Track calls and demos, then review daily performance over any reporting period.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {page.isAdmin ? (
              <Button
                variant="outline"
                className="gap-2"
                disabled={page.isDownloadingReport}
                title={
                  dashboard?.subject.fullName
                    ? `Download ${dashboard.subject.fullName}'s activity for the selected dates`
                    : "Download the selected person's activity for the selected dates"
                }
                onClick={async () => {
                  try {
                    const person = await page.downloadTeamReport();
                    if (person !== null) {
                      toast.success("Activity report downloaded", {
                        description: `${person || "Selected person"}, ${page.range.dateFrom} to ${page.range.dateTo}.`,
                      });
                    }
                  } catch (error) {
                    toast.error("Download failed", {
                      description: error instanceof Error ? error.message : "Could not build the report.",
                    });
                  }
                }}
              >
                {page.isDownloadingReport ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Download Excel
              </Button>
            ) : null}
            {page.canEdit ? (
              <Button className="gap-2" onClick={() => page.openLogDialog()}>
                <Plus className="h-4 w-4" /> Log my activity
              </Button>
            ) : null}
          </div>
        </div>

        {page.isAdmin ? (
          <AdminUserBar
            isLoading={page.isDirectoryLoading}
            directory={page.userDirectory}
            selectedUserId={page.selectedUserId}
            onSelectUser={page.setSelectedUserId}
          />
        ) : null}

        <Card>
          <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Dashboard for
              </p>
              {dashboard ? (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{dashboard.subject.fullName}</h2>
                  <Badge variant="secondary">{dashboard.subject.profileLabel}</Badge>
                  <Badge variant="outline" className={statusStyles[dashboard.subject.status]}>
                    {dashboard.subject.status}
                  </Badge>
                  {isViewingSelf ? <Badge variant="outline">You</Badge> : null}
                </div>
              ) : (
                <Skeleton className="mt-2 h-6 w-56" />
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {dashboard
                  ? `${dashboard.range.dateFrom} to ${dashboard.range.dateTo} · ${dashboard.range.timeZone}`
                  : "Loading reporting range..."}
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <Button
                variant="outline"
                size="icon"
                onClick={page.showPreviousWeek}
                aria-label="Show previous week"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <DatePickerButton
                label="From"
                value={page.range.dateFrom}
                maximum={page.today}
                onChange={page.setDateFrom}
              />
              <DatePickerButton
                label="To"
                value={page.range.dateTo}
                maximum={page.today}
                onChange={page.setDateTo}
              />
              <Button
                variant="outline"
                size="icon"
                onClick={page.showNextWeek}
                disabled={page.isCurrentWeek}
                aria-label="Show next week"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="sm" className="gap-1.5" onClick={page.showCurrentWeek}>
                <RotateCcw className="h-3.5 w-3.5" /> This week
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Calls made"
            value={dashboard?.totals.callsMade}
            icon={PhoneCall}
            detail="Calls recorded in the selected range"
            onClick={() => page.openReport("calls_made")}
          />
          <MetricCard
            label="Demos booked"
            value={dashboard?.totals.demosBooked}
            icon={CalendarCheck}
            detail="Demos booked in the selected range"
            onClick={() => page.openReport("demos_booked")}
          />
          <MetricCard
            label="Demos completed"
            value={dashboard?.totals.demosGiven}
            icon={PlayCircle}
            detail="Demos delivered in the selected range"
            onClick={() => page.openReport("demos_given")}
          />
          <MetricCard
            label="System Sourced Demos"
            value={dashboard?.recordTotals.systemSourcedDemos}
            icon={Megaphone}
            detail="Completed demos from Meta, Google ads, Website Lead and Email outreach leads"
            onClick={() => page.openReport("system_sourced_demos")}
          />
          <MetricCard
            label="Rep Sourced Demos"
            value={dashboard?.recordTotals.repSourcedDemos}
            icon={Handshake}
            detail="Completed demos from Cold call, Drop-off, Referral and Expo/Event leads"
            onClick={() => page.openReport("rep_sourced_demos")}
          />
          <MetricCard
            label="Meetings Booked"
            value={dashboard?.recordTotals.meetingsBooked}
            icon={Video}
            detail="Calendar meetings booked in the selected range (demos are counted separately)"
            onClick={() => page.openReport("meetings_booked")}
          />
          <MetricCard
            label="Meetings Completed"
            value={dashboard?.recordTotals.meetingsCompleted}
            icon={CalendarCheck}
            detail="Meetings held (their time has passed) or logged afterwards with Record past meeting"
            onClick={() => page.openReport("meetings_completed")}
          />
          <MetricCard
            label="Quotes created"
            value={dashboard?.recordTotals.quotesCreated}
            icon={FileText}
            detail="Quotes created in the selected range"
            onClick={() => page.openReport("quotes_created")}
          />
          <MetricCard
            label="Quotes approved"
            value={dashboard?.recordTotals.quotesApproved}
            icon={BadgeCheck}
            detail="Quotes approved in the selected range"
            onClick={() => page.openReport("quotes_approved")}
          />
          <MetricCard
            label="Deals created"
            value={dashboard?.recordTotals.dealsCreated}
            icon={BriefcaseBusiness}
            detail="Deals created in the selected range"
            onClick={() => page.openReport("deals_created")}
          />
          <MetricCard
            label="Bulk Email Sent"
            value={dashboard?.recordTotals.bulkEmailsSent}
            icon={Send}
            detail="Bulk and Forecast campaign emails, per recipient"
            onClick={() => page.openReport("bulk_emails_sent")}
          />
          <MetricCard
            label="Email Sent"
            value={dashboard?.recordTotals.emailsSent}
            icon={Mail}
            detail="Individual (one-to-one) emails sent in the selected range"
            onClick={() => page.openReport("emails_sent")}
          />
          <MetricCard
            label="Bulk WhatsApp Sent"
            value={dashboard?.recordTotals.bulkWhatsAppSent}
            icon={Send}
            detail="WhatsApp > Send messages accepted by WhatsApp, per recipient"
            onClick={() => page.openReport("bulk_whatsapp_sent")}
          />
          <MetricCard
            label="WhatsApp Sent"
            value={dashboard?.recordTotals.whatsAppSent}
            icon={MessageSquareText}
            detail="One-to-one WhatsApp replies and templates sent from Responses"
            onClick={() => page.openReport("whatsapp_sent")}
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Daily activity</CardTitle>
          </CardHeader>
          <CardContent>
            {page.isDashboardLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-[280px] w-full" />
              </div>
            ) : hasMetrics && dashboard ? (
              <div role="img" aria-label={`Daily activity chart for ${dashboard.subject.fullName}`}>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={dashboard.days} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="dateLabel" fontSize={11} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} fontSize={11} />
                    <Tooltip />
                    <Legend />
                    <Bar
                      dataKey="callsMade"
                      name="Calls made"
                      fill="var(--primary)"
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="demosBooked"
                      name="Demos booked"
                      fill="var(--chart-4)"
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="demosGiven"
                      name="Demos completed"
                      fill="var(--chart-2)"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-[280px] flex-col items-center justify-center gap-2 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <PhoneCall className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium">No activity counts in this range</p>
                <p className="max-w-md text-xs text-muted-foreground">
                  Saved calls and demos will appear here. Notes-only logs remain available in the
                  daily table below.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold">Daily log</h2>
              <p className="text-xs text-muted-foreground">
                Counts and free-form notes for every date in this range.
              </p>
            </div>
            <Badge variant="secondary">{dashboard?.days.length ?? 0} days</Badge>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Day</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Calls</TableHead>
                  <TableHead className="text-right">Booked</TableHead>
                  <TableHead className="text-right">Given</TableHead>
                  <TableHead className="min-w-[280px]">Notes</TableHead>
                  <TableHead>Last updated</TableHead>
                  {isViewingSelf ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.isDashboardLoading
                  ? Array.from({ length: 5 }).map((_, index) => (
                      <TableRow key={index}>
                        <TableCell colSpan={isViewingSelf ? 8 : 7}>
                          <Skeleton className="h-5 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : dashboard?.days.map((day) => {
                      const canLogDate = isViewingSelf && day.activityDate <= page.today;
                      return (
                        <TableRow key={day.activityDate}>
                          <TableCell className="font-medium">{day.dayLabel}</TableCell>
                          <TableCell className="text-muted-foreground">{day.dateLabel}</TableCell>
                          <TableCell className="text-right tabular-nums">{day.callsMade}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {day.demosBooked}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {day.demosGiven}
                          </TableCell>
                          <TableCell className="max-w-[420px] whitespace-pre-wrap text-sm text-muted-foreground">
                            {day.notes || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {day.updatedAt ? formatUpdatedAt(day.updatedAt) : "—"}
                          </TableCell>
                          {isViewingSelf ? (
                            <TableCell className="text-right">
                              {canLogDate ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="gap-1.5"
                                  onClick={() => page.openLogDialog(day.activityDate)}
                                >
                                  {day.hasLog ? (
                                    <Pencil className="h-3.5 w-3.5" />
                                  ) : (
                                    <Plus className="h-3.5 w-3.5" />
                                  )}
                                  {day.hasLog ? "Edit" : "Log"}
                                </Button>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>

      <ActivityLogDialog
        open={page.logDialogOpen}
        onOpenChange={page.setLogDialogOpen}
        activityDate={page.logDate}
        onActivityDateChange={page.setLogDate}
        today={page.today}
        dailyLogResult={page.dailyLogResult}
        onSave={page.saveLog}
      />
    </AppShell>
  );
}

const reportLabels: Record<
  ActivityReportMetric,
  { title: string; description: string; unit: string }
> = {
  calls_made: {
    title: "Calls made report",
    description: "Where calls were recorded and any remaining manual totals.",
    unit: "Calls",
  },
  demos_booked: {
    title: "Demos booked report",
    description: "Where demos were booked and their scheduled times when available.",
    unit: "Demos",
  },
  meetings_completed: {
    title: "Meetings Completed report",
    description:
      "Calendar meetings this user owns that are completed: held (the meeting's end time has passed, counted on the day it took place) or logged afterwards with Record past meeting (counted on the day it took place). Meetings still to come, cancelled meetings, demos and busy blocks are not counted.",
    unit: "Meetings",
  },
  meetings_booked: {
    title: "Meetings Booked report",
    description:
      "Meetings this user booked from Calendar > New meeting or Schedule Meeting on a record, on the day they were booked, with the meeting time. Demo meetings are counted under the demo cards; cancelled meetings are not counted.",
    unit: "Meetings",
  },
  system_sourced_demos: {
    title: "System Sourced Demos report",
    description:
      "Completed demos whose lead came from Meta, Google ads, Website Lead or Email outreach, on the day the demo took place.",
    unit: "Demos",
  },
  rep_sourced_demos: {
    title: "Rep Sourced Demos report",
    description:
      "Completed demos whose lead came from Cold call, Drop-off, Internal or External Referral or Expo/Event, on the day the demo took place.",
    unit: "Demos",
  },
  demos_given: {
    title: "Demos completed report",
    description: "Where completed demo activity was recorded.",
    unit: "Demos",
  },
  quotes_created: {
    title: "Quotes created report",
    description: "Quotes created or imported by this user in the selected range.",
    unit: "Quotes",
  },
  quotes_approved: {
    title: "Quotes approved report",
    description:
      "Quotes this user created that were approved in the selected range, on the day of their latest approval. Imported legacy quotes are not counted.",
    unit: "Quotes",
  },
  deals_created: {
    title: "Deals created report",
    description: "Deals created by this user with their current pipeline stages.",
    unit: "Deals",
  },
  bulk_emails_sent: {
    title: "Bulk Email Sent report",
    description:
      "Bulk emails (Emails > Send, Email selected) and Forecast campaign emails this user sent, one row per recipient.",
    unit: "Emails",
  },
  emails_sent: {
    title: "Email Sent report",
    description:
      "Individual emails this user sent successfully (Lead, Deal, Contact, Organization, quotes, invoices, demo confirmations, invitations). Bulk and campaign emails are counted separately.",
    unit: "Emails",
  },
  bulk_whatsapp_sent: {
    title: "Bulk WhatsApp Sent report",
    description:
      "WhatsApp > Send messages this user sent that WhatsApp accepted, one row per recipient, with their latest status. Failed, opted-out and test-mode messages are not counted.",
    unit: "WhatsApps",
  },
  whatsapp_sent: {
    title: "WhatsApp Sent report",
    description:
      "One-to-one WhatsApps this user sent from WhatsApp > Responses: free-text replies and approved templates. Bulk WhatsApps are counted separately.",
    unit: "WhatsApps",
  },
};

function ActivityMetricReportPage({ page }: { page: ReturnType<typeof useActivityPage> }) {
  const metric = page.activeReport!;
  const metadata = reportLabels[metric];
  const report = page.metricReport;
  const isRecordReport =
    metric === "quotes_created" || metric === "quotes_approved" || metric === "deals_created";
  const isEmailReport = metric === "emails_sent";
  const [notesLeadId, setNotesLeadId] = useState<string | null>(null);
  const navigate = useNavigate();
  // Quote rows open the quote preview; rows linked to a lead open its notes.
  const openRow = (row: { id: string; recordType: string; leadId?: string }) => {
    if (row.recordType === "quote") void navigate({ to: "/quotes", search: { quote: row.id } });
    else if (row.leadId) setNotesLeadId(row.leadId);
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={page.closeReport}
              aria-label="Back to Activity dashboard"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{metadata.title}</h1>
              <p className="text-sm text-muted-foreground">{metadata.description}</p>
              {report ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge variant="secondary">{report.subject.fullName}</Badge>
                  <Badge variant="outline">
                    {report.range.dateFrom} to {report.range.dateTo}
                  </Badge>
                </div>
              ) : null}
            </div>
          </div>
          <Button variant="outline" onClick={page.closeReport}>
            Back to dashboard
          </Button>
        </div>

        {page.isMetricReportLoading || !report ? (
          <div className="grid gap-4 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Card key={index} className="p-5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="mt-3 h-9 w-20" />
              </Card>
            ))}
            <Card className="p-5 md:col-span-3">
              <Skeleton className="h-72 w-full" />
            </Card>
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <ReportSummaryCard
                label={`Recorded ${metadata.unit}`}
                value={report.summary.recordedTotal}
              />
              {isEmailReport ? (
                <ReportSummaryCard label="Email types" value={report.summary.breakdown.length} />
              ) : isRecordReport ? (
                <ReportSummaryCard
                  label="Combined value"
                  value={formatZar(report.summary.totalValueZar ?? 0)}
                />
              ) : (
                <ReportSummaryCard
                  label="Identified activity"
                  value={report.summary.identifiedTotal}
                />
              )}
              {isRecordReport || isEmailReport ? (
                <ReportSummaryCard label="Records shown" value={report.summary.recordedTotal} />
              ) : (
                <ReportSummaryCard
                  label="Unspecified manual activity"
                  value={report.summary.unspecifiedTotal}
                />
              )}
            </div>

            {report.summary.breakdown.length ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">
                    {isEmailReport
                      ? "By email type"
                      : isRecordReport
                        ? "Current distribution"
                        : "Activity attribution"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {report.summary.breakdown.map((item) => (
                    <Badge key={item.name} variant="secondary" className="px-3 py-1.5">
                      {item.name}: {item.value}
                    </Badge>
                  ))}
                </CardContent>
              </Card>
            ) : null}

            {report.summary.identifiedOverage > 0 ? (
              <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                Linked record activity exceeds the saved daily total by{" "}
                {report.summary.identifiedOverage}. This can happen when a daily total is manually
                reduced after linked activity was recorded.
              </Card>
            ) : null}

            <Card className="overflow-hidden">
              <div className="border-b px-5 py-4">
                <h2 className="text-sm font-semibold">Report records</h2>
                <p className="text-xs text-muted-foreground">
                  Actual records for the selected user and reporting range.
                </p>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Destination / record</TableHead>
                      <TableHead>Details</TableHead>
                      <TableHead>Status / stage</TableHead>
                      <TableHead className="text-right">
                        {isRecordReport ? "Value" : metadata.unit}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.page.rows.length ? (
                      report.page.rows.map((row) => {
                        const isQuote = row.recordType === "quote";
                        const clickable = isQuote || Boolean(row.leadId);
                        return (
                          <TableRow
                            key={row.id}
                            className={clickable ? "cursor-pointer hover:bg-muted/50" : undefined}
                            tabIndex={clickable ? 0 : undefined}
                            title={
                              isQuote
                                ? "Open this quote"
                                : row.leadId
                                  ? "View this lead's notes"
                                  : undefined
                            }
                            onClick={clickable ? () => openRow(row) : undefined}
                            onKeyDown={
                              clickable
                                ? (event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                      event.preventDefault();
                                      openRow(row);
                                    }
                                  }
                                : undefined
                            }
                          >
                            <TableCell className="whitespace-nowrap">
                              {formatReportDate(row.occurredAt, row.activityDate)}
                            </TableCell>
                            <TableCell className="capitalize">{row.recordType === "whatsapp" ? "WhatsApp" : row.recordType}</TableCell>
                            <TableCell>
                              <div className="font-medium">{row.primaryLabel}</div>
                              <div className="text-xs text-muted-foreground">
                                {row.secondaryLabel}
                              </div>
                              {isQuote ? (
                                <Link
                                  to="/quotes"
                                  search={{ quote: row.id }}
                                  className="mt-0.5 flex items-center gap-1 text-xs text-primary hover:underline"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <FileText className="h-3 w-3" /> View quote
                                </Link>
                              ) : row.leadId ? (
                                <div className="mt-0.5 flex items-center gap-1 text-xs text-primary">
                                  <MessageSquareText className="h-3 w-3" /> View notes
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="max-w-sm text-sm text-muted-foreground">
                              {row.detail || "—"}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {row.stage ? <Badge>{row.stage}</Badge> : null}
                                {row.status ? <Badge variant="outline">{row.status}</Badge> : null}
                                {!row.stage && !row.status ? "—" : null}
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">
                              {row.valueZar === undefined ? row.count : formatZar(row.valueZar)}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    ) : (
                      <TableRow>
                        <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                          No records were found in this range.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex items-center justify-between border-t px-5 py-3">
                <span className="text-sm text-muted-foreground">Page {page.reportPageNumber}</span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page.reportPageNumber === 1}
                    onClick={page.showPreviousReportPage}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={report.page.isDone}
                    onClick={page.showNextReportPage}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          </>
        )}
      </div>
      <LeadNotesDialog leadId={notesLeadId} onClose={() => setNotesLeadId(null)} />
    </AppShell>
  );
}

function ReportSummaryCard({ label, value }: { label: string; value: number | string }) {
  return (
    <Card className="p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold">{value}</p>
    </Card>
  );
}

function AdminUserBar({
  isLoading,
  directory,
  selectedUserId,
  onSelectUser,
}: {
  isLoading: boolean;
  directory: ReturnType<typeof useActivityPage>["userDirectory"];
  selectedUserId: string | null;
  onSelectUser: (userId: string) => void;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Users</h2>
            <Badge>{directory?.totalUsers ?? 0} total</Badge>
          </div>
          {directory ? (
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge variant="outline" className={statusStyles.active}>
                {directory.statusCounts.active} active
              </Badge>
              <Badge variant="outline" className={statusStyles.invited}>
                {directory.statusCounts.invited} invited
              </Badge>
              <Badge variant="outline" className={statusStyles.disabled}>
                {directory.statusCounts.disabled} disabled
              </Badge>
            </div>
          ) : null}
        </div>

        {isLoading ? (
          <div className="flex gap-2 overflow-hidden">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-16 w-48 shrink-0" />
            ))}
          </div>
        ) : (
          <div
            className="flex gap-2 overflow-x-auto pb-1"
            aria-label="Select a user activity dashboard"
          >
            {directory?.users.map((user) => (
              <UserButton
                key={user.id}
                user={user}
                selected={selectedUserId === user.id}
                onClick={() => onSelectUser(user.id)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function UserButton({
  user,
  selected,
  onClick,
}: {
  user: ActivityUser;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex min-w-52 shrink-0 items-center gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-accent ${
        selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card"
      }`}
    >
      <Avatar className="h-9 w-9">
        <AvatarFallback>{user.initials}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{user.fullName}</span>
        <span className="block truncate text-xs text-muted-foreground">{user.profileLabel}</span>
      </span>
      <span
        className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${statusStyles[user.status]}`}
      >
        {user.status}
      </span>
    </button>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  detail,
  onClick,
}: {
  label: string;
  value: number | undefined;
  icon: ComponentType<{ className?: string }>;
  detail: string;
  onClick?: () => void;
}) {
  const content = (
    <div className="flex items-start justify-between gap-3 text-left">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {value === undefined ? (
          <Skeleton className="mt-3 h-8 w-20" />
        ) : (
          <p className="mt-2 text-3xl font-semibold">{value}</p>
        )}
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      </div>
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-4 w-4" />
      </div>
    </div>
  );

  return (
    <Card
      className={
        onClick ? "transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm" : ""
      }
    >
      {onClick ? (
        <button type="button" className="w-full p-5" onClick={onClick}>
          {content}
        </button>
      ) : (
        <div className="p-5">{content}</div>
      )}
    </Card>
  );
}

function DatePickerButton({
  label,
  value,
  maximum,
  onChange,
}: {
  label: string;
  value: string;
  maximum: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="min-w-32 justify-start gap-1.5 font-normal"
          >
            <CalendarDays className="h-3.5 w-3.5" /> {value}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <Calendar
            mode="single"
            selected={dateFromKey(value)}
            defaultMonth={dateFromKey(value)}
            disabled={{ after: dateFromKey(maximum) }}
            onSelect={(date) => {
              if (!date) return;
              const year = date.getFullYear();
              const month = String(date.getMonth() + 1).padStart(2, "0");
              const day = String(date.getDate()).padStart(2, "0");
              onChange(`${year}-${month}-${day}`);
            }}
            autoFocus
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function formatUpdatedAt(value: string) {
  return new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatReportDate(value: string, fallback: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : date.toLocaleString("en-ZA", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function formatZar(value: number) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 0,
  }).format(value);
}
