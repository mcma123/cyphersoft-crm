// Right-hand thread panel: the original message, its replies and a reply box. Esc closes it.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useQuery } from "convex/react";
import { Loader2, X } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { groupMessages } from "../../../../convex/chat.lib";
import { Composer } from "./composer";
import { MessageItem } from "./message-item";
import type { ChatChannel } from "./messages-format";

export function ThreadPanel({
  threadId,
  channel,
  names,
  onClose,
}: {
  threadId: string;
  channel: ChatChannel;
  names: readonly string[];
  onClose: () => void;
}) {
  const thread = useQuery(api.chat.listThread, { messageId: threadId });
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target instanceof HTMLTextAreaElement)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const replyCount = thread?.replies.length ?? 0;
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [replyCount]);

  const rows = thread
    ? groupMessages(
        thread.replies.map((reply) => ({
          ...reply,
          id: reply._id,
          authorUserId: reply.author._id,
        })),
        Date.now(),
      )
    : [];

  return (
    <aside className="flex h-full w-full flex-col border-l border-border bg-background lg:w-[400px] lg:shrink-0">
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <div className="min-w-0">
          <span className="font-bold">Thread</span>
          <span className="ml-2 truncate text-xs text-muted-foreground">
            {channel.kind === "dm" ? channel.title : `#${channel.title}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread"
          className="rounded p-1.5 hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {thread === undefined ? (
        <div className="flex flex-1 items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : thread === null ? (
        <p className="p-6 text-sm text-muted-foreground">This thread isn't available.</p>
      ) : (
        <>
          <div ref={scrollRef} className="flex-1 overflow-y-auto pb-2">
            <MessageItem
              message={thread.parent}
              continued={false}
              names={names}
              inThread
              canInteract={channel.isMember && !channel.archived}
            />
            <div className="my-2 flex items-center gap-3 px-5 text-xs text-muted-foreground">
              <span>
                {replyCount} {replyCount === 1 ? "reply" : "replies"}
              </span>
              <div className="flex-1 border-t border-border" />
            </div>
            {rows.map((row) =>
              row.kind === "message" ? (
                <MessageItem
                  key={row.key}
                  message={row.message}
                  continued={row.continued}
                  names={names}
                  inThread
                  canInteract={channel.isMember && !channel.archived}
                />
              ) : null,
            )}
          </div>
          <Composer
            key={threadId}
            channelId={channel._id as Id<"chat_channels">}
            parentMessageId={thread.parent._id}
            placeholder="Reply…"
            members={channel.members}
            restrictMentions={channel.kind !== "public"}
            disabled={!channel.canPost}
            disabledReason={
              channel.archived ? "This channel is archived." : "Join the channel to reply."
            }
            autoFocus
          />
        </>
      )}
    </aside>
  );
}
