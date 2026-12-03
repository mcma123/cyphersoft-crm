import { useNavigate } from "@tanstack/react-router";
import { MessageSquare, Minimize2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MyAiModelPanel } from "./ai-settings-panels";
import { AssistantChat } from "./assistant-chat";
import { useAssistant } from "./assistant-provider";
import { useConversationActions, useMyConversations } from "./conversation-picker";
import { VoiceInputButton } from "./voice-input-button";

/** Full-page assistant (the drawer's "maximize"): conversation list on the left, chat on the right. */
export function AssistantPage() {
  const { threadId, selectThread, newConversation, openDrawer } = useAssistant();
  const { results, status, loadMore } = useMyConversations();
  const { renameConversation, deleteConversation } = useConversationActions();
  const navigate = useNavigate();

  return (
    <AppShell>
      <div className="flex h-[calc(100vh-3.5rem)] min-h-0">
        <aside className="hidden w-72 shrink-0 flex-col border-r border-border bg-card md:flex">
          <div className="flex items-center gap-2 border-b border-border p-3">
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">AI assistant</span>
            <Button size="sm" variant="outline" className="ml-auto h-8 gap-1" onClick={newConversation}>
              <Plus className="h-3.5 w-3.5" /> New
            </Button>
          </div>
          <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Conversations">
            {results.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted-foreground">No conversations yet.</p>
            ) : null}
            {results.map((thread) => (
              <div
                key={thread.threadId}
                className={cn(
                  "group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                  thread.threadId === threadId ? "bg-primary/10 font-medium text-primary" : "hover:bg-muted",
                )}
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left"
                  onClick={() => selectThread(thread.threadId)}
                >
                  {thread.title}
                </button>
                <button
                  type="button"
                  aria-label={`Rename ${thread.title}`}
                  className="hidden text-muted-foreground hover:text-foreground group-hover:block"
                  onClick={() => void renameConversation(thread.threadId, thread.title)}
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  className="hidden text-muted-foreground hover:text-destructive group-hover:block"
                  onClick={() => void deleteConversation(thread.threadId)}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            {status === "CanLoadMore" ? (
              <Button variant="ghost" size="sm" className="w-full text-xs" onClick={() => loadMore(30)}>
                Show more
              </Button>
            ) : null}
          </nav>
          <div className="border-t border-border p-3">
            <MyAiModelPanel compact />
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
            <Button variant="ghost" size="sm" className="h-8 gap-1 md:hidden" onClick={newConversation}>
              <Plus className="h-3.5 w-3.5" /> New
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto h-8 gap-1.5 text-muted-foreground"
              onClick={() => {
                openDrawer();
                void navigate({ to: "/" });
              }}
            >
              <Minimize2 className="h-3.5 w-3.5" /> Back to side panel
            </Button>
          </div>
          <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
            <AssistantChat
              variant="page"
              inputAccessory={({ setDraft, disabled }) => <VoiceInputButton onTranscript={setDraft} disabled={disabled} />}
            />
          </div>
        </section>
      </div>
    </AppShell>
  );
}
