import { useCallback, useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { WhatsAppParamMapping } from "../../../../convex/whatsapp.lib";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { WhatsAppTemplateOption } from "./use-whatsapp-templates";

export type InboxFilter = "mine" | "unread" | "unassigned" | "all";
type ThreadId = Id<"crm_whatsapp_threads">;

/**
 * WhatsApp > Responses state. Everything is a reactive Convex query: the list holds summaries only
 * and the open chat its newest 100 messages, so nothing polls Zernio and only changes are pushed.
 */
export function useWhatsAppInbox() {
  const [filter, setFilter] = useState<InboxFilter>("mine");
  const [ownerUserId, setOwnerUserId] = useState<Id<"users"> | null>(null);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search, 300);
  const [openId, setOpenId] = useState<ThreadId | null>(null);

  const list = useQuery(api.whatsappInbox.listThreads, {
    filter,
    ...(ownerUserId && filter === "all" ? { ownerUserId } : {}),
    ...(debounced.trim() ? { search: debounced.trim() } : {}),
  });
  const thread = useQuery(api.whatsappInbox.getThread, openId ? { threadId: openId } : "skip");
  const users = useQuery(api.whatsappInbox.listAssignableUsers, list?.canManage ? {} : "skip");

  const markRead = useMutation(api.whatsappInbox.markThreadRead);
  const reassign = useMutation(api.whatsappInbox.reassignThread);
  const sendReplyAction = useAction(api.whatsappActions.sendChatReply);
  const sendTemplateAction = useAction(api.whatsappActions.sendChatTemplate);

  // Opening a chat (or a new message arriving while it is open) clears its unread count.
  const unread = thread?.unreadCount ?? 0;
  useEffect(() => {
    if (openId && unread > 0) void markRead({ threadId: openId }).catch(() => undefined);
  }, [openId, unread, markRead]);

  const sendReply = useCallback(
    (text: string) => {
      if (!openId) throw new Error("Open a chat first.");
      return sendReplyAction({ threadId: openId, text, clientKey: crypto.randomUUID() });
    },
    [openId, sendReplyAction],
  );

  const sendTemplate = useCallback(
    (template: WhatsAppTemplateOption, mapping: WhatsAppParamMapping[]) => {
      if (!openId) throw new Error("Open a chat first.");
      return sendTemplateAction({
        threadId: openId,
        clientKey: crypto.randomUUID(),
        templateName: template.name,
        templateLanguage: template.language,
        templateComponents: JSON.stringify(template.components),
        paramMapping: mapping,
      });
    },
    [openId, sendTemplateAction],
  );

  return {
    filter,
    setFilter: (next: InboxFilter) => {
      setFilter(next);
      if (next !== "all") setOwnerUserId(null);
    },
    ownerUserId,
    setOwnerUserId,
    search,
    setSearch,
    list,
    users,
    openId,
    open: setOpenId,
    thread,
    reassign: (owner: Id<"users">) => (openId ? reassign({ threadId: openId, ownerUserId: owner }) : Promise.resolve(null)),
    sendReply,
    sendTemplate,
  };
}
