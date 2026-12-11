import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, ListTodo, Loader2, Lock, RefreshCw, Search, Send, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { RecipientFilters } from "@/features/emails/ui/recipient-filters";
import { api } from "../../../../convex/_generated/api";
import {
  EMAIL_RECIPIENT_PERIODS,
  type EmailRecipientPeriod,
  type EmailRecipientSort,
} from "../../../../convex/emailRecipients.lib";
import {
  formatWhatsAppNumber,
  MAX_WHATSAPP_RECIPIENTS,
  previewTemplateText,
  renderTemplateParams,
  templateParamSlots,
  validateParamMapping,
  WHATSAPP_FIELDS,
  type WhatsAppField,
  type WhatsAppRecipientModule,
} from "../../../../convex/whatsapp.lib";
import { useWhatsAppSend } from "./use-whatsapp-send";
import { useWhatsAppTemplates } from "./use-whatsapp-templates";
import { readableErrorMessage } from "@/lib/archive-error-toast";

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

/** A WhatsApp-style message bubble. */
export function WhatsAppBubble({ text }: { text: string }) {
  return (
    <div className="rounded-lg bg-[#e7f6e7] p-3 dark:bg-[#0b3d2e]">
      <div className="ml-auto max-w-[95%] whitespace-pre-wrap rounded-lg rounded-tr-none bg-white px-3 py-2 text-sm text-[#111b21] shadow-sm dark:bg-[#005c4b] dark:text-[#e9edef]">
        {text || "…"}
      </div>
    </div>
  );
}

