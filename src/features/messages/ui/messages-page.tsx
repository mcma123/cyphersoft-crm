// Team Messages: Slack-style channels, direct messages and threads inside the CRM.
// Layout: channel rail | channel (header, feed, composer) | thread panel. On phones the rail is its own
// screen and a channel opens full-screen.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, Bell, BellOff, Hash, Lock, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  BrowseChannelsDialog,
  CreateChannelDialog,
  MembersDialog,
  NewDmDialog,
} from "./channel-dialogs";
import { ChannelRail } from "./channel-rail";
import { Composer } from "./composer";
import { MessageFeed } from "./message-feed";
import { PersonAvatar } from "./message-body";
import type { ChatChannel } from "./messages-format";
import { ThreadPanel } from "./thread-panel";

function useMarkRead(channel: ChatChannel | null | undefined, hasUnread: boolean) {
  const markRead = useMutation(api.chat.markRead);
  const channelId = channel?.isMember ? channel._id : null;
  useEffect(() => {
    if (!channelId) return;
    const mark = () => {
      if (document.visibilityState === "visible" && document.hasFocus())
        void markRead({ channelId: channelId as Id<"chat_channels"> }).catch(() => undefined);
    };
    if (hasUnread) mark();
    window.addEventListener("focus", mark);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.removeEventListener("focus", mark);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [channelId, hasUnread, markRead]);
}

function ChannelHeader({
  channel,
  meId,
  onBack,
  onMembers,
}: {
  channel: ChatChannel;
  meId: string;
  onBack: () => void;
  onMembers: () => void;
}) {
  const setMuted = useMutation(api.chat.setMuted);
  const others = channel.members.filter((person) => person._id !== meId);
  const dmPartner = channel.kind === "dm" && others.length === 1 ? others[0] : null;
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 md:px-5">
      <button
        type="button"
        onClick={onBack}
        className="rounded p-1.5 hover:bg-muted md:hidden"
        aria-label="Back to channels"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>
      <div className="flex min-w-0 items-center gap-1.5">
        {dmPartner ? (
          <PersonAvatar person={dmPartner} size="sm" />
        ) : channel.kind === "private" ? (
          <Lock className="h-4 w-4 shrink-0" />
        ) : channel.kind === "public" ? (
          <Hash className="h-4 w-4 shrink-0" />
        ) : null}
        <span className="truncate text-[17px] font-bold">{channel.title}</span>
        {dmPartner ? (
          <span
            className={cn(
              "text-xs",
              dmPartner.online ? "text-emerald-600" : "text-muted-foreground",
            )}
          >
            {dmPartner.online ? "Online" : "Away"}
          </span>
        ) : null}
        {channel.archived ? (
          <span className="rounded bg-muted px-1.5 text-xs">Archived</span>
        ) : null}
      </div>
      {channel.topic && channel.kind !== "dm" ? (
        <span className="hidden min-w-0 truncate border-l border-border pl-2 text-sm text-muted-foreground lg:inline">
          {channel.topic}
        </span>
      ) : null}
      <div className="ml-auto flex items-center gap-1">
        {channel.isMember ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={channel.muted ? "Unmute" : "Mute (mentions still notify you)"}
            onClick={() =>
              void setMuted({
                channelId: channel._id as Id<"chat_channels">,
                muted: !channel.muted,
              }).catch((error) =>
                toast.error(readableErrorMessage(error, "Couldn't change notifications.")),
              )
            }
          >
            {channel.muted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </Button>
        ) : null}
        <button
          type="button"
          onClick={onMembers}
          className="flex items-center gap-1.5 rounded-md border border-border px-1.5 py-1 hover:bg-muted"
          title="Members"
        >
          <span className="flex -space-x-1.5">
            {channel.members.slice(0, 3).map((person) => (
              <PersonAvatar key={person._id} person={person} size="xs" />
            ))}
          </span>
          <Users className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-xs font-semibold">{channel.members.length}</span>
        </button>
      </div>
    </div>
  );
}

