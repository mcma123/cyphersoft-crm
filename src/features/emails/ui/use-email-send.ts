import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAction, useConvex, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { isBulkEmailStalled, MAX_LARGE_BULK_EMAIL_RECIPIENTS } from "../../../../convex/bulkEmail.lib";
import {
  MAX_RECIPIENT_SEARCH_LIMIT,
  recipientFiltersSupported,
  type EmailRecipientFilter,
  type EmailRecipientModule,
  type EmailRecipientPeriod,
  type EmailRecipientRecord,
  type EmailRecipientSort,
  recipientSortsFor,
} from "../../../../convex/emailRecipients.lib";
import type {
  BulkEmailPreview,
  BulkEmailResult,
  BulkEmailSendValues,
} from "@/components/bulk-email-composer";
import { useBulkEmailTemplates } from "@/hooks/use-bulk-email-templates";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useEmailAttachments } from "@/hooks/use-email-attachments";
import { useSession } from "@/lib/use-session";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export const RECIPIENT_MODULE_OPTIONS: Array<{
  value: EmailRecipientModule;
  label: string;
  noun: string;
  permission: { mod: "leads" | "deals" | "contacts" | "organizations" | "demos" | "quotes"; action: "edit" | "assign" };
}> = [
  { value: "leads", label: "Leads", noun: "lead", permission: { mod: "leads", action: "assign" } },
  { value: "deals", label: "Deals", noun: "deal", permission: { mod: "deals", action: "edit" } },
  { value: "contacts", label: "Contacts", noun: "contact", permission: { mod: "contacts", action: "edit" } },
  { value: "organizations", label: "Organizations", noun: "organization", permission: { mod: "organizations", action: "edit" } },
  { value: "demos", label: "Demos", noun: "demo", permission: { mod: "demos", action: "edit" } },
  { value: "quotes", label: "Quotes", noun: "quote", permission: { mod: "quotes", action: "edit" } },
];

/** Emails > Send may email up to 1,000 recipients; larger sends go out in background chunks. */
export const MAX_SELECTED_RECIPIENTS = MAX_LARGE_BULK_EMAIL_RECIPIENTS;

const newRequestKey = () => crypto.randomUUID();

/**
 * Emails > Send state: recipient search and selection for one module, the bulk preview, and the
 * send call. One request key per compose session keeps retries idempotent; `reset` starts a new one.
 */
