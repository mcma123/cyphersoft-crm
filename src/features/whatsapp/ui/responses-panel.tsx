import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { AlertCircle, ArrowLeft, Check, CheckCheck, Clock, ExternalLink, Loader2, Search, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  formatWhatsAppNumber,
  mediaLabel,
  previewTemplateText,
  renderTemplateParams,
  templateParamSlots,
  type WhatsAppParamMapping,
} from "../../../../convex/whatsapp.lib";
import { defaultMapping } from "./use-whatsapp-send";
import { useWhatsAppInbox, type InboxFilter } from "./use-whatsapp-inbox";
import { useWhatsAppTemplates, type WhatsAppTemplateOption } from "./use-whatsapp-templates";
import { readableErrorMessage } from "@/lib/archive-error-toast";

const RECORD_LINK: Record<string, (id: string) => string> = {
  lead: (id) => `/leads?lead=${id}`,
  deal: (id) => `/deals?deal=${id}`,
  contact: (id) => `/contacts?contact=${id}`,
  organization: (id) => `/organizations?organization=${id}`,
};

const errorText = (error: unknown) => readableErrorMessage(error, "Something went wrong. Please try again.");

function listTime(value: string, now: number) {
  const date = new Date(value);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  return sameDay
    ? date.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" });
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

function StatusTick({ status, error }: { status: string; error: string | null }) {
  if (status === "pending") return <Clock className="h-3 w-3" aria-label="Sending" />;
  if (status === "failed") return <AlertCircle className="h-3 w-3 text-red-500" aria-label={error ?? "Not sent"} />;
  if (status === "read") return <CheckCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Read" />;
  if (status === "delivered") return <CheckCheck className="h-3.5 w-3.5" aria-label="Delivered" />;
  return <Check className="h-3.5 w-3.5" aria-label="Sent" />;
}

/** WhatsApp > Responses: replies to the shared number, each salesperson seeing only their own chats. */
export function WhatsAppResponsesPanel() {
  const inbox = useWhatsAppInbox();
  const now = useNow();
  const list = inbox.list;
  const canManage = list?.canManage ?? false;
  const filters: Array<{ value: InboxFilter; label: string }> = canManage
    ? [
        { value: "mine", label: "Mine" },
        { value: "unread", label: "Unread" },
        { value: "unassigned", label: "Unassigned" },
        { value: "all", label: "Everyone" },
      ]
    : [
        { value: "mine", label: "All" },
        { value: "unread", label: "Unread" },
      ];

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        Replies to your WhatsApp follow-ups. Each chat belongs to the person who last messaged that number. Chats older than 7
        days are cleared automatically.
      </p>
      <Card className="grid h-[calc(100vh-260px)] min-h-[480px] grid-cols-1 gap-0 overflow-hidden p-0 md:grid-cols-[340px_minmax(0,1fr)]">
        {/* Chat list */}
        <div className={cn("flex min-h-0 flex-col border-r", inbox.openId && "hidden md:flex")}>
          <div className="space-y-2 border-b p-3">
            <div className="flex flex-wrap gap-1">
              {filters.map((option) => (
                <Button
                  key={option.value}
                  size="sm"
                  variant={inbox.filter === option.value ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => inbox.setFilter(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            {canManage && inbox.filter === "all" ? (
              <Select
                value={inbox.ownerUserId ?? "any"}
                onValueChange={(value) => inbox.setOwnerUserId(value === "any" ? null : (value as Id<"users">))}
              >
                <SelectTrigger className="h-8 w-full text-xs" aria-label="Salesperson">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Every salesperson</SelectItem>
                  {(inbox.users ?? []).map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={inbox.search}
                onChange={(event) => inbox.setSearch(event.target.value)}
                placeholder="Name, organization or number"
                className="h-8 pl-8 text-sm"
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list === undefined ? (
              <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            ) : list.threads.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                {inbox.filter === "unread" ? "No unread replies." : "No replies in the last 7 days."}
              </p>
            ) : (
              <ul className="divide-y">
                {list.threads.map((thread) => (
                  <li key={thread.id}>
                    <button
                      type="button"
                      onClick={() => inbox.open(thread.id)}
                      className={cn(
                        "flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-muted/60",
                        inbox.openId === thread.id && "bg-muted",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-sm", thread.unreadCount ? "font-semibold" : "font-medium")}>
                            {thread.displayName || formatWhatsAppNumber(thread.phone)}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 text-[11px]",
                              thread.unreadCount ? "font-semibold text-emerald-600" : "text-muted-foreground",
                            )}
                          >
                            {listTime(thread.lastMessageAt, now)}
                          </span>
                        </div>
                        {thread.company ? <div className="truncate text-xs text-muted-foreground">{thread.company}</div> : null}
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs text-muted-foreground">
                            {thread.lastDirection === "out" ? "You: " : ""}
                            {thread.lastPreview}
                          </span>
                          {thread.unreadCount ? (
                            <span className="shrink-0 rounded-full bg-emerald-600 px-1.5 text-[10px] font-semibold leading-4 text-white">
                              {thread.unreadCount}
                            </span>
                          ) : null}
                        </div>
                        {canManage && inbox.filter !== "mine" ? (
                          <div className="truncate text-[11px] text-muted-foreground">{thread.ownerName ?? "Unassigned"}</div>
                        ) : null}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Open chat */}
        <div className={cn("flex min-h-0 flex-col", !inbox.openId && "hidden md:flex")}>
          {!inbox.openId ? (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              Choose a chat to read and reply.
            </div>
          ) : inbox.thread === undefined ? (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">Loading chat…</div>
          ) : inbox.thread === null ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
              This chat is no longer available.
              <Button size="sm" variant="outline" onClick={() => inbox.open(null)}>
                Back to chats
              </Button>
            </div>
          ) : (
            <ChatView inbox={inbox} thread={inbox.thread} now={now} />
          )}
        </div>
      </Card>
    </div>
  );
}

type Inbox = ReturnType<typeof useWhatsAppInbox>;
type Thread = NonNullable<NonNullable<Inbox["thread"]>>;

function ChatView({ inbox, thread, now }: { inbox: Inbox; thread: Thread; now: number }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastId = thread.messages.at(-1)?.id;
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [thread.id, lastId]);

  const windowOpen = Boolean(thread.windowEndsAt && Date.parse(thread.windowEndsAt) > now);
  const recordHref = thread.targetType && thread.targetId ? RECORD_LINK[thread.targetType]?.(thread.targetId) : null;

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button size="icon" variant="ghost" className="h-8 w-8 md:hidden" aria-label="Back to chats" onClick={() => inbox.open(null)}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{thread.displayName || formatWhatsAppNumber(thread.phone)}</div>
          <div className="truncate text-xs text-muted-foreground">
            {formatWhatsAppNumber(thread.phone)}
            {thread.company ? ` · ${thread.company}` : ""}
            {thread.canReassign ? ` · ${thread.ownerName ?? "Unassigned"}` : ""}
          </div>
        </div>
        {thread.canReassign ? (
          <Select
            value={thread.ownerUserId ?? undefined}
            onValueChange={(value) =>
              void inbox
                .reassign(value as Id<"users">)
                .then((result) => result && toast.success(`Chat handed to ${result.ownerName}.`))
                .catch((error) => toast.error(errorText(error)))
            }
          >
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Assign chat to">
              <SelectValue placeholder="Assign to…" />
            </SelectTrigger>
            <SelectContent>
              {(inbox.users ?? []).map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  {user.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {recordHref ? (
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
            <a href={recordHref}>
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Open {thread.targetType}</span>
            </a>
          </Button>
        ) : null}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-[#efeae2] px-3 py-3 dark:bg-[#0b141a]">
        {thread.hasMore ? (
          <p className="pb-1 text-center text-[11px] text-muted-foreground">Showing the latest 100 messages.</p>
        ) : null}
        {thread.messages.map((message) => {
          const out = message.direction === "out";
          return (
            <div key={message.id} className={cn("flex", out ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[80%] rounded-lg px-3 py-1.5 text-sm shadow-sm",
                  out
                    ? "rounded-tr-none bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]"
                    : "rounded-tl-none bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]",
                )}
              >
                {message.mediaType ? (
                  message.mediaUrl ? (
                    <a href={message.mediaUrl} target="_blank" rel="noreferrer" className="block text-xs underline">
                      {mediaLabel(message.mediaType)} – open
                    </a>
                  ) : (
                    <div className="text-xs italic">{mediaLabel(message.mediaType)}</div>
                  )
                ) : null}
                {message.text ? <div className="whitespace-pre-wrap break-words">{message.text}</div> : null}
                <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-70">
                  {out && message.sentByName ? <span>{message.sentByName} ·</span> : null}
                  <span>{new Date(message.createdAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</span>
                  {out ? <StatusTick status={message.status} error={message.error} /> : null}
                </div>
                {out && message.status === "failed" && message.error ? (
                  <div className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">{message.error}</div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {thread.optedOut ? (
        <div className="border-t px-3 py-3 text-sm text-muted-foreground">This number opted out of WhatsApp messages.</div>
      ) : windowOpen ? (
        <ReplyComposer inbox={inbox} windowEndsAt={thread.windowEndsAt!} threadId={thread.id} />
      ) : (
        <TemplateComposer inbox={inbox} thread={thread} />
      )}
    </>
  );
}

function ReplyComposer({ inbox, windowEndsAt, threadId }: { inbox: Inbox; windowEndsAt: string; threadId: string }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => setText(""), [threadId]);

  async function send() {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setText("");
    try {
      await inbox.sendReply(value);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-1.5 border-t p-3">
      <div className="text-[11px] text-muted-foreground">
        You can reply freely until{" "}
        {new Date(windowEndsAt).toLocaleString("en-ZA", { weekday: "short", hour: "2-digit", minute: "2-digit" })}. After that,
        WhatsApp only allows an approved template.
      </div>
      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder="Type a reply (Enter to send, Shift+Enter for a new line)"
          rows={2}
          maxLength={4096}
          className="min-h-[44px] resize-none"
        />
        <Button size="icon" className="h-11 w-11 shrink-0" disabled={!text.trim() || sending} onClick={() => void send()} aria-label="Send reply">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}

function TemplateComposer({ inbox, thread }: { inbox: Inbox; thread: Thread }) {
  const { templates, ready } = useWhatsAppTemplates();
  const sendable = useMemo(() => (templates ?? []).filter((template) => template.sendable), [templates]);
  const [template, setTemplate] = useState<WhatsAppTemplateOption | null>(null);
  const [mapping, setMapping] = useState<WhatsAppParamMapping[]>([]);
  const [sending, setSending] = useState(false);
  const branding = useQuery(api.companyProfile.getDocumentBranding, {});
  const slots = template ? templateParamSlots(template) : [];
  const preview = template
    ? previewTemplateText(
        template,
        renderTemplateParams(mapping, {
          name: thread.displayName,
          company: thread.company,
          senderName: "you",
          bookingLink: "(booking link)",
          companyName: branding?.companyName ?? "",
        }),
      )
    : "";

  async function send() {
    if (!template || sending) return;
    setSending(true);
    try {
      await inbox.sendTemplate(template, mapping);
      setTemplate(null);
      setMapping([]);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-2 border-t p-3">
      <div className="text-xs text-muted-foreground">
        <Badge variant="outline" className="mr-1.5 text-[10px]">
          Window closed
        </Badge>
        It has been more than 24 hours since their last message, so WhatsApp only allows an approved template.
      </div>
      {!ready ? (
        <p className="text-xs text-muted-foreground">Connect a WhatsApp number in Settings to send templates.</p>
      ) : (
        <>
          <Select
            value={template ? `${template.name}|${template.language}` : undefined}
            onValueChange={(value) => {
              const next = sendable.find((item) => `${item.name}|${item.language}` === value) ?? null;
              setTemplate(next);
              setMapping(defaultMapping(next));
            }}
          >
            <SelectTrigger className="h-9 w-full text-sm" aria-label="Template">
              <SelectValue placeholder={templates === undefined ? "Loading templates…" : "Choose an approved template"} />
            </SelectTrigger>
            <SelectContent>
              {sendable.map((item) => (
                <SelectItem key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>
                  {item.name} · {item.language}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {slots.map((slot, position) =>
            mapping[position]?.field === "custom" ? (
              <div key={`${slot.section}-${slot.index}`} className="space-y-1">
                <Label className="text-xs">{slot.label}</Label>
                <Input
                  value={mapping[position].customValue ?? ""}
                  onChange={(event) =>
                    setMapping((current) =>
                      current.map((item, index) => (index === position ? { ...item, customValue: event.target.value } : item)),
                    )
                  }
                  className="h-8 text-sm"
                />
              </div>
            ) : null,
          )}
          {template ? (
            <div className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-xs">{preview}</div>
          ) : null}
          <Button size="sm" className="gap-1.5" disabled={!template || sending} onClick={() => void send()}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Send template
          </Button>
        </>
      )}
    </div>
  );
}
