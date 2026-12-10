// Slack-style left rail: workspace name, channels and direct messages with unread / mention counts.
import { useState } from "react";
import { BellOff, ChevronDown, Compass, Hash, Lock, Plus, SquarePen } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRODUCT_NAME } from "@/lib/brand";
import { PersonAvatar } from "./message-body";
import type { ChatSidebar } from "./messages-format";

type Props = {
  sidebar: ChatSidebar | undefined;
  activeId: string | null;
  onOpen: (channelId: string) => void;
  onCreateChannel: () => void;
  onBrowse: () => void;
  onNewDm: () => void;
};

function CountPill({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="ml-auto min-w-5 rounded-full bg-rose-600 px-1.5 text-center text-[11px] leading-5 font-bold text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="mt-4">
      <div className="group flex items-center px-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex flex-1 items-center gap-1 rounded px-1 py-0.5 text-[13px] font-medium text-sidebar-foreground/70 hover:bg-white/10"
        >
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !open && "-rotate-90")} />
          {title}
        </button>
        {action}
      </div>
      {open ? <div className="mt-1 space-y-px px-2">{children}</div> : null}
    </div>
  );
}

const ADD_BUTTON =
  "rounded p-1 text-sidebar-foreground/70 hover:bg-white/10 hover:text-sidebar-foreground";

function RailItem({
  active,
  bold,
  muted,
  onClick,
  children,
}: {
  active: boolean;
  bold: boolean;
  muted: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[15px]",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground"
          : "text-sidebar-foreground/75 hover:bg-white/10",
        bold && !active && "font-bold text-sidebar-foreground",
        muted && !active && "opacity-60",
      )}
    >
      {children}
    </button>
  );
}

export function ChannelRail({
  sidebar,
  activeId,
  onOpen,
  onCreateChannel,
  onBrowse,
  onNewDm,
}: Props) {
  return (
    <aside className="flex h-full w-full flex-col bg-sidebar text-sidebar-foreground md:w-64 md:shrink-0">
      <div className="flex h-12 items-center justify-between border-b border-white/10 px-4">
        <span className="truncate text-[17px] font-bold">{PRODUCT_NAME}</span>
        <button
          type="button"
          onClick={onNewDm}
          title="New message"
          aria-label="New message"
          className="flex h-8 w-8 items-center justify-center rounded-md bg-white/90 text-sidebar hover:bg-white"
        >
          <SquarePen className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto pb-6">
        <div className="mt-3 px-2">
          <RailItem active={false} bold={false} muted={false} onClick={onBrowse}>
            <Compass className="h-4 w-4 shrink-0" />
            Browse channels
          </RailItem>
        </div>
        <Section
          title="Channels"
          action={
            <button
              type="button"
              onClick={onCreateChannel}
              aria-label="Add channel"
              title="Add channel"
              data-assistant-target="messages-new-channel"
              className={ADD_BUTTON}
            >
              <Plus className="h-4 w-4" />
            </button>
          }
        >
          {sidebar === undefined ? (
            <p className="px-2 py-1 text-xs text-sidebar-foreground/60">Loading…</p>
          ) : (
            sidebar.channels.map((channel) => (
              <RailItem
                key={channel._id}
                active={channel._id === activeId}
                bold={channel.unread > 0}
                muted={channel.muted}
                onClick={() => onOpen(channel._id)}
              >
                {channel.kind === "private" ? (
                  <Lock className="h-3.5 w-3.5 shrink-0 opacity-80" />
                ) : (
                  <Hash className="h-4 w-4 shrink-0 opacity-80" />
                )}
                <span className="truncate">{channel.title}</span>
                {channel.muted ? <BellOff className="h-3 w-3 shrink-0 opacity-70" /> : null}
                <CountPill count={channel.mentions} />
              </RailItem>
            ))
          )}
        </Section>
        <Section
          title="Direct messages"
          action={
            <button
              type="button"
              onClick={onNewDm}
              aria-label="New direct message"
              title="New direct message"
              data-assistant-target="messages-new-dm"
              className={ADD_BUTTON}
            >
              <Plus className="h-4 w-4" />
            </button>
          }
        >
          {sidebar?.dms.length === 0 ? (
            <p className="px-2 py-1 text-xs text-sidebar-foreground/60">No direct messages yet.</p>
          ) : null}
          {sidebar?.dms.map((dm) => (
            <RailItem
              key={dm._id}
              active={dm._id === activeId}
              bold={dm.unread > 0}
              muted={dm.muted}
              onClick={() => onOpen(dm._id)}
            >
              {dm.members.length === 1 ? (
                <PersonAvatar person={dm.members[0]} size="xs" showPresence />
              ) : (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/20 text-[10px] font-bold">
                  {dm.members.length || 1}
                </span>
              )}
              <span className="truncate">{dm.title}</span>
              <CountPill count={dm.mentions} />
            </RailItem>
          ))}
        </Section>
      </div>
    </aside>
  );
}
