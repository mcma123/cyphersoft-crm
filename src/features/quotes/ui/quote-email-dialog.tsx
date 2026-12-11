import { useEffect, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { AlertCircle, BookmarkPlus, FileText, Mail, Paperclip, Send, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { EmailBodyEditor, type EmailBodyEditorHandle } from "@/components/email-body-editor";
import { TemplateEditorSheet, type TemplateDraft } from "@/features/emails/ui/template-editor-sheet";
import { useBulkEmailTemplates } from "@/hooks/use-bulk-email-templates";
import { formatFileSize, useEmailAttachments, type EmailAttachment } from "@/hooks/use-email-attachments";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "../../../../convex/_generated/api";
import { TeamCcSelect } from "@/features/emails/ui/team-cc-select";
import {
  MAX_EMAIL_ATTACHMENTS,
  BULK_EMAIL_VARIABLES,
  personalVariablesIn,
  validateEmailAttachmentSet,
} from "../../../../convex/bulkEmail.lib";
import {
  MAX_DOCUMENT_EMAIL_RECIPIENTS,
  appendRecipientEmail,
  currentRecipientEntry,
  parseRecipientEmails,
  recipientListError,
} from "../../../../convex/quoteEmailRecipients.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export type DocumentEmailTarget = {
  kind: "quote" | "invoice";
  /** An unpaid invoice is a proforma invoice (titled so in the PDF and the email). */
  proforma?: boolean;
  id: string;
  number: string;
  organization: string;
  /** Prefills the To field (e.g. the opportunity contact's email). */
  recipient?: string;
};

function documentLabel(target: Pick<DocumentEmailTarget, "kind" | "proforma">) {
  if (target.kind === "quote") return "Quote";
  return target.proforma ? "Proforma Invoice" : "Invoice";
}

function defaultSubject(target: DocumentEmailTarget) {
  return `${documentLabel(target)} ${target.number} - ${target.organization}`;
}

function defaultMessage(target: DocumentEmailTarget) {
  const documentName = documentLabel(target).toLowerCase();
  return `Hello,\n\nPlease find attached ${documentName} ${target.number} for ${target.organization}.\n\nKind regards`;
}

const NO_TEMPLATE = "__none__";

function errorMessage(error: unknown) {
  return readableErrorMessage(error, "The email could not be sent.");
}

export function QuoteEmailDialog({
  target,
  open,
  onOpenChange,
}: {
  target: DocumentEmailTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sendDocumentEmail = useAction(api.quoteEmails.sendDocumentEmail);
  const [recipient, setRecipient] = useState("");
  // Team members to copy (user ids; the server resolves their addresses).
  const [ccUserIds, setCcUserIds] = useState<string[]>([]);
  const [sourceDealId, setSourceDealId] = useState("none");
  const opportunity = useQuery(api.quotes.getEmailOpportunity,
    open && target?.kind === "quote" ? { quoteId: target.id as never } : "skip");
  const opportunities = useQuery(api.quotes.listOpportunityOptions,
    open && target?.kind === "quote" && opportunity?.sourceDealId === null ? {} : "skip");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [messageDocument, setMessageDocument] = useState<string | undefined>();
  const [isSending, setIsSending] = useState(false);
  const [search, setSearch] = useState("");
  const [showRecipients, setShowRecipients] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const recipientInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<EmailBodyEditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Templates, variables, and attachments, as in Emails > Send. With {{first_name}}, {{name}}, or
  // {{booking_link}} the server sends each recipient their own copy.
  const templates = useBulkEmailTemplates(open);
  const attachmentStore = useEmailAttachments(open);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [saveDraft, setSaveDraft] = useState<TemplateDraft | null>(null);
  const [attachPriceList, setAttachPriceList] = useState(false);
  const [uploads, setUploads] = useState<EmailAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const unsent = useRef<EmailAttachment[]>([]);
  unsent.current = uploads;
  const discardAttachment = useRef(attachmentStore.discardAttachment);
  discardAttachment.current = attachmentStore.discardAttachment;
  const extraAttachments = [
    ...(attachPriceList && attachmentStore.priceList ? [attachmentStore.priceList] : []),
    ...uploads,
  ];
  const attachmentError = validateEmailAttachmentSet(extraAttachments);
  const personalVariables = personalVariablesIn(subject, message, messageDocument);
  const matches = useQuery(
    api.quotes.searchEmailRecipients,
    open && showRecipients && search ? { search } : "skip",
  );
  const currentSearch = currentRecipientEntry(recipient).slice(0, 100);
  const parsedRecipients = parseRecipientEmails(recipient);
  const recipientError = recipientListError(parsedRecipients);
  // Sales users' quotes must be approved at the current revision before they can be emailed.
  const awaitingApproval = target?.kind === "quote" && opportunity?.approved === false;
  const results = search === currentSearch ? (matches ?? []) : [];
  const dropdownOpen = showRecipients && currentSearch.length > 0;
  const searching = search !== currentSearch || matches === undefined;

  useEffect(() => {
    setActiveIndex(-1);
    const timer = setTimeout(() => setSearch(currentSearch), 200);
    return () => clearTimeout(timer);
  }, [currentSearch]);

  function selectRecipient(email: string) {
    setRecipient((current) => appendRecipientEmail(current, email));
    setActiveIndex(-1);
    recipientInput.current?.focus();
    // Focusing the input can trigger onFocus; keep the selected list closed.
    setShowRecipients(false);
  }

  useEffect(() => {
    if (!target || !open) {
      return;
    }
    setRecipient(target.recipient?.trim() ? appendRecipientEmail("", target.recipient.trim()) : "");
    setSourceDealId("none");
    setSearch("");
    setShowRecipients(false);
    setActiveIndex(-1);
    setSubject(defaultSubject(target));
    setMessage(defaultMessage(target));
    setMessageDocument(undefined);
    setTemplateId(null);
    setCcUserIds([]);
    setAttachPriceList(false);
    setUploads([]);
  }, [open, target]);

  // Prefill To with the email linked to the quote or invoice (its deal or lead) once per opening, only while
  // the field is still empty so a typed or cleared value is never replaced.
  const linkedRecipientApplied = useRef(false);
  useEffect(() => {
    linkedRecipientApplied.current = false;
  }, [open, target]);
  const invoiceRecipient = useQuery(api.quotes.getInvoiceEmailRecipient,
    open && target?.kind === "invoice" ? { invoiceId: target.id as never } : "skip");
  const linkedRecipientEmail = !open || !target ? undefined
    : target.kind === "quote" ? opportunity?.recipientEmail : invoiceRecipient?.recipientEmail;
  useEffect(() => {
    if (!linkedRecipientEmail || linkedRecipientApplied.current) return;
    linkedRecipientApplied.current = true;
    setRecipient((current) => current.trim() ? current : appendRecipientEmail("", linkedRecipientEmail));
  }, [linkedRecipientEmail, open, target]);

  useEffect(() => {
    if (open) return;
    for (const upload of unsent.current) void discardAttachment.current(upload.id).catch(() => {});
    setUploads([]);
  }, [open]);

  function applyTemplate(id: string | null) {
    setTemplateId(id);
    const template = id ? templates?.find((item) => item.id === id) : undefined;
    if (!template) return;
    setSubject(template.subject);
    setMessage(template.body);
    setMessageDocument(template.bodyDocument);
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setIsUploading(true);
    try {
      for (const file of Array.from(files)) {
        const uploaded = await attachmentStore.uploadAttachment(file);
        setUploads((current) => [...current, uploaded]);
      }
    } catch (error) {
      toast.error("Attachment not added", { description: errorMessage(error) });
    } finally {
      setIsUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!target) {
      return;
    }
    if (recipientError) {
      toast.error(recipientError);
      recipientInput.current?.focus();
      return;
    }
    const recipientList = parsedRecipients.emails.join("; ");

    setIsSending(true);
    try {
      const result = await sendDocumentEmail({
        kind: target.kind,
        documentId: target.id,
        to: recipientList,
        subject,
        message,
        messageDocument,
        sourceDealId: target.kind === "quote" && !opportunity?.sourceDealId && sourceDealId !== "none" ? sourceDealId as never : undefined,
        attachmentIds: extraAttachments.map((item) => item.id) as never,
        ...(templateId ? { templateId: templateId as never } : {}),
        ...(ccUserIds.length ? { ccUserIds: ccUserIds as never } : {}),
      });
      // Sent attachments are kept with the email; don't discard them on close.
      unsent.current = [];
      setUploads([]);
      toast.success("Email sent", {
        description: `${result.filename} was sent to ${recipientList}.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Email failed", {
        description: errorMessage(error),
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !isSending && onOpenChange(nextOpen)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-0 sm:max-w-[620px]">
        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="border-b bg-[linear-gradient(135deg,#fff1f2_0%,#ffffff_60%,#f8fafc_100%)] px-6 py-5">
            <DialogHeader>
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                <Mail className="h-5 w-5" />
              </div>
              <DialogTitle>
                Send {target ? documentLabel(target).toLowerCase() : "quote"}
              </DialogTitle>
              <DialogDescription>
                Compose the email and send the PDF directly from the CRM.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="space-y-5 px-6 py-6">
            {awaitingApproval ? (
              <div role="alert" className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-medium">Waiting for approval</div>
                  <div>This quote can be emailed once a Sales Manager or Admin approves the current version. Submit it for review from the quote if you haven't yet.</div>
                </div>
              </div>
            ) : null}
            {target?.kind === "quote" && opportunity?.sourceDealId === null ? (
              <div className="space-y-2">
                <Label htmlFor="email-quote-opportunity">Opportunity</Label>
                <Select value={sourceDealId} onValueChange={setSourceDealId} disabled={isSending || opportunities === undefined}>
                  <SelectTrigger id="email-quote-opportunity"><SelectValue placeholder="Select opportunity" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No opportunity</SelectItem>
                    {(opportunities ?? []).map(deal => <SelectItem key={String(deal.id)} value={String(deal.id)}>{deal.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">Select a deal to update its Forecast products and value from this quote.</p>
              </div>
            ) : null}
            <div
              className="relative space-y-2"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setShowRecipients(false);
                }
              }}
            >
              <Label htmlFor="document-email-recipient">To</Label>
              <Input
                id="document-email-recipient"
                ref={recipientInput}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={dropdownOpen}
                aria-controls={dropdownOpen ? "document-email-recipient-options" : undefined}
                aria-activedescendant={dropdownOpen && activeIndex >= 0
                  ? `document-email-recipient-option-${activeIndex}` : undefined}
                autoComplete="off"
                value={recipient}
                onFocus={() => setShowRecipients(true)}
                onChange={(event) => {
                  setRecipient(event.target.value);
                  setShowRecipients(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && dropdownOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    setShowRecipients(false);
                    return;
                  }
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    setShowRecipients(true);
                    const selectable = results.map((result, index) => result.email ? index : -1).filter(index => index >= 0);
                    if (!selectable.length) return;
                    const position = selectable.indexOf(activeIndex);
                    const next = event.key === "ArrowDown"
                      ? (position + 1) % selectable.length
                      : (position <= 0 ? selectable.length - 1 : position - 1);
                    setActiveIndex(selectable[next]);
                  }
                  if (event.key === "Enter" && dropdownOpen && activeIndex >= 0) {
                    event.preventDefault();
                    const email = results[activeIndex]?.email;
                    if (email) selectRecipient(email);
                  }
                }}
                placeholder="Search a lead, deal, company, or email; separate several with ;"
                required
                disabled={isSending}
              />
              <p className={`text-xs ${recipient.trim() && recipientError ? "text-destructive" : "text-muted-foreground"}`}>
                {recipient.trim() && recipientError
                  ? recipientError
                  : parsedRecipients.emails.length > 1
                    ? `Sending to ${parsedRecipients.emails.length} recipients.`
                    : `Add up to ${MAX_DOCUMENT_EMAIL_RECIPIENTS} addresses separated by ";" or ",".`}
              </p>
              {dropdownOpen ? (
                <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover p-1 shadow-lg">
                  {searching ? <div className="p-3 text-sm text-muted-foreground" role="status">Searching…</div> : null}
                  {!searching && !results.length ? (
                    <div className="p-3 text-sm text-muted-foreground" role="status">No matching leads or deals. You can type an email address.</div>
                  ) : null}
                  <div id="document-email-recipient-options" role="listbox" aria-label="Lead and deal recipients">
                    {results.map((result, index) => (
                      <button
                        key={`${result.kind}-${result.id}`}
                        id={`document-email-recipient-option-${index}`}
                        type="button"
                        role="option"
                        aria-selected={index === activeIndex}
                        disabled={!result.email || isSending}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(result.email ? index : -1)}
                        onClick={() => result.email && selectRecipient(result.email)}
                        className={`w-full rounded-sm px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-50 ${index === activeIndex ? "bg-accent" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{result.name}</span>
                          <span className="text-xs text-muted-foreground">{result.kind === "lead" ? "Lead" : "Deal"}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">{[result.company, result.contactName].filter(Boolean).join(" · ")}</div>
                        <div className="text-xs">{result.email ?? "No email address saved"}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <TeamCcSelect
              id="document-email-cc"
              value={ccUserIds}
              onChange={setCcUserIds}
              enabled={open}
              disabled={isSending}
            />

            {templates ? (
              <div className="space-y-2">
                <Label htmlFor="document-email-template">Template</Label>
                <Select
                  value={templateId ?? NO_TEMPLATE}
                  onValueChange={(value) => applyTemplate(value === NO_TEMPLATE ? null : value)}
                  disabled={isSending}
                >
                  <SelectTrigger id="document-email-template"><SelectValue placeholder="No template" /></SelectTrigger>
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
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="document-email-subject">Subject</Label>
              <Input
                id="document-email-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                maxLength={200}
                required
                disabled={isSending}
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="document-email-message">Message</Label>
                <div className="flex flex-wrap gap-1">
                  {BULK_EMAIL_VARIABLES.map((variable) => (
                    <button
                      key={variable.token}
                      type="button"
                      className="rounded border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
                      onClick={() => messageInput.current?.insertToken(variable.token)}
                      disabled={isSending}
                    >
                      {variable.label}
                    </button>
                  ))}
                </div>
              </div>
              <EmailBodyEditor
                id="document-email-message"
                ref={messageInput}
                value={message}
                document={messageDocument}
                onChange={(text, document) => { setMessage(text); setMessageDocument(document); }}
                className="min-h-40 resize-y leading-relaxed"
                maxLength={5000}
                disabled={isSending}
              />
              {personalVariables.length && parsedRecipients.emails.length > 1 ? (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Each recipient gets their own copy with their name filled in.
                </p>
              ) : null}
              {templates ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs"
                  disabled={isSending}
                  onClick={() => setSaveDraft({ name: "", subject, body: message, bodyDocument: messageDocument })}
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  Save as template
                </Button>
              ) : null}
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-primary/15 bg-accent p-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-sm">
                <Paperclip className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">
                  {target
                    ? `${documentLabel(target).toLowerCase().replace(/ /g, "-")}-${target.number.replace(/[^a-zA-Z0-9-_]+/g, "-")}.pdf`
                    : "document.pdf"}
                </div>
                <div className="text-xs text-muted-foreground">
                  PDF attachment generated securely when sent
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Other attachments</Label>
              {attachmentStore.priceList ? (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={attachPriceList}
                    onCheckedChange={(checked) => setAttachPriceList(checked === true)}
                    disabled={isSending}
                  />
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    Attach price list ({attachmentStore.priceList.name}, {formatFileSize(attachmentStore.priceList.size)})
                  </span>
                </label>
              ) : null}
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
                      void attachmentStore.discardAttachment(upload.id).catch(() => {});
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
                disabled={isSending || isUploading || extraAttachments.length >= MAX_EMAIL_ATTACHMENTS}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip className="h-3.5 w-3.5" />
                {isUploading ? "Uploading…" : "Attach file"}
              </Button>
              {attachmentError ? <p className="text-xs text-destructive">{attachmentError}</p> : null}
            </div>
          </div>

          <DialogFooter className="border-t bg-muted/30 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSending}
            >
              Cancel
            </Button>
            <Button type="submit" className="gap-2" disabled={isSending || isUploading || !target || Boolean(recipientError) || Boolean(attachmentError) || awaitingApproval || !message.trim() || message.trim().length > 5000}>
              <Send className="h-4 w-4" />
              {isSending ? "Sending..." : "Send PDF"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      {templates && saveDraft ? (
        <TemplateEditorSheet
          open
          onOpenChange={(next) => {
            if (!next) setSaveDraft(null);
          }}
          initial={saveDraft}
          onSaved={(savedId) => {
            setSaveDraft(null);
            setTemplateId(savedId);
          }}
        />
      ) : null}
    </Dialog>
  );
}
