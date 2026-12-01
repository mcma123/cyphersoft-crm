import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Loader2, Lock, Search, Users, X } from "lucide-react";

import { BulkEmailComposer, type BulkEmailPreview } from "@/components/bulk-email-composer";
import { FollowUpTasksAction } from "@/components/record-bulk-email-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  EMAIL_RECIPIENT_PERIODS,
  type EmailRecipientModule,
  type EmailRecipientPeriod,
  type EmailRecipientSort,
} from "../../../../convex/emailRecipients.lib";

const SORT_COLUMN: Record<Exclude<EmailRecipientSort, "name">, string> = {
  added: "Added",
  uploaded: "Uploaded",
  reassigned: "Reassigned",
  updated: "Updated",
};

const SORT_HINTS: Record<Exclude<EmailRecipientSort, "name">, string> = {
  added: "Newest first, including records created by hand and by upload.",
  uploaded: "Only records created by a spreadsheet upload, newest upload first.",
  reassigned: "Only records whose owner changed, most recent change first. Turn on Only mine to see leads just given to you.",
  updated: "Most recently changed records first.",
};

function formatSortedAt(value: string | null | undefined) {
  if (!value) return "—";
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "—";
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 60) return minutes <= 1 ? "just now" : `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days <= 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(time).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}
import { ApprovedQuotesPanel } from "./approved-quotes-panel";
import { QuoteRecipientFilters, RecipientFilters } from "./recipient-filters";
import { TemplateEditorSheet, type TemplateDraft } from "./template-editor-sheet";
import { MAX_SELECTED_RECIPIENTS, useEmailSend } from "./use-email-send";

function StepHeading({ step, title, children }: { step: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-6">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {step}
        </span>
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      {children}
    </div>
  );
}

/** Emails > Send: pick recipients from one CRM module, then compose and send a bulk email. */
export function SendPanel({
  templateId,
  onTemplateChange,
}: {
  templateId?: string;
  onTemplateChange: (templateId: string | null) => void;
}) {
  const send = useEmailSend();
  const [busy, setBusy] = useState(false);
  const [saveDraft, setSaveDraft] = useState<Partial<TemplateDraft> | null>(null);
  const [resuming, setResuming] = useState(false);

  if (!send.modules.length) {
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        Your profile cannot send bulk email from any module.
      </Card>
    );
  }

  const records = send.results?.records ?? [];
  const emailable = records.filter((record) => record.email);
  const allVisibleSelected = emailable.length > 0 && emailable.every((record) => send.selected.has(record.id));
  const atCap = send.selected.size >= MAX_SELECTED_RECIPIENTS;
  const locked = busy || send.sendAttempted;
  const noun = send.moduleOption?.noun ?? "record";

  // With nothing selected yet the composer still renders, showing 0 recipients.
  const preview: BulkEmailPreview | undefined =
    send.preview === null
      ? { senderEmail: send.senderEmail, maxRecipients: MAX_SELECTED_RECIPIENTS, recipients: [], missing: [], suppressed: [] }
      : send.preview;

  function startNewEmail() {
    send.reset();
    onTemplateChange(null);
  }

  return (
    <div className="space-y-4">
      {send.senderConfigured === false ? (
        <div className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Set up your personal sender address before sending. Recipients see emails from that address.</span>
          </div>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link to="/emails" search={{ section: "settings" }}>
              Open Emails settings
            </Link>
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="min-w-0 gap-0 overflow-hidden p-0">
          <StepHeading step={1} title="Recipients">
            <Badge variant={send.selected.size ? "default" : "secondary"} className="gap-1">
              <Users className="h-3 w-3" />
              {send.selected.size} selected
              {send.selected.size && !locked ? (
                <button
                  type="button"
                  aria-label="Clear selection"
                  className="ml-0.5 rounded-sm opacity-80 hover:opacity-100"
                  onClick={send.clearSelection}
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </Badge>
          </StepHeading>

          <div className="space-y-3 px-4 py-4 sm:px-6">
            {send.sendAttempted && !busy ? (
              <p className="flex items-center gap-2 rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                Recipients are locked for this email. Start a new email to choose others.
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="email-send-module" className="text-xs">
                  Email from
                </Label>
                <Select
                  value={send.module ?? undefined}
                  onValueChange={(value) => send.selectModule(value as EmailRecipientModule)}
                  disabled={locked}
                >
                  <SelectTrigger id="email-send-module" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {send.modules.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email-send-search" className="text-xs">
                  Search
                </Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="email-send-search"
                    value={send.search}
                    onChange={(event) => send.setSearch(event.target.value)}
                    placeholder="Name, company, or email"
                    className="pl-8"
                    disabled={locked}
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="email-send-sort" className="text-xs">
                  Sort / show
                </Label>
                <Select
                  value={send.sort}
                  onValueChange={(value) => send.setSort(value as EmailRecipientSort)}
                  disabled={locked}
                >
                  <SelectTrigger id="email-send-sort" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {send.sortOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email-send-period" className="text-xs">
                  When
                </Label>
                <Select
                  value={send.sort === "name" ? "any" : send.period}
                  onValueChange={(value) => send.setPeriod(value as EmailRecipientPeriod)}
                  disabled={locked || send.sort === "name"}
                >
                  <SelectTrigger id="email-send-period" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMAIL_RECIPIENT_PERIODS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {send.sort !== "name" ? <p className="text-xs text-muted-foreground">{SORT_HINTS[send.sort]}</p> : null}

            {send.filtersSupported && (send.module === "leads" || send.module === "deals") ? (
              <RecipientFilters
                module={send.module}
                filters={send.filters}
                onChange={send.setFilters}
                disabled={locked}
              />
            ) : null}
            {send.module === "quotes" ? (
              <QuoteRecipientFilters filters={send.filters} onChange={send.setFilters} disabled={locked} />
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={send.onlyMine} onCheckedChange={send.setOnlyMine} disabled={locked} />
                  Only mine
                </label>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {send.matchTotal === undefined ? (
                    "Counting…"
                  ) : (
                    <>
                      <span className="font-semibold text-foreground">{send.matchTotal.toLocaleString()}</span>{" "}
                      {send.matchTotal === 1 ? noun : `${noun}s`} match
                      {send.results?.truncated ? ` · showing first ${records.length}` : ""}
                    </>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={locked || !emailable.length || allVisibleSelected || atCap}
                  onClick={send.selectAllVisible}
                >
                  Select visible
                </Button>
                {send.results?.truncated ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={
                      locked ||
                      send.selectingAll ||
                      atCap ||
                      (send.matchTotal ?? 0) > MAX_SELECTED_RECIPIENTS
                    }
                    title={
                      (send.matchTotal ?? 0) > MAX_SELECTED_RECIPIENTS
                        ? `Narrow the list to ${MAX_SELECTED_RECIPIENTS.toLocaleString()} or fewer to select them all.`
                        : undefined
                    }
                    onClick={() => void send.selectAllMatching()}
                  >
                    {send.selectingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Select all {send.matchTotal?.toLocaleString()} matching
                  </Button>
                ) : null}
              </div>
            </div>
            {send.selectAllNotice ? (
              <p className="text-xs text-muted-foreground">{send.selectAllNotice}</p>
            ) : null}

            <div className="max-h-[420px] overflow-y-auto rounded-md border">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-background">
                  <TableRow>
                    <TableHead className="w-10" />
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden md:table-cell">Email</TableHead>
                    <TableHead className="hidden lg:table-cell">Owner</TableHead>
                    {send.sort !== "name" ? <TableHead className="whitespace-nowrap">{SORT_COLUMN[send.sort]}</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {send.results === undefined ? (
                    <TableRow>
                      <TableCell colSpan={send.sort === "name" ? 4 : 5} className="py-8 text-center text-sm text-muted-foreground">
                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                        Loading {noun}s…
                      </TableCell>
                    </TableRow>
                  ) : records.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={send.sort === "name" ? 4 : 5} className="py-8 text-center text-sm text-muted-foreground">
                        No {noun}s match.
                      </TableCell>
                    </TableRow>
                  ) : (
                    records.map((record) => {
                      const checked = send.selected.has(record.id);
                      const disabled = locked || !record.email || (!checked && atCap);
                      return (
                        <TableRow
                          key={record.id}
                          data-state={checked ? "selected" : undefined}
                          className={cn(!record.email && "text-muted-foreground")}
                        >
                          <TableCell className="w-10 align-top">
                            <Checkbox
                              aria-label={`Select ${record.name}`}
                              checked={checked}
                              disabled={disabled}
                              onCheckedChange={(value) => send.toggle(record, value === true)}
                            />
                          </TableCell>
                          <TableCell className="max-w-0 whitespace-normal">
                            <div className="truncate font-medium">{record.name || "Unnamed"}</div>
                            {record.company ? (
                              <div className="truncate text-xs text-muted-foreground">{record.company}</div>
                            ) : null}
                            <div className="truncate text-xs text-muted-foreground md:hidden">
                              {record.email ?? "No email address"}
                            </div>
                          </TableCell>
                          <TableCell className="hidden max-w-0 md:table-cell">
                            <span className={cn("block truncate text-xs", !record.email && "italic")}>
                              {record.email ?? "No email address"}
                            </span>
                          </TableCell>
                          <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">
                            {record.ownerName ?? "—"}
                          </TableCell>
                          {send.sort !== "name" ? (
                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground" title={record.sortedAt ?? undefined}>
                              {formatSortedAt(record.sortedAt)}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            {send.results?.truncated ? (
              <p className="text-xs text-muted-foreground">
                Showing the first {records.length} {noun}s. Use Select all matching, or filter and search to narrow the list.
              </p>
            ) : null}
            {atCap ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                You can email at most {MAX_SELECTED_RECIPIENTS.toLocaleString()} {noun}s at a time.
              </p>
            ) : null}
          </div>
        </Card>

        <Card className="min-w-0 gap-0 overflow-hidden p-0">
          <StepHeading step={2} title="Compose" />
          <BulkEmailComposer
            key={send.sessionKey}
            layout="inline"
            sourceNoun={noun}
            preview={preview}
            priceList={send.attachments.priceList}
            onUploadAttachment={send.attachments.uploadAttachment}
            onDiscardAttachment={send.attachments.discardAttachment}
            onSend={send.send}
            onBusyChange={setBusy}
            templates={send.templates}
            selectedTemplateId={templateId ?? null}
            onTemplateChange={onTemplateChange}
            onSaveAsTemplate={(draft) => setSaveDraft({ name: "", subject: draft.subject, body: draft.body, bodyDocument: draft.bodyDocument })}
            onDone={startNewEmail}
            doneLabel="Start a new email"
            liveResult={send.liveResult}
            renderSendingActions={() =>
              send.stalled ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    Sending was interrupted. Resume to send the rest; nobody gets the email twice.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={resuming}
                    onClick={() => {
                      setResuming(true);
                      void send.resume().finally(() => setResuming(false));
                    }}
                  >
                    {resuming ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                    Resume sending
                  </Button>
                </div>
              ) : null
            }
            renderResultActions={(result, done) =>
              result.sentCount > 0 && result.bulkEmailId ? (
                <FollowUpTasksAction bulkEmailId={result.bulkEmailId} sentCount={result.sentCount} onDone={done} />
              ) : null
            }
          />
        </Card>
      </div>

      <ApprovedQuotesPanel />

      <TemplateEditorSheet
        open={saveDraft !== null}
        onOpenChange={(open) => {
          if (!open) setSaveDraft(null);
        }}
        initial={saveDraft ?? undefined}
        onSaved={(savedId) => {
          setSaveDraft(null);
          onTemplateChange(savedId);
        }}
      />
    </div>
  );
}
