import { useCallback, useEffect, useMemo, useState } from "react";
import { useAction, useConvex, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_RECIPIENT_SEARCH_LIMIT,
  recipientFiltersSupported,
  recipientSortsFor,
  type EmailRecipientFilter,
  type EmailRecipientPeriod,
  type EmailRecipientSort,
} from "../../../../convex/emailRecipients.lib";
import {
  isWhatsAppSendStalled,
  MAX_WHATSAPP_RECIPIENTS,
  suggestedField,
  templateParamSlots,
  type WhatsAppParamMapping,
  type WhatsAppRecipientModule,
} from "../../../../convex/whatsapp.lib";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useSession } from "@/lib/use-session";
import type { WhatsAppTemplateOption } from "./use-whatsapp-templates";
import { readableErrorMessage } from "@/lib/archive-error-toast";

export const WHATSAPP_MODULE_OPTIONS: Array<{
  value: WhatsAppRecipientModule;
  label: string;
  noun: string;
  permission: { mod: "leads" | "deals" | "contacts" | "organizations"; action: "edit" | "assign" };
}> = [
  { value: "leads", label: "Leads", noun: "lead", permission: { mod: "leads", action: "assign" } },
  { value: "deals", label: "Deals", noun: "deal", permission: { mod: "deals", action: "edit" } },
  { value: "contacts", label: "Contacts", noun: "contact", permission: { mod: "contacts", action: "edit" } },
  { value: "organizations", label: "Organizations", noun: "organization", permission: { mod: "organizations", action: "edit" } },
];

export type WhatsAppRecipientRow = {
  id: string;
  name: string;
  company: string;
  phone: string | null;
  optedOut: boolean;
  ownerName: string | null;
  sortedAt?: string | null;
};

const newRequestKey = () => crypto.randomUUID();

/**
 * Default mapping for a template: a named placeholder takes its matching field ({{company}} -> organization);
 * otherwise {{1}} first name, {{2}} your name, URL buttons the booking link, the rest custom text.
 */
export function defaultMapping(template: WhatsAppTemplateOption | null): WhatsAppParamMapping[] {
  if (!template) return [];
  return templateParamSlots(template).map((slot, position): WhatsAppParamMapping => {
    const suggested = suggestedField(slot);
    if (suggested) return { field: suggested };
    return slot.section === "button"
      ? { field: "booking_link" }
      : position === 0
        ? { field: "first_name" }
        : position === 1
          ? { field: "sender_name" }
          : { field: "custom", customValue: "" };
  });
}

