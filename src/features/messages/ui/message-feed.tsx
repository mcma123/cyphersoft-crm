// The channel's message list: oldest at the top, newest at the bottom, day dividers, a "New" line at
// the last-read point, "Show earlier messages", and auto-scroll when you're already at the bottom.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { Hash, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { groupMessages } from "../../../../convex/chat.lib";
import { MessageItem } from "./message-item";
import type { ChatChannel } from "./messages-format";

export function MessageFeed({
  channel,
  names,
  lastReadAt,
  meId,
  onOpenThread,
}: {
  channel: ChatChannel;
  meId: string;
  names: readonly string[];
  lastReadAt: number;
  onOpenThread: (messageId: string) => void;
}) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.chat.listMessages,
    { channelId: channel._id as Id<"chat_channels"> },
    { initialNumItems: 40 },
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const previousHeight = useRef(0);
  const loadingEarlier = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const ordered = useMemo(
    () =>
      [...results]
        .reverse()
        .map((message) => ({ ...message, id: message._id, authorUserId: message.author._id })),
    [results],
  );
  const rows = useMemo(() => groupMessages(ordered, now), [ordered, now]);
  const firstUnread = ordered.find(
    (message) => message.createdAt > lastReadAt && message.author._id !== meId,
  );
  const firstUnreadId = lastReadAt > 0 ? firstUnread?._id : undefined;

  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (loadingEarlier.current) {
      // Keep the view still when older messages are added above.
      element.scrollTop = element.scrollHeight - previousHeight.current;
      loadingEarlier.current = false;
    } else if (stickToBottom.current) {
      element.scrollTop = element.scrollHeight;
    }
    previousHeight.current = element.scrollHeight;
  }, [rows.length, results]);

  useEffect(() => {
    stickToBottom.current = true;
  }, [channel._id]);

  return (
    <div
      ref={scrollRef}
      onScroll={(event) => {
        const element = event.currentTarget;
        stickToBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 80;
      }}
      className="flex-1 overflow-y-auto pb-2"
    >
      {status === "CanLoadMore" ? (
        <div className="flex justify-center py-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              loadingEarlier.current = true;
              previousHeight.current = scrollRef.current?.scrollHeight ?? 0;
              loadMore(40);
            }}
          >
            Show earlier messages
          </Button>
        </div>
      ) : null}
      {status === "LoadingFirstPage" ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : null}
      {status === "Exhausted" ? (
        <div className="px-5 pt-8 pb-4">
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg bg-muted">
            {channel.kind === "private" ? (
              <Lock className="h-6 w-6" />
            ) : (
              <Hash className="h-6 w-6" />
            )}
          </div>
          <h2 className="text-xl font-bold">
            {channel.kind === "dm" ? channel.title : `Welcome to #${channel.title}`}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {channel.kind === "dm"
              ? "This is the start of your direct message history."
              : channel.description ||
                channel.topic ||
                `This is the very beginning of #${channel.title}.`}
          </p>
        </div>
      ) : null}
      {rows.map((row) =>
        row.kind === "day" ? (
          <div key={row.key} className="relative my-3 flex items-center justify-center px-5">
            <div className="absolute inset-x-0 top-1/2 border-t border-border" />
            <span className="relative rounded-full border border-border bg-background px-3 py-0.5 text-xs font-semibold">
              {row.label}
            </span>
          </div>
        ) : (
          <Fragment key={row.key}>
            {row.message._id === firstUnreadId ? (
              <div className="relative my-1 flex items-center px-5">
                <div className="flex-1 border-t border-rose-500" />
                <span className="ml-2 text-[11px] font-bold text-rose-600">New</span>
              </div>
            ) : null}
            <MessageItem
              message={row.message}
              continued={row.continued && row.message._id !== firstUnreadId}
              names={names}
              canInteract={channel.isMember && !channel.archived}
              onOpenThread={onOpenThread}
            />
          </Fragment>
        ),
      )}
    </div>
  );
}
