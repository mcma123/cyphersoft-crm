import { Download, Loader2, Search } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { emailLogTableStatus, type EmailLogTab, type EmailReportFilters } from "../application/email-report-filters";
import type { EmailLogExportFormat } from "../infrastructure/export-email-log";
import { EmailLogDetailSheet } from "./email-log-detail-sheet";
import { EmailLogRecordLinkView, EmailStatusBadge, formatEmailDateTime } from "./email-log-cells";
import { useEmailLog, useEmailLogExport, type EmailLogRow } from "./use-email-reports";
import { readableErrorMessage } from "@/lib/archive-error-toast";

type Props = {
  filters: EmailReportFilters;
  onTabChange: (tab: EmailLogTab) => void;
  rangeError: string | null;
};

/** Every attempted email (successes and failures) for the report filters, newest first. */
export function EmailLogTable({ filters, onTabChange, rangeError }: Props) {
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput, 300);
  const [selected, setSelected] = useState<EmailLogRow | null>(null);
  const [exporting, setExporting] = useState<EmailLogExportFormat | null>(null);
  const log = useEmailLog(filters, search);
  const exportLog = useEmailLogExport(filters, search);
  const tableStatus = emailLogTableStatus(filters);
  const tabValue: EmailLogTab = tableStatus ?? "all";

  const runExport = async (format: EmailLogExportFormat) => {
    setExporting(format);
    try {
      const result = await exportLog(format);
      toast.success(
        result.truncated
          ? `Exported the newest ${result.count.toLocaleString()} emails (limit ${result.limit.toLocaleString()}). Narrow the filters to export the rest.`
          : `Exported ${result.count.toLocaleString()} email${result.count === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      toast.error(readableErrorMessage(error, "The export failed."));
    } finally {
      setExporting(null);
    }
  };

  const isFirstLoad = !rangeError && log.status === "LoadingFirstPage";

  return (
    <Card>
      <CardHeader className="gap-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-sm">Email log</CardTitle>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5" disabled={Boolean(rangeError) || exporting !== null}>
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void runExport("csv")}>Download CSV</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void runExport("xlsx")}>Download Excel (.xlsx)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={tabValue} onValueChange={(value) => onTabChange(value as EmailLogTab)}>
            <TabsList>
              <TabsTrigger value="all" disabled={filters.status !== null}>
                All
              </TabsTrigger>
              <TabsTrigger value="sent" disabled={filters.status === "failed"}>
                Sent
              </TabsTrigger>
              <TabsTrigger value="failed" disabled={filters.status === "sent"}>
                Failed
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search recipient, subject, sender, record"
              className="h-9 pl-8"
              maxLength={100}
              aria-label="Search emails"
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-0 pb-4 sm:px-6">
        <TooltipProvider delayDuration={150}>
          <div className="overflow-x-auto sm:rounded-md sm:border">
            <Table className="min-w-[1080px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[160px]">Date & time</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Sender</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Linked record</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Failure reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isFirstLoad
                  ? Array.from({ length: 6 }, (_, index) => (
                      <TableRow key={index}>
                        <TableCell colSpan={8}>
                          <Skeleton className="h-6 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : log.results.map((row) => (
                      <TableRow
                        key={row.id}
                        tabIndex={0}
                        className="cursor-pointer"
                        onClick={() => setSelected(row)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setSelected(row);
                          }
                        }}
                      >
                        <TableCell className="whitespace-nowrap text-xs tabular-nums">{formatEmailDateTime(row.attemptedAt)}</TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="whitespace-nowrap font-normal">
                            {row.kindLabel}
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-[160px] truncate" title={row.senderEmail}>
                          {row.senderName}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          {row.recipientName ? <div className="truncate">{row.recipientName}</div> : null}
                          <div className="truncate text-xs text-muted-foreground">{row.recipientEmail}</div>
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate" title={row.subject ?? undefined}>
                          {row.subject ?? <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate">
                          {row.targetLabel || row.targetId ? (
                            <EmailLogRecordLinkView row={row} />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <EmailStatusBadge status={row.status} />
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          {row.status === "failed" ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="block truncate text-destructive">{row.errorLabel ?? "Other error"}</span>
                              </TooltipTrigger>
                              <TooltipContent className="max-w-sm whitespace-pre-wrap">
                                {row.errorMessage ?? "No error message was recorded."}
                                {row.errorCode || row.errorStatus ? (
                                  <span className="mt-1 block opacity-80">
                                    {[row.errorCode, row.errorStatus ? `HTTP ${row.errorStatus}` : null].filter(Boolean).join(" · ")}
                                  </span>
                                ) : null}
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                {!isFirstLoad && log.results.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                      {rangeError
                        ? "Fix the date range to see emails."
                        : log.status === "CanLoadMore"
                          ? "No matches in the most recent emails yet. Load more to keep searching."
                          : "No emails match these filters."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </TooltipProvider>
        <div className="mt-3 flex items-center justify-between gap-3 px-4 text-xs text-muted-foreground sm:px-0">
          <span>
            {log.results.length.toLocaleString()} email{log.results.length === 1 ? "" : "s"} shown
          </span>
          {log.status === "CanLoadMore" || log.status === "LoadingMore" ? (
            <Button variant="outline" size="sm" disabled={log.status === "LoadingMore"} onClick={() => log.loadMore(50)}>
              {log.status === "LoadingMore" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Load more
            </Button>
          ) : null}
        </div>
      </CardContent>
      <EmailLogDetailSheet row={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </Card>
  );
}