function FollowUpTasks({ sendId, count, onDone }: { sendId: string; count: number; onDone: () => void }) {
  const create = useMutation(api.whatsappSends.createWhatsAppFollowUpTasks);
  const [dueDate, setDueDate] = useState(() => {
    const date = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  if (created) return <p className="text-sm text-muted-foreground">Follow-up tasks created.</p>;
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
      <div className="space-y-1">
        <Label htmlFor="wa-follow-up-due" className="text-xs">
          Follow-up task due
        </Label>
        <Input id="wa-follow-up-due" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="w-40" />
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="gap-1.5"
        disabled={busy || !dueDate}
        onClick={async () => {
          setBusy(true);
          try {
            const result = await create({ sendId: sendId as never, dueDate });
            setCreated(true);
            toast.success(result.alreadyCreated ? "Follow-up tasks already exist." : `${result.created} follow-up tasks created.`);
          } catch (error) {
            toast.error(readableErrorMessage(error, "Could not create the tasks."));
          } finally {
            setBusy(false);
          }
        }}
      >
        <ListTodo className="h-4 w-4" /> Create {count} follow-up task{count === 1 ? "" : "s"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Start a new message
      </Button>
    </div>
  );
}

/** WhatsApp > Send: pick recipients, choose an approved template, map its values, and send. */
export function WhatsAppSendPanel() {
  const send = useWhatsAppSend();
  const templates = useWhatsAppTemplates();
  const [busy, setBusy] = useState(false);
  // {{sender_name}} preview fallback: the company name from the Company Profile.
  const branding = useQuery(api.companyProfile.getDocumentBranding, {});
  const sendable = useMemo(() => (templates.templates ?? []).filter((template) => template.sendable), [templates.templates]);

  if (!send.modules.length) {
    return <Card className="p-6 text-sm text-muted-foreground">Your profile cannot message any module.</Card>;
  }

  const records = send.results?.records ?? [];
  const reachable = records.filter((record) => record.phone);
  const allVisibleSelected = reachable.length > 0 && reachable.every((record) => send.selected.has(record.id));
  const atCap = send.selected.size >= MAX_WHATSAPP_RECIPIENTS;
  const locked = busy || send.sendAttempted;
  const noun = send.moduleOption?.noun ?? "record";
  const slots = send.template ? templateParamSlots(send.template) : [];
  const mappingError = send.template ? validateParamMapping(send.template, send.mapping) : "Choose a template.";
  const preview = send.preview;
  const sample = preview && preview.recipients[0];
  const sampleText = send.template
    ? previewTemplateText(
        send.template,
        renderTemplateParams(send.mapping, {
          name: sample?.name ?? "Thandi Nkosi",
          company: sample?.company ?? "Sunrise Traders",
          senderName: preview?.senderName ?? "You",
          bookingLink: "https://crm.example.com/book/…",
          companyName: branding?.companyName ?? "",
        }),
      )
    : "";
  const recipientCount = preview?.recipients.length ?? 0;
  const progress = send.progress;
  const done = progress && progress.status !== "sending";
  const canSend =
    !locked && recipientCount > 0 && !mappingError && Boolean(preview?.account) && recipientCount <= MAX_WHATSAPP_RECIPIENTS;

  async function onSend() {
    setBusy(true);
    try {
      const result = await send.send();
      if (result.status === "sending") toast.success("Sending in the background. Progress shows below.");
    } catch (error) {
      toast.error(readableErrorMessage(error, "Could not send."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="min-w-0 gap-0 overflow-hidden p-0">
        <StepHeading step={1} title="Recipients">
          <Badge variant={send.selected.size ? "default" : "secondary"} className="gap-1">
            <Users className="h-3 w-3" />
            {send.selected.size} selected
            {send.selected.size && !locked ? (
              <button type="button" aria-label="Clear selection" className="ml-0.5" onClick={send.clearSelection}>
                <X className="h-3 w-3" />
              </button>
            ) : null}
          </Badge>
        </StepHeading>
        <div className="space-y-3 px-4 py-4 sm:px-6">
          {send.sendAttempted && !busy ? (
            <p className="flex items-center gap-2 rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Recipients are locked for this send. Start a new message to choose others.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <div className="space-y-1.5">
              <Label htmlFor="wa-module" className="text-xs">
                Message from
              </Label>
              <Select
                value={send.module ?? undefined}
                onValueChange={(value) => send.selectModule(value as WhatsAppRecipientModule)}
                disabled={locked}
              >
                <SelectTrigger id="wa-module" className="w-full">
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
              <Label htmlFor="wa-search" className="text-xs">
                Search
              </Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="wa-search"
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
              <Label htmlFor="wa-sort" className="text-xs">
                Sort / show
              </Label>
              <Select value={send.sort} onValueChange={(value) => send.setSort(value as EmailRecipientSort)} disabled={locked}>
                <SelectTrigger id="wa-sort" className="w-full">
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
              <Label htmlFor="wa-period" className="text-xs">
                When
              </Label>
              <Select
                value={send.sort === "name" ? "any" : send.period}
                onValueChange={(value) => send.setPeriod(value as EmailRecipientPeriod)}
                disabled={locked || send.sort === "name"}
              >
                <SelectTrigger id="wa-period" className="w-full">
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
          {send.module === "leads" || send.module === "deals" ? (
            <RecipientFilters module={send.module} filters={send.filters} onChange={send.setFilters} disabled={locked} />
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
                disabled={locked || !reachable.length || allVisibleSelected || atCap}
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
                  disabled={locked || send.selectingAll || atCap}
                  onClick={() => void send.selectAllMatching()}
                >
                  {send.selectingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Select all matching
                </Button>
              ) : null}
            </div>
          </div>
          {send.notice ? <p className="text-xs text-muted-foreground">{send.notice}</p> : null}
          <div className="max-h-[420px] overflow-y-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-background">
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">WhatsApp</TableHead>
                  <TableHead className="hidden lg:table-cell">Owner</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {send.results === undefined ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                      Loading {noun}s…
                    </TableCell>
                  </TableRow>
                ) : records.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No {noun}s match.
                    </TableCell>
                  </TableRow>
                ) : (
                  records.map((record) => {
                    const checked = send.selected.has(record.id);
                    const numberLabel = record.phone
                      ? formatWhatsAppNumber(record.phone)
                      : record.optedOut
                        ? "Opted out"
                        : "No number";
                    return (
                      <TableRow
                        key={record.id}
                        data-state={checked ? "selected" : undefined}
                        className={cn(!record.phone && "text-muted-foreground")}
                      >
                        <TableCell className="w-10 align-top">
                          <Checkbox
                            aria-label={`Select ${record.name}`}
                            checked={checked}
                            disabled={locked || !record.phone || (!checked && atCap)}
                            onCheckedChange={(value) => send.toggle(record, value === true)}
                          />
                        </TableCell>
                        <TableCell className="max-w-0 whitespace-normal">
                          <div className="truncate font-medium">{record.name || "Unnamed"}</div>
                          {record.company ? <div className="truncate text-xs text-muted-foreground">{record.company}</div> : null}
                          <div className="truncate text-xs text-muted-foreground md:hidden">{numberLabel}</div>
                        </TableCell>
                        <TableCell className="hidden max-w-0 md:table-cell">
                          {record.optedOut ? (
                            <Badge variant="outline" className="text-xs">Opted out</Badge>
                          ) : (
                            <span className={cn("block truncate text-xs", !record.phone && "italic")}>{numberLabel}</span>
                          )}
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">{record.ownerName ?? "—"}</TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {atCap ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              You can message at most {MAX_WHATSAPP_RECIPIENTS} people at a time (WhatsApp's daily limit for new numbers).
            </p>
          ) : null}
        </div>
      </Card>

      <Card className="min-w-0 gap-0 overflow-hidden p-0">
        <StepHeading step={2} title="Message">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5"
            disabled={templates.loading}
            onClick={() => void templates.refresh()}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", templates.loading && "animate-spin")} />
            Refresh templates
          </Button>
        </StepHeading>
        <div className="space-y-4 px-4 py-4 sm:px-6">
          <div className="space-y-1.5">
            <Label htmlFor="wa-template" className="text-xs">
              Approved template
            </Label>
            <Select
              value={send.template ? `${send.template.name}|${send.template.language}` : undefined}
              onValueChange={(value) =>
                send.chooseTemplate(sendable.find((template) => `${template.name}|${template.language}` === value) ?? null)
              }
              disabled={locked || !sendable.length}
            >
              <SelectTrigger id="wa-template" className="w-full">
                <SelectValue
                  placeholder={
                    templates.templates === undefined
                      ? "Loading templates…"
                      : sendable.length
                        ? "Choose a template"
                        : "No approved templates yet"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {sendable.map((template) => (
                  <SelectItem key={`${template.name}|${template.language}`} value={`${template.name}|${template.language}`}>
                    {template.name} · {template.language}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {templates.error ? <p className="text-xs text-destructive">{templates.error}</p> : null}
            <p className="text-xs text-muted-foreground">
              WhatsApp only allows Meta-approved templates for follow-ups. Create them in Zernio; they appear here once approved.
            </p>
          </div>

          {slots.length ? (
            <div className="space-y-2">
              <Label className="text-xs">Fill in the template</Label>
              {slots.map((slot, position) => {
                const item = send.mapping[position] ?? { field: "custom" as WhatsAppField };
                return (
                  <div key={`${slot.section}-${slot.index}`} className="grid gap-2 sm:grid-cols-[110px_180px_minmax(0,1fr)] sm:items-center">
                    <span className="text-sm font-medium">{slot.label}</span>
                    <Select
                      value={item.field}
                      disabled={locked}
                      onValueChange={(value) =>
                        send.setMapping(
                          send.mapping.map((current, index) =>
                            index === position ? { field: value as WhatsAppField, customValue: current.customValue } : current,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {WHATSAPP_FIELDS.map((field) => (
                          <SelectItem key={field.value} value={field.value}>
                            {field.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {item.field === "custom" ? (
                      <Input
                        value={item.customValue ?? ""}
                        placeholder="Text for every recipient"
                        disabled={locked}
                        onChange={(event) =>
                          send.setMapping(
                            send.mapping.map((current, index) =>
                              index === position ? { ...current, customValue: event.target.value } : current,
                            ),
                          )
                        }
                      />
                    ) : (
                      <span className="hidden sm:block" />
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {send.template ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Preview{sample ? ` for ${sample.name || formatWhatsAppNumber(sample.phone)}` : ""}</Label>
              <WhatsAppBubble text={sampleText} />
            </div>
          ) : null}

          <div className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
            {preview === undefined ? (
              <span className="text-muted-foreground">Checking recipients…</span>
            ) : (
              <>
                <div>
                  <span className="font-semibold">{recipientCount}</span> recipient{recipientCount === 1 ? "" : "s"}
                  {preview?.account ? (
                    <span className="text-muted-foreground"> · from {preview.account.phoneNumber ?? preview.account.label}</span>
                  ) : null}
                </div>
                {preview?.missing.length ? (
                  <div className="text-xs text-muted-foreground">{preview.missing.length} skipped: no WhatsApp number.</div>
                ) : null}
                {preview?.optedOut.length ? (
                  <div className="text-xs text-muted-foreground">{preview.optedOut.length} skipped: opted out.</div>
                ) : null}
              </>
            )}
          </div>

          {progress ? (
            <div className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                {done ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Loader2 className="h-4 w-4 animate-spin" />}
                {done
                  ? `${progress.sentCount} sent${progress.failedCount ? `, ${progress.failedCount} not sent` : ""}`
                  : `Sending… ${progress.sentCount + progress.failedCount} of ${progress.recipientCount}`}
              </div>
              <Progress
                value={progress.recipientCount ? ((progress.sentCount + progress.failedCount) / progress.recipientCount) * 100 : 0}
              />
              {send.stalled ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    Sending was interrupted. Resume to send the rest; nobody gets the message twice.
                  </span>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void onSend()}>
                    Resume sending
                  </Button>
                </div>
              ) : null}
              {done && progress.failures.length ? (
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {progress.failures.map((failure) => (
                    <li key={failure.phone}>
                      <span className="font-medium text-foreground">{failure.name || formatWhatsAppNumber(failure.phone)}</span>: {failure.error}
                    </li>
                  ))}
                </ul>
              ) : null}
              {done ? (
                progress.sentCount > 0 && !progress.followUpTasksCreated ? (
                  <FollowUpTasks sendId={progress.sendId} count={progress.sentCount} onDone={send.reset} />
                ) : (
                  <Button size="sm" variant="ghost" onClick={send.reset}>
                    Start a new message
                  </Button>
                )
              ) : null}
            </div>
          ) : null}

          {!progress ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {mappingError && send.template ? <span className="mr-auto text-xs text-destructive">{mappingError}</span> : null}
              <Button type="button" className="gap-1.5" disabled={!canSend} onClick={() => void onSend()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send to {recipientCount} on WhatsApp
              </Button>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
