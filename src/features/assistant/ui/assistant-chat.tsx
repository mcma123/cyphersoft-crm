import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { useUIMessages, type UIMessage } from "@convex-dev/agent/react";
import { useRouterState } from "@tanstack/react-router";
import { ArrowUp, CalendarDays, CalendarPlus, HelpCircle, ListTodo, Loader2, Sparkles, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";
import { ReplyText } from "./reply-text";
import { ToolPartCard, type ToolPartView } from "./tool-cards";

const MAX_PROMPT_LENGTH = 4000;

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** The lead open on screen (Leads page with ?lead=…), so "this lead" works. */
function useCurrentLeadId() {
  return useRouterState({
    select: (state) => {
      const search = state.location.search as Record<string, unknown>;
      return state.location.pathname === "/leads" && typeof search.lead === "string" ? search.lead : undefined;
    },
  });
}

type Suggestion = { icon: typeof Sparkles; title: string; detail: string; prompt: string };

function useSuggestions(): Suggestion[] {
  const { can } = useSession();
  return useMemo(() => {
    const list: Suggestion[] = [];
    if (can("calendar", "view")) {
      list.push({
        icon: CalendarDays,
        title: "What's on my calendar?",
        detail: "Meetings, demos and reminders this week",
        prompt: "What's on my calendar this week?",
      });
    }
    if (can("leads", "create")) {
      list.push({
        icon: UserPlus,
        title: "Create a lead",
        detail: "Add a new prospect with their details",
        prompt: "Create a lead for ",
      });
    }
    if (can("tasks", "create")) {
      list.push({
        icon: ListTodo,
        title: "Open a task",
        detail: "e.g. a follow-up call tomorrow at 10:00",
        prompt: "Open a follow-up task for tomorrow at 10:00 to ",
      });
    }
    if (can("calendar", "edit") && can("leads", "view")) {
      list.push({
        icon: CalendarPlus,
        title: "Schedule a Google Meet",
        detail: "Book a meeting with a lead",
        prompt: "Schedule a Google Meet at 12:30 tomorrow with ",
      });
    }
    list.push({
      icon: HelpCircle,
      title: "How do I…?",
      detail: "Get step-by-step help with the CRM",
      prompt: "How do I ",
    });
    return list;
  }, [can]);
}

function WelcomeScreen({ onPick, compact }: { onPick: (prompt: string) => void; compact?: boolean }) {
  const { session } = useSession();
  const suggestions = useSuggestions();
  const firstName = session?.name?.split(" ")[0];
  return (
    <div className={cn("flex flex-col items-center px-4 text-center", compact ? "py-6" : "py-10")}>
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-[oklch(0.62_0.12_182)] text-primary-foreground shadow-md">
        <Sparkles className="h-7 w-7" />
      </div>
      <h2 className="mt-4 text-lg font-semibold">
        {greeting()}
        {firstName ? `, ${firstName}` : ""}.
      </h2>
      <p className="text-sm text-muted-foreground">What are we doing today?</p>
      <div className="mt-5 w-full space-y-2">
        {suggestions.slice(0, compact ? 3 : 4).map((suggestion) => (
          <button
            key={suggestion.title}
            type="button"
            onClick={() => onPick(suggestion.prompt)}
            className="flex w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left transition hover:border-primary/40 hover:bg-primary/5"
          >
            <suggestion.icon className="h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{suggestion.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{suggestion.detail}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function isToolPart(part: UIMessage["parts"][number]): part is UIMessage["parts"][number] & ToolPartView {
  return typeof part.type === "string" && part.type.startsWith("tool-");
}

function MessageBubble({
  message,
  onRespond,
}: {
  message: UIMessage;
  onRespond: (approvalId: string, approved: boolean) => Promise<void>;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm text-primary-foreground">
          {message.text}
        </div>
      </div>
    );
  }
  if (message.role !== "assistant") return null;
  const busy = (message.status === "streaming" || message.status === "pending") && !message.text;
  return (
    <div className="flex gap-2.5">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Sparkles className="h-3.5 w-3.5" />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {message.parts.map((part, index) => {
          if (part.type === "text") {
            return part.text.trim() ? <ReplyText key={index} text={part.text} /> : null;
          }
          if (isToolPart(part)) {
            return <ToolPartCard key={part.toolCallId ?? index} part={part} onRespond={onRespond} />;
          }
          return null;
        })}
        {busy && !message.parts.some(isToolPart) ? <Thinking /> : null}
        {message.status === "failed" ? (
          <p className="text-xs text-destructive">This reply didn't finish. Please try again.</p>
        ) : null}
      </div>
    </div>
  );
}

function Thinking() {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
    </div>
  );
}

function MessageList({
  threadId,
  pendingPrompt,
  onPromptSeen,
  onRespond,
}: {
  threadId: string;
  pendingPrompt: string | null;
  /** Called once the sent message is saved in the thread, so the temporary bubble can go. */
  onPromptSeen: () => void;
  onRespond: (approvalId: string, approved: boolean) => Promise<void>;
}) {
  const { results, status, loadMore } = useUIMessages(
    api.ai.threads.listThreadMessages,
    { threadId },
    { initialNumItems: 40, stream: true },
  );
  const endRef = useRef<HTMLDivElement>(null);
  const last = results.at(-1);
  const lastSignature = `${results.length}:${last?.text.length ?? 0}:${last?.parts.length ?? 0}`;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lastSignature, pendingPrompt]);

  // The sent message counts as delivered once it is saved anywhere in the thread (a reply may
  // already follow it), not only while it is the last message.
  const promptSeen =
    pendingPrompt !== null && results.some((message) => message.role === "user" && message.text === pendingPrompt);
  useEffect(() => {
    if (promptSeen) onPromptSeen();
  }, [promptSeen, onPromptSeen]);
  const showPending = pendingPrompt !== null && !promptSeen;
  const awaitingReply = showPending || last?.role === "user";

  return (
    <div className="space-y-4 px-4 py-4">
      {status === "CanLoadMore" ? (
        <div className="flex justify-center">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => loadMore(30)}>
            Show earlier messages
          </Button>
        </div>
      ) : null}
      {status === "LoadingFirstPage" ? <Thinking /> : null}
      {results.map((message) => (
        <MessageBubble key={message.key} message={message} onRespond={onRespond} />
      ))}
      {showPending ? (
        <div className="flex justify-end">
          <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-primary/80 px-3.5 py-2 text-sm text-primary-foreground">
            {pendingPrompt}
          </div>
        </div>
      ) : null}
      {awaitingReply ? (
        <div className="flex gap-2.5">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <Thinking />
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}

/**
 * The assistant conversation: messages (streamed), confirmation cards, and the input box.
 * Shared by the drawer, the floating pop-up and the full /assistant page.
 */
export function AssistantChat({
  variant,
  inputAccessory,
}: {
  variant: "drawer" | "quick" | "page";
  /** Extra controls next to the send button (the microphone, added in the voice phase). */
  inputAccessory?: (api: { setDraft: (text: string) => void; disabled: boolean }) => ReactNode;
}) {
  const { threadId, selectThread } = useAssistant();
  const sendMessage = useMutation(api.ai.threads.sendMessage);
  const respondToApproval = useMutation(api.ai.threads.respondToApproval);
  const currentLeadId = useCurrentLeadId();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setPendingPrompt(null), [threadId]);
  const clearPendingPrompt = useCallback(() => setPendingPrompt(null), []);

  async function send(text = draft) {
    const prompt = text.trim();
    if (!prompt || sending) return;
    setSending(true);
    setPendingPrompt(prompt);
    setDraft("");
    try {
      const result = await sendMessage({
        threadId: threadId ?? undefined,
        prompt,
        timeZone: browserTimeZone(),
        currentLeadId,
      });
      if (result.threadId !== threadId) selectThread(result.threadId);
    } catch (error) {
      setDraft(prompt);
      setPendingPrompt(null);
      toast.error("Message not sent", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setSending(false);
    }
  }

  async function respond(approvalId: string, approved: boolean) {
    if (!threadId) return;
    try {
      await respondToApproval({ threadId, approvalId, approved, timeZone: browserTimeZone() });
    } catch (error) {
      toast.error(approved ? "Could not approve" : "Could not cancel", {
        description: readableErrorMessage(error, "Please try again."),
      });
      throw error;
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  }

  function pickSuggestion(prompt: string) {
    setDraft(prompt);
    requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (element) {
        element.focus();
        element.setSelectionRange(prompt.length, prompt.length);
      }
    });
  }

  const compact = variant === "quick";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        {threadId ? (
          <MessageList
            threadId={threadId}
            pendingPrompt={pendingPrompt}
            onPromptSeen={clearPendingPrompt}
            onRespond={respond}
          />
        ) : pendingPrompt ? (
          <div className="px-4 py-4">
            <div className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-primary/80 px-3.5 py-2 text-sm text-primary-foreground">
                {pendingPrompt}
              </div>
            </div>
            <div className="mt-4">
              <Thinking />
            </div>
          </div>
        ) : (
          <WelcomeScreen onPick={pickSuggestion} compact={compact} />
        )}
      </div>

      <div className={cn("border-t border-border bg-card p-3", variant === "page" && "px-6 pb-5")}>
        <div className="rounded-xl border border-input bg-background focus-within:ring-2 focus-within:ring-ring/40">
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, MAX_PROMPT_LENGTH))}
            onKeyDown={onKeyDown}
            placeholder={currentLeadId ? "Ask about this lead, or ask me to do something…" : "Ask anything, or tell me what to do…"}
            aria-label="Message the AI assistant"
            rows={compact ? 2 : 3}
            className="min-h-0 resize-none border-0 bg-transparent text-sm shadow-none focus-visible:ring-0"
          />
          <div className="flex items-center justify-between gap-2 px-2 pb-2">
            <span className="text-[11px] text-muted-foreground">
              {currentLeadId ? "Using the open lead as context" : "Enter to send · Shift+Enter for a new line"}
            </span>
            <div className="flex items-center gap-1">
              {inputAccessory?.({
                // Voice text is added after anything already typed, for the user to check before sending.
                setDraft: (text) =>
                  setDraft((current) => `${current.trim() ? `${current.trimEnd()} ` : ""}${text}`.slice(0, MAX_PROMPT_LENGTH)),
                disabled: sending,
              })}
              <Button
                type="button"
                size="icon"
                className="h-8 w-8 rounded-full"
                onClick={() => void send()}
                disabled={!draft.trim() || sending}
                aria-label="Send message"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>
        {!compact ? (
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            The assistant can make mistakes. It only acts within your permissions and asks before changing anything.
          </p>
        ) : null}
      </div>
    </div>
  );
}
