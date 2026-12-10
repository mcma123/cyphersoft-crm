// App-wide Team Messages pieces mounted in the top bar: the "online" heartbeat, the messages button
// with unread / mention counts, and a pop-up when someone mentions or DMs you while you're elsewhere.
import { useEffect, useRef } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { MessagesSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";

const HEARTBEAT_MS = 60_000;

function useHeartbeat(enabled: boolean) {
  const heartbeat = useMutation(api.chat.heartbeat);
  useEffect(() => {
    if (!enabled) return;
    const beat = () => {
      if (document.visibilityState === "visible") void heartbeat({}).catch(() => undefined);
    };
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", beat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [enabled, heartbeat]);
}

function useMentionToasts(enabled: boolean) {
  const latest = useQuery(api.chat.latestMention, enabled ? {} : "skip");
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const seen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (latest === undefined) return;
    const id = latest?.messageId ?? null;
    // The first value is what was already waiting; only pop up for new ones.
    if (seen.current === undefined) {
      seen.current = id;
      return;
    }
    if (!latest || id === seen.current) return;
    seen.current = id;
    if (pathname === "/messages") return;
    toast(
      latest.isDirect
        ? `${latest.authorName} sent you a message`
        : `${latest.authorName} mentioned you in ${latest.where}`,
      {
        description: latest.preview,
        action: {
          label: "Open",
          onClick: () =>
            void navigate({
              to: "/messages",
              search: {
                channel: latest.channelId,
                ...(latest.parentMessageId ? { thread: latest.parentMessageId } : {}),
              },
            }),
        },
      },
    );
  }, [latest, pathname, navigate]);
}

export function MessagesTopBarButton({ enabled }: { enabled: boolean }) {
  useHeartbeat(enabled);
  useMentionToasts(enabled);
  const counts = useQuery(api.chat.unreadTotal, enabled ? {} : "skip");
  if (!enabled) return null;
  const mentions = counts?.mentions ?? 0;
  const unread = counts?.unread ?? 0;
  return (
    <Button variant="ghost" size="icon" className="relative text-muted-foreground" asChild>
      <Link
        to="/messages"
        title={
          mentions ? `${mentions} new mentions` : unread ? `${unread} unread messages` : "Messages"
        }
      >
        <MessagesSquare className="h-4 w-4" />
        {mentions ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] leading-4 font-bold text-white">
            {mentions > 99 ? "99+" : mentions}
          </span>
        ) : unread ? (
          <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-sky-500" />
        ) : null}
      </Link>
    </Button>
  );
}