export function useEmailSend() {
  const { can } = useSession();
  const modules = useMemo(
    () => RECIPIENT_MODULE_OPTIONS.filter((option) => can(option.permission.mod, option.permission.action)),
    [can],
  );
  const [chosenModule, setChosenModule] = useState<EmailRecipientModule | null>(null);
  const module = chosenModule && modules.some((option) => option.value === chosenModule)
    ? chosenModule
    : (modules[0]?.value ?? null);
  const moduleOption = modules.find((option) => option.value === module) ?? null;

  const [search, setSearch] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [sort, setSort] = useState<EmailRecipientSort>("name");
  const [period, setPeriod] = useState<EmailRecipientPeriod>("any");
  const [filters, setFilters] = useState<EmailRecipientFilter[]>([]);
  // A sort the module does not support (e.g. "reassigned" on Contacts) falls back to name.
  const sortOptions = useMemo(() => (module ? recipientSortsFor(module) : []), [module]);
  const effectiveSort: EmailRecipientSort = sortOptions.some((option) => option.value === sort) ? sort : "name";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const [selectAllNotice, setSelectAllNotice] = useState<string | null>(null);
  const [bulkEmailId, setBulkEmailId] = useState<Id<"crm_bulk_emails"> | null>(null);
  const lastSendValues = useRef<BulkEmailSendValues | null>(null);
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const [sessionKey, setSessionKey] = useState(0);
  const [sendAttempted, setSendAttempted] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 300);
  const convex = useConvex();

  // The same arguments drive the visible list and "Select all matching".
  const matchArgs = useMemo(
    () =>
      module
        ? {
            module,
            search: debouncedSearch.trim() || undefined,
            onlyMine,
            sort: effectiveSort,
            ...(effectiveSort === "name" ? {} : { period }),
            ...(recipientFiltersSupported(module) && filters.length ? { filters } : {}),
          }
        : null,
    [module, debouncedSearch, onlyMine, effectiveSort, period, filters],
  );
  const results = useQuery(
    api.emailRecipients.searchRecipients,
    matchArgs ? { ...matchArgs, limit: MAX_RECIPIENT_SEARCH_LIMIT } : "skip",
  );

  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const previewIds = useDebouncedValue(selectedIds, 300);
  const preview = useQuery(
    api.bulkEmails.previewBulkEmail,
    module && previewIds.length ? { module, ids: previewIds, allowLargeBatch: true } : "skip",
  ) as BulkEmailPreview | undefined;
  const previewIsCurrent = previewIds === selectedIds;

  const sender = useQuery(api.emailSenderSettings.getMyEmailSettings, {});
  const attachments = useEmailAttachments(true);
  const templates = useBulkEmailTemplates(true);
  const sendBulkEmail = useAction(api.bulkEmailActions.sendBulkEmail);

  // Live progress of a large send that continues in the background.
  const progress = useQuery(api.bulkEmails.getBulkEmailProgress, bulkEmailId ? { bulkEmailId } : "skip");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (progress?.status !== "sending") return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [progress?.status]);
  const liveResult: BulkEmailResult | null = progress
    ? {
        bulkEmailId: progress.bulkEmailId,
        status: progress.status,
        pendingCount: progress.pendingCount,
        requestedCount: progress.requestedCount,
        excludedCount: progress.excludedCount,
        sentCount: progress.sentCount,
        failedCount: progress.failedCount,
        sentSourceIds: progress.sentSourceIds,
        failures: progress.failures,
      }
    : null;
  const stalled = progress ? isBulkEmailStalled(progress.status, progress.continuingUntil ?? undefined, now) : false;

  const selectModule = useCallback((next: EmailRecipientModule) => {
    setChosenModule(next);
    setSelected(new Set());
    setSearch("");
    setFilters([]);
    setSelectAllNotice(null);
  }, []);

  const toggle = useCallback((record: EmailRecipientRecord, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        if (next.size >= MAX_SELECTED_RECIPIENTS || !record.email) return current;
        next.add(record.id);
      } else {
        next.delete(record.id);
      }
      return next;
    });
  }, []);

  /** Adds every emailable visible result, up to the selection cap. */
  const selectAllVisible = useCallback(() => {
    setSelected((current) => {
      const next = new Set(current);
      for (const record of results?.records ?? []) {
        if (next.size >= MAX_SELECTED_RECIPIENTS) break;
        if (record.email) next.add(record.id);
      }
      return next;
    });
  }, [results]);

  /** Adds every match that has an address (not only the visible 100), up to the selection cap. */
  const selectAllMatching = useCallback(async () => {
    if (!matchArgs) return;
    setSelectingAll(true);
    setSelectAllNotice(null);
    try {
      const matching = await convex.query(api.emailRecipients.listRecipientIds, matchArgs);
      if (matching.tooMany) {
        setSelectAllNotice(
          `${matching.total} match. Narrow the list to ${MAX_SELECTED_RECIPIENTS} or fewer to select them all.`,
        );
        return;
      }
      setSelected((current) => {
        const next = new Set(current);
        for (const id of matching.ids) {
          if (next.size >= MAX_SELECTED_RECIPIENTS) break;
          next.add(id);
        }
        return next;
      });
      if (matching.skipped) {
        setSelectAllNotice(`${matching.skipped} without an email address could not be selected.`);
      }
    } catch (error) {
      setSelectAllNotice(readableErrorMessage(error, "Could not select all matches."));
    } finally {
      setSelectingAll(false);
    }
  }, [convex, matchArgs]);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setSelectAllNotice(null);
  }, []);

  const send = useCallback(
    async (values: BulkEmailSendValues): Promise<BulkEmailResult> => {
      if (!module) throw new Error("Choose who to email first.");
      setSendAttempted(true);
      lastSendValues.current = values;
      const result = (await sendBulkEmail({
        module,
        requestKey,
        ids: selectedIds,
        subject: values.subject,
        message: values.message,
        messageDocument: values.messageDocument,
        attachmentIds: values.attachmentIds as Id<"crm_email_attachments">[],
        ...(values.templateId ? { templateId: values.templateId as Id<"crm_email_templates"> } : {}),
        allowLargeBatch: true,
      })) as BulkEmailResult;
      if (result.bulkEmailId) setBulkEmailId(result.bulkEmailId as Id<"crm_bulk_emails">);
      return result;
    },
    [module, requestKey, selectedIds, sendBulkEmail],
  );

  /** Continues an interrupted background send; the same request key never re-sends delivered emails. */
  const resume = useCallback(async () => {
    if (lastSendValues.current) await send(lastSendValues.current);
  }, [send]);

  /** Starts a fresh compose session (new request key, empty selection, fresh composer). */
  const reset = useCallback(() => {
    setSelected(new Set());
    setSearch("");
    setFilters([]);
    setSelectAllNotice(null);
    setBulkEmailId(null);
    lastSendValues.current = null;
    setRequestKey(newRequestKey());
    setSessionKey((key) => key + 1);
    setSendAttempted(false);
  }, []);

  return {
    modules,
    module,
    moduleOption,
    selectModule,
    search,
    setSearch,
    onlyMine,
    setOnlyMine,
    sort: effectiveSort,
    setSort,
    sortOptions,
    period,
    setPeriod,
    filters,
    setFilters,
    filtersSupported: module ? recipientFiltersSupported(module) : false,
    results,
    matchTotal: results?.total,
    isSearching: Boolean(module) && (results === undefined || search !== debouncedSearch),
    selected,
    selectedIds,
    toggle,
    selectAllVisible,
    selectAllMatching,
    selectingAll,
    selectAllNotice,
    clearSelection,
    preview: selectedIds.length && previewIsCurrent ? preview : selectedIds.length ? undefined : null,
    senderConfigured: sender === undefined ? null : sender.configured,
    senderEmail: sender?.configured ? sender.emailAddress : null,
    attachments,
    templates,
    send,
    liveResult,
    stalled,
    resume,
    sendAttempted,
    sessionKey,
    reset,
  };
}