/** WhatsApp > Send state: recipients (same picker as Emails > Send), template, mapping, and the send. */
export function useWhatsAppSend() {
  const { can } = useSession();
  const modules = useMemo(
    () => WHATSAPP_MODULE_OPTIONS.filter((option) => can(option.permission.mod, option.permission.action)),
    [can],
  );
  const [chosenModule, setChosenModule] = useState<WhatsAppRecipientModule | null>(null);
  const module = chosenModule && modules.some((option) => option.value === chosenModule)
    ? chosenModule
    : (modules[0]?.value ?? null);
  const moduleOption = modules.find((option) => option.value === module) ?? null;

  const [search, setSearch] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [sort, setSort] = useState<EmailRecipientSort>("name");
  const [period, setPeriod] = useState<EmailRecipientPeriod>("any");
  const [filters, setFilters] = useState<EmailRecipientFilter[]>([]);
  const sortOptions = useMemo(() => (module ? recipientSortsFor(module) : []), [module]);
  const effectiveSort: EmailRecipientSort = sortOptions.some((option) => option.value === sort) ? sort : "name";
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [template, setTemplate] = useState<WhatsAppTemplateOption | null>(null);
  const [mapping, setMapping] = useState<WhatsAppParamMapping[]>([]);
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const [sendId, setSendId] = useState<Id<"crm_whatsapp_sends"> | null>(null);
  const [sendAttempted, setSendAttempted] = useState(false);
  const debouncedSearch = useDebouncedValue(search, 300);
  const convex = useConvex();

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
    api.whatsappSends.searchRecipients,
    matchArgs ? { ...matchArgs, limit: MAX_RECIPIENT_SEARCH_LIMIT } : "skip",
  );
  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const previewIds = useDebouncedValue(selectedIds, 300);
  const preview = useQuery(
    api.whatsappSends.previewWhatsAppSend,
    module && previewIds.length ? { module, ids: previewIds } : "skip",
  );
  const previewIsCurrent = previewIds === selectedIds;

  const sendBulk = useAction(api.whatsappActions.sendWhatsAppBulk);
  const progress = useQuery(api.whatsappSends.getWhatsAppSendProgress, sendId ? { sendId } : "skip");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (progress?.status !== "sending") return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [progress?.status]);
  const stalled = progress ? isWhatsAppSendStalled(progress, now) : false;

  const chooseTemplate = useCallback((next: WhatsAppTemplateOption | null) => {
    setTemplate(next);
    setMapping(defaultMapping(next));
  }, []);

  const selectModule = useCallback((next: WhatsAppRecipientModule) => {
    setChosenModule(next);
    setSelected(new Set());
    setSearch("");
    setFilters([]);
    setNotice(null);
  }, []);

  const toggle = useCallback((row: WhatsAppRecipientRow, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        if (next.size >= MAX_WHATSAPP_RECIPIENTS || !row.phone) return current;
        next.add(row.id);
      } else next.delete(row.id);
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of results?.records ?? []) {
        if (next.size >= MAX_WHATSAPP_RECIPIENTS) break;
        if (row.phone) next.add(row.id);
      }
      return next;
    });
  }, [results]);

  const selectAllMatching = useCallback(async () => {
    if (!matchArgs) return;
    setSelectingAll(true);
    setNotice(null);
    try {
      const matching = await convex.query(api.whatsappSends.listRecipientIds, matchArgs);
      if (matching.tooMany) {
        setNotice(`${matching.total} match. Narrow the list to select them all.`);
        return;
      }
      setSelected((current) => {
        const next = new Set(current);
        for (const id of matching.ids) {
          if (next.size >= MAX_WHATSAPP_RECIPIENTS) break;
          next.add(id);
        }
        return next;
      });
      const extra = matching.ids.length > MAX_WHATSAPP_RECIPIENTS ? ` Only the first ${MAX_WHATSAPP_RECIPIENTS} were selected.` : "";
      if (matching.skipped || extra) {
        setNotice(
          `${matching.skipped ? `${matching.skipped} without a WhatsApp number (or opted out) could not be selected.` : ""}${extra}`.trim(),
        );
      }
    } catch (error) {
      setNotice(readableErrorMessage(error, "Could not select all matches."));
    } finally {
      setSelectingAll(false);
    }
  }, [convex, matchArgs]);

  const send = useCallback(async () => {
    if (!module || !template) throw new Error("Choose recipients and a template first.");
    setSendAttempted(true);
    const result = await sendBulk({
      module,
      requestKey,
      ids: selectedIds,
      templateName: template.name,
      templateLanguage: template.language,
      templateComponents: JSON.stringify(template.components),
      paramMapping: mapping,
    });
    setSendId(result.sendId);
    return result;
  }, [mapping, module, requestKey, selectedIds, sendBulk, template]);

  const reset = useCallback(() => {
    setSelected(new Set());
    setSearch("");
    setFilters([]);
    setNotice(null);
    setSendId(null);
    setRequestKey(newRequestKey());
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
    results,
    matchTotal: results?.total,
    selected,
    selectedIds,
    toggle,
    selectAllVisible,
    selectAllMatching,
    selectingAll,
    notice,
    clearSelection: () => setSelected(new Set()),
    preview: selectedIds.length && previewIsCurrent ? preview : selectedIds.length ? undefined : null,
    template,
    chooseTemplate,
    mapping,
    setMapping,
    send,
    progress,
    stalled,
    sendAttempted,
    reset,
  };
}
