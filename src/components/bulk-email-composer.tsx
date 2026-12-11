import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { AlertTriangle, BookmarkPlus, CheckCircle2, FileText, Loader2, Paperclip, Send, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { EmailBodyEditor, type EmailBodyEditorHandle } from "@/components/email-body-editor";
import { cn } from "@/lib/utils";
import { formatFileSize, type EmailAttachment } from "@/hooks/use-email-attachments";
import {
  BULK_EMAIL_VARIABLES,
  MAX_BULK_EMAIL_MESSAGE_LENGTH,
  MAX_EMAIL_ATTACHMENTS,
  usesBookingLink,
  validateEmailAttachmentSet,
} from "../../convex/bulkEmail.lib";
import { api } from "../../convex/_generated/api";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export type BulkEmailPreview = {
  senderEmail: string | null;
  maxRecipients: number;
  recipients: Array<{ email: string; name: string; company: string; sourceCount: number }>;
  missing: Array<{ sourceId: string; sourceLabel: string; reason: string }>;
  suppressed: Array<{ sourceId: string; sourceLabel: string; email: string; reason: string }>;
};

export type BulkEmailResult = {
  bulkEmailId?: string;
  /** "sending": a large batch is still going out in the background (see `liveResult`). */
  status?: "sending" | "sent" | "partially_sent" | "failed";
  pendingCount?: number;
  requestedCount: number;
  excludedCount: number;
  sentCount: number;
  failedCount: number;
  sentSourceIds: string[];
  failures: Array<{ email: string; error: string }>;
};

export type BulkEmailTemplateOption = {
  id: string;
  name: string;
  subject: string;
  body: string;
  bodyDocument?: string;
  shared: boolean;
};

export type BulkEmailSendValues = {
  subject: string;
  message: string;
  messageDocument?: string;
  attachmentIds: string[];
  templateId?: string;
};

export type BulkEmailComposerStage = "compose" | "result";

export const DEFAULT_BULK_EMAIL_SUBJECT = "Following up";
export const DEFAULT_BULK_EMAIL_MESSAGE = "Hi {{first_name}},\n\n\n\nKind regards\n{{sender_name}}";

const NO_TEMPLATE = "__none__";

export type BulkEmailComposerProps = {
  sourceNoun: string;
  preview: BulkEmailPreview | undefined;
  priceList: EmailAttachment | null;
  onUploadAttachment: (file: File) => Promise<EmailAttachment>;
  onDiscardAttachment: (attachmentId: string) => Promise<unknown>;
  onSend: (values: BulkEmailSendValues) => Promise<BulkEmailResult>;
  /** Extra actions on the result step once sending has finished; `done` runs the same handler as the done button. */
  renderResultActions?: (result: BulkEmailResult, done: () => void) => ReactNode;
  /** Live progress of the sent batch; replaces the value `onSend` returned while it matches that batch. */
  liveResult?: BulkEmailResult | null;
  /** Extra actions while a background send is still running (e.g. Resume after an interruption). */
  renderSendingActions?: (result: BulkEmailResult) => ReactNode;
  /** Result-step primary exit: closes a dialog, or starts a new email inline. */
  onDone: () => void;
  doneLabel?: string;
  /** Shows a Cancel button in the compose footer. */
  onCancel?: () => void;
  onBusyChange?: (busy: boolean) => void;
  onStageChange?: (stage: BulkEmailComposerStage) => void;
  /** Shows the Template picker above Subject when provided (an empty list still shows "No template"). */
  templates?: BulkEmailTemplateOption[];
  /** Template to preselect; applied once it appears in `templates`. */
  selectedTemplateId?: string | null;
  onTemplateChange?: (templateId: string | null) => void;
  /** Shows "Save as template"; the caller opens its own editor with the current draft. */
  onSaveAsTemplate?: (draft: { subject: string; body: string; bodyDocument?: string }) => void;
  layout?: "dialog" | "inline";
  /** Starting draft (defaults to the generic follow-up); a chosen template replaces it. */
  initialSubject?: string;
  initialMessage?: string;
  /** Label for the send button (defaults to "Send N emails"). */
  sendLabel?: string;
  /** Extra fields under the recipients (e.g. the one-to-one email's CC picker). */
  extraFields?: ReactNode;
};

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Presentation-only bulk email composer: recipient preview, optional template picker, subject,
 * message with merge fields, price list and file attachments, and the delivery result.
 * State resets when the component remounts; unsent uploads are discarded on unmount.
 * Its one server read: when the message uses {{booking_link}}, it checks the sender's Google booking
 * permission (bookingLinks.getMyBookingLinkReadiness) and blocks Send with a warning if it is missing.
 */
export function BulkEmailComposer({
  sourceNoun,
  preview,
  priceList,
  onUploadAttachment,
  onDiscardAttachment,
  onSend,
  renderResultActions,
  liveResult,
  renderSendingActions,
  onDone,
  doneLabel = "Close",
  onCancel,
  onBusyChange,
  onStageChange,
  templates,
  selectedTemplateId,
  onTemplateChange,
  onSaveAsTemplate,
  layout = "dialog",
  initialSubject = DEFAULT_BULK_EMAIL_SUBJECT,
  initialMessage = DEFAULT_BULK_EMAIL_MESSAGE,
  sendLabel,
  extraFields,
}: BulkEmailComposerProps) {
  const [subject, setSubject] = useState(initialSubject);
  const [message, setMessage] = useState(initialMessage);
  const [messageDocument, setMessageDocument] = useState<string | undefined>();
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [attachPriceList, setAttachPriceList] = useState(false);
  const [uploads, setUploads] = useState<EmailAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkEmailResult | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<EmailBodyEditorHandle>(null);
  const appliedTemplate = useRef<string | null>(null);
  const pending = useRef<{ uploads: EmailAttachment[]; sent: boolean }>({ uploads: [], sent: false });
  const discard = useRef(onDiscardAttachment);
  discard.current = onDiscardAttachment;

  pending.current = { uploads, sent: Boolean(result) };

  // Uploads that were never sent are removed when the composer goes away (dialog closed, page left, reset).
  useEffect(
    () => () => {
      if (pending.current.sent) return;
      for (const upload of pending.current.uploads) void discard.current(upload.id).catch(() => {});
    },
    [],
  );

  useEffect(() => onBusyChange?.(isSending), [isSending, onBusyChange]);
  useEffect(() => onStageChange?.(result ? "result" : "compose"), [result, onStageChange]);

  function applyTemplate(id: string | null) {
    appliedTemplate.current = id;
    setTemplateId(id);
    const template = id ? templates?.find((item) => item.id === id) : undefined;
    if (template) {
      setSubject(template.subject);
      setMessage(template.body);
      setMessageDocument(template.bodyDocument);
    }
  }

  // Preselect a template supplied by the caller (e.g. a deep link) once the list has loaded.
  useEffect(() => {
    if (!selectedTemplateId || selectedTemplateId === appliedTemplate.current) return;
    if (!templates?.some((template) => template.id === selectedTemplateId)) return;
    applyTemplate(selectedTemplateId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplateId, templates]);

  const attachments = [...(attachPriceList && priceList ? [priceList] : []), ...uploads];
  const attachmentError = validateEmailAttachmentSet(attachments);
  const recipientCount = preview?.recipients.length ?? 0;
  const excluded = [
    ...(preview?.missing ?? []).map((item) => ({ ...item, email: "" })),
    ...(preview?.suppressed ?? []),
  ];
  const tooMany = preview ? recipientCount > preview.maxRecipients : false;
  // {{booking_link}} needs the sender's Google Calendar with booking permission; without it the
  // server refuses the whole send, so say so here instead of after pressing Send.
  const needsBookingLink = usesBookingLink(subject, message, messageDocument);
  const bookingReadiness = useQuery(api.bookingLinks.getMyBookingLinkReadiness, needsBookingLink ? {} : "skip");
  const bookingLinkBlocked = needsBookingLink && bookingReadiness?.googleReady === false;
  const canSend =
    Boolean(preview?.senderEmail) &&
    recipientCount > 0 &&
    !tooMany &&
    !attachmentError &&
    !bookingLinkBlocked &&
    Boolean(message.trim()) && message.trim().length <= MAX_BULK_EMAIL_MESSAGE_LENGTH &&
    !isUploading &&
    !isSending;
  const pad = layout === "inline" ? "px-4 sm:px-6" : "px-6";

  function insertVariable(token: string) { messageInput.current?.insertToken(token); }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setIsUploading(true);
    try {
      for (const file of Array.from(files)) {
        const uploaded = await onUploadAttachment(file);
        setUploads((current) => [...current, uploaded]);
      }
    } catch (uploadError) {
      setError(readableErrorMessage(uploadError, "The file could not be uploaded."));
    } finally {
      setIsUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    setError(null);
    setIsSending(true);
    try {
      setResult(
        await onSend({
          subject,
          message,
          messageDocument,
          attachmentIds: attachments.map((item) => item.id),
          ...(templateId ? { templateId } : {}),
        }),
      );
    } catch (sendError) {
      setError(readableErrorMessage(sendError, "The emails could not be sent."));
    } finally {
      setIsSending(false);
    }
  }

  if (result) {
    const shown = liveResult && liveResult.bulkEmailId === result.bulkEmailId ? liveResult : result;
    const sending = shown.status === "sending";
    const total = shown.sentCount + shown.failedCount + (shown.pendingCount ?? 0);
    const done = shown.sentCount + shown.failedCount;
    return (
      <div className={cn("space-y-4 py-6", pad)}>
        {sending ? (
          <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <Loader2 className="h-4 w-4 animate-spin" />
              Sending… {done} of {total}
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Emails go out in batches of 100 in the background. You can leave this page; progress is saved.
            </p>
            {renderSendingActions?.(shown)}
          </div>
        ) : null}
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg border bg-emerald-50 p-3 dark:bg-emerald-950/30">
            <div className="text-2xl font-semibold text-emerald-700 dark:text-emerald-400">{shown.sentCount}</div>
            <div className="text-xs text-muted-foreground">Sent</div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-2xl font-semibold">{shown.failedCount}</div>
            <div className="text-xs text-muted-foreground">Failed</div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-2xl font-semibold">{shown.excludedCount}</div>
            <div className="text-xs text-muted-foreground">Skipped {sourceNoun}s</div>
          </div>
        </div>
        {shown.failures.length ? (
          <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs">
            {shown.failures.map((failure) => (
              <div key={failure.email}>
                <span className="font-medium">{failure.email}</span>: {failure.error}
              </div>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={onDone}>
            {doneLabel}
          </Button>
          {sending ? null : renderResultActions?.(shown, onDone)}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <div className={cn("space-y-5 py-6", pad)}>
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          {preview === undefined ? (
            <span className="text-muted-foreground">Resolving recipients…</span>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{plural(recipientCount, "recipient")}</Badge>
                {excluded.length ? (
                  <button
                    type="button"
                    className="text-xs text-amber-700 underline-offset-2 hover:underline"
                    onClick={() => setShowExcluded((value) => !value)}
                  >
                    {plural(excluded.length, sourceNoun)} skipped
                  </button>
                ) : null}
                <span className="text-xs text-muted-foreground">From {preview.senderEmail ?? "—"}</span>
              </div>
              {recipientCount ? (
                <div className="max-h-24 overflow-y-auto break-words text-xs text-muted-foreground">
                  {preview.recipients
                    .slice(0, 100)
                    .map((recipient) => (recipient.name ? `${recipient.name} <${recipient.email}>` : recipient.email))
                    .join(", ")}
                  {recipientCount > 100 ? ` and ${recipientCount - 100} more` : ""}
                </div>
              ) : null}
              {showExcluded ? (
                <div className="max-h-32 space-y-1 overflow-y-auto border-t pt-2 text-xs">
                  {excluded.map((item) => (
                    <div key={item.sourceId}>
                      <span className="font-medium">{item.sourceLabel}</span>
                      {item.email ? ` (${item.email})` : ""}: {item.reason}
                    </div>
                  ))}
                </div>
              ) : null}
              {!preview.senderEmail ? (
                <p className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Configure your personal email address in Emails &gt; Settings before sending.
                </p>
              ) : null}
              {tooMany ? (
                <p className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Send to at most {preview.maxRecipients} recipients at a time. Select fewer {sourceNoun}s.
                </p>
              ) : null}
            </>
          )}
        </div>

        {extraFields}

        {templates ? (
          <div className="space-y-2">
            <Label htmlFor="bulk-email-template">Template</Label>
            <Select
              value={templateId ?? NO_TEMPLATE}
              onValueChange={(value) => {
                const next = value === NO_TEMPLATE ? null : value;
                applyTemplate(next);
                onTemplateChange?.(next);
              }}
              disabled={isSending}
            >
              <SelectTrigger id="bulk-email-template">
                <SelectValue placeholder="No template" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_TEMPLATE}>No template</SelectItem>
                {templates.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}
                    {template.shared ? " (shared)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!templates.length ? (
              <p className="text-xs text-muted-foreground">No templates yet. Create one in Emails &gt; Templates.</p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="bulk-email-subject">Subject</Label>
          <Input
            id="bulk-email-subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={200}
            disabled={isSending}
          />
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="bulk-email-message">Message</Label>
            <div className="flex flex-wrap gap-1">
              {BULK_EMAIL_VARIABLES.map((variable) => (
                <button
                  key={variable.token}
                  type="button"
                  className="rounded border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                  onClick={() => insertVariable(variable.token)}
                  disabled={isSending}
                >
                  {variable.label}
                </button>
              ))}
            </div>
          </div>
          <EmailBodyEditor
            id="bulk-email-message"
            ref={messageInput}
            value={message}
            document={messageDocument}
            onChange={(text, document) => { setMessage(text); setMessageDocument(document); }}
            className="min-h-48 resize-y leading-relaxed"
            maxLength={MAX_BULK_EMAIL_MESSAGE_LENGTH}
            disabled={isSending}
          />
          <div className="flex items-center justify-between gap-2">
            {onSaveAsTemplate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                disabled={isSending}
                onClick={() => onSaveAsTemplate({ subject, body: message, bodyDocument: messageDocument })}
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save as template
              </Button>
            ) : (
              <span />
            )}
            <span className="text-xs tabular-nums text-muted-foreground">
              {message.length.toLocaleString("en-US")} / 5,000
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Attachments</Label>
          {priceList ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={attachPriceList}
                onCheckedChange={(checked) => setAttachPriceList(checked === true)}
                disabled={isSending}
              />
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                Attach price list ({priceList.name}, {formatFileSize(priceList.size)})
              </span>
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">
              No price list uploaded yet. Administrators and sales managers can add one in Emails &gt; Settings.
            </p>
          )}
          {uploads.map((upload) => (
            <div key={upload.id} className="flex items-center gap-2 text-sm">
              <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{upload.name}</span>
              <span className="text-xs text-muted-foreground">{formatFileSize(upload.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                disabled={isSending}
                onClick={() => {
                  setUploads((current) => current.filter((item) => item.id !== upload.id));
                  void onDiscardAttachment(upload.id).catch(() => {});
                }}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg"
            onChange={(event) => void handleFiles(event.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={isSending || isUploading || attachments.length >= MAX_EMAIL_ATTACHMENTS}
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip className="h-3.5 w-3.5" />
            {isUploading ? "Uploading…" : "Attach file"}
          </Button>
          {attachmentError ? <p className="text-xs text-destructive">{attachmentError}</p> : null}
        </div>

        {bookingLinkBlocked ? (
          <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Your message uses {"{{booking_link}}"}, which needs your Google Calendar connected with booking
              permission. Connect it in{" "}
              <Link to="/calendar" className="font-medium underline underline-offset-2">
                Calendar → Integrations
              </Link>
              , or remove the booking link to send now.
            </p>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <div
        className={cn(
          "flex flex-col-reverse gap-2 border-t bg-muted/30 py-4 sm:flex-row sm:justify-end",
          pad,
          layout === "inline" && "rounded-b-xl",
        )}
      >
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isSending}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" className="gap-2" disabled={!canSend}>
          {isSending ? <CheckCircle2 className="h-4 w-4 animate-pulse" /> : <Send className="h-4 w-4" />}
          {isSending ? "Sending…" : (sendLabel ?? `Send to ${plural(recipientCount, "recipient")}`)}
        </Button>
      </div>
    </form>
  );
}