export function MessagesPage({
  channelId,
  threadId,
}: {
  channelId: string | null;
  threadId: string | null;
}) {
  const { can, isLoading } = useSession();
  const allowed = can("messages", "view");
  const navigate = useNavigate();
  const bootstrap = useMutation(api.chat.bootstrap);
  const joinChannel = useMutation(api.chat.joinChannel);
  const sidebar = useQuery(api.chat.sidebar, allowed ? {} : "skip");
  const channel = useQuery(api.chat.channel, allowed && channelId ? { channelId } : "skip");
  const [dialog, setDialog] = useState<"create" | "browse" | "dm" | "members" | null>(null);
  const [lastRead, setLastRead] = useState<{ channelId: string; at: number } | null>(null);

  const open = useCallback(
    (id: string | null, thread?: string | null) =>
      void navigate({
        to: "/messages",
        search: id ? { channel: id, ...(thread ? { thread } : {}) } : {},
      }),
    [navigate],
  );

  // First visit: make sure #general exists and you're in it, then open it on wide screens.
  useEffect(() => {
    if (!allowed) return;
    void bootstrap({})
      .then((generalId) => {
        if (!channelId && window.matchMedia("(min-width: 768px)").matches) open(generalId);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);

  // Remember where you had read up to when the channel opened, for the "New" line.
  useEffect(() => {
    if (channel && lastRead?.channelId !== channel._id)
      setLastRead({ channelId: channel._id, at: channel.lastReadAt });
  }, [channel, lastRead?.channelId]);

  const entry = useMemo(
    () =>
      [...(sidebar?.channels ?? []), ...(sidebar?.dms ?? [])].find(
        (item) => item._id === channelId,
      ),
    [sidebar, channelId],
  );
  useMarkRead(channel, Boolean(entry && (entry.unread > 0 || entry.mentions > 0)));

  const names = useMemo(
    () => (channel?.members ?? []).map((person) => person.fullName),
    [channel?.members],
  );
  const meId = sidebar?.me._id ?? "";

  if (isLoading) return <AppShell>{null}</AppShell>;
  if (!allowed) return <NoAccess moduleName="Messages" />;

  return (
    <AppShell>
      <div className="flex h-[calc(100svh-3.5rem)] overflow-hidden">
        <div className={cn("h-full w-full md:block md:w-auto", channelId ? "hidden" : "block")}>
          <ChannelRail
            sidebar={sidebar}
            activeId={channelId}
            onOpen={(id) => open(id)}
            onCreateChannel={() => setDialog("create")}
            onBrowse={() => setDialog("browse")}
            onNewDm={() => setDialog("dm")}
          />
        </div>

        {channelId ? (
          <section className={cn("flex min-w-0 flex-1 flex-col", threadId && "hidden lg:flex")}>
            {channel === undefined ? (
              <div className="flex-1" />
            ) : channel === null ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-muted-foreground">
                  This conversation isn't available. It may be private or deleted.
                </p>
                <Button variant="outline" onClick={() => open(null)}>
                  Back to channels
                </Button>
              </div>
            ) : (
              <>
                <ChannelHeader
                  channel={channel}
                  meId={meId}
                  onBack={() => open(null)}
                  onMembers={() => setDialog("members")}
                />
                <MessageFeed
                  key={channel._id}
                  channel={channel}
                  meId={meId}
                  names={names}
                  lastReadAt={
                    lastRead?.channelId === channel._id ? lastRead.at : channel.lastReadAt
                  }
                  onOpenThread={(id) => open(channel._id, id)}
                />
                {!channel.isMember && channel.kind === "public" && !channel.archived ? (
                  <div className="mx-5 mb-4 flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
                    <span className="text-sm">
                      You're viewing <b>#{channel.title}</b>. Join to post and get notified.
                    </span>
                    <Button
                      size="sm"
                      onClick={() =>
                        void joinChannel({ channelId: channel._id as Id<"chat_channels"> }).catch(
                          (error) =>
                            toast.error(readableErrorMessage(error, "Couldn't join the channel.")),
                        )
                      }
                    >
                      Join channel
                    </Button>
                  </div>
                ) : (
                  <div data-assistant-target="messages-composer">
                    <Composer
                      key={channel._id}
                      channelId={channel._id as Id<"chat_channels">}
                      placeholder={
                        channel.kind === "dm"
                          ? `Message ${channel.title}`
                          : `Message #${channel.title}`
                      }
                      members={channel.members}
                      restrictMentions={channel.kind !== "public"}
                      disabled={!channel.canPost}
                      disabledReason={
                        channel.archived
                          ? "This channel is archived. You can read it but not post."
                          : undefined
                      }
                      autoFocus
                    />
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          <section className="hidden flex-1 items-center justify-center text-sm text-muted-foreground md:flex">
            Pick a channel or start a direct message.
          </section>
        )}

        {channel && threadId ? (
          <ThreadPanel
            threadId={threadId}
            channel={channel}
            names={names}
            onClose={() => open(channel._id)}
          />
        ) : null}
      </div>

      <CreateChannelDialog
        open={dialog === "create"}
        onOpenChange={(value) => setDialog(value ? "create" : null)}
        meId={meId}
        onCreated={(id) => open(id)}
      />
      <BrowseChannelsDialog
        open={dialog === "browse"}
        onOpenChange={(value) => setDialog(value ? "browse" : null)}
        onOpen={(id) => open(id)}
      />
      <NewDmDialog
        open={dialog === "dm"}
        onOpenChange={(value) => setDialog(value ? "dm" : null)}
        meId={meId}
        onOpened={(id) => open(id)}
      />
      {channel ? (
        <MembersDialog
          key={channel._id}
          open={dialog === "members"}
          onOpenChange={(value) => setDialog(value ? "members" : null)}
          channel={channel}
          onLeft={() => open(null)}
        />
      ) : null}
    </AppShell>
  );
}
