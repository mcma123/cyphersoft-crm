import { useState } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Check, ChevronDown, MessageSquare, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { cn } from "@/lib/utils";
import { useAssistant } from "./assistant-provider";

export function useMyConversations(enabled = true) {
  return usePaginatedQuery(api.ai.threads.listMyThreads, enabled ? {} : "skip", { initialNumItems: 30 });
}

export function useConversationActions() {
  const { threadId, selectThread } = useAssistant();
  const rename = useMutation(api.ai.threads.renameThread);
  const remove = useMutation(api.ai.threads.deleteThread);

  async function renameConversation(id: string, currentTitle: string) {
    const title = window.prompt("Rename conversation", currentTitle)?.trim();
    if (!title || title === currentTitle) return;
    try {
      await rename({ threadId: id, title });
    } catch (error) {
      toast.error("Could not rename", { description: readableErrorMessage(error, "Please try again.") });
    }
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("Delete this conversation? This can't be undone.")) return;
    try {
      await remove({ threadId: id });
      if (id === threadId) selectThread(null);
    } catch (error) {
      toast.error("Could not delete", { description: readableErrorMessage(error, "Please try again.") });
    }
  }

  return { renameConversation, deleteConversation };
}

/** "New conversation ▾" dropdown in the drawer header: switch, rename or delete conversations. */
export function ConversationPicker() {
  const { threadId, selectThread } = useAssistant();
  const [open, setOpen] = useState(false);
  const { results } = useMyConversations(open || Boolean(threadId));
  const { renameConversation, deleteConversation } = useConversationActions();
  const current = results.find((thread) => thread.threadId === threadId);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-8 max-w-[240px] gap-1 px-2 text-sm font-semibold">
          <span className="truncate">{threadId ? (current?.title ?? "Conversation") : "New conversation"}</span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Your conversations</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {results.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">No conversations yet.</div>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            {results.map((thread) => (
              <DropdownMenuItem
                key={thread.threadId}
                onSelect={() => selectThread(thread.threadId)}
                className="group gap-2"
              >
                {thread.threadId === threadId ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
                )}
                <span className={cn("min-w-0 flex-1 truncate", thread.threadId === threadId && "font-medium")}>
                  {thread.title}
                </span>
                <button
                  type="button"
                  aria-label={`Rename ${thread.title}`}
                  className="hidden rounded p-0.5 text-muted-foreground hover:text-foreground group-hover:block"
                  onClick={(event) => {
                    event.stopPropagation();
                    void renameConversation(thread.threadId, thread.title);
                  }}
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${thread.title}`}
                  className="hidden rounded p-0.5 text-muted-foreground hover:text-destructive group-hover:block"
                  onClick={(event) => {
                    event.stopPropagation();
                    void deleteConversation(thread.threadId);
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
