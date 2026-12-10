import { createFileRoute } from "@tanstack/react-router";
import { MessagesPage } from "@/features/messages/ui/messages-page";

export const Route = createFileRoute("/messages")({
  head: () => ({ meta: [{ title: "Messages - Cyphersoft CRM" }] }),
  validateSearch: (search: Record<string, unknown>): { channel?: string; thread?: string } => ({
    ...(typeof search.channel === "string" && search.channel
      ? { channel: search.channel.slice(0, 64) }
      : {}),
    ...(typeof search.thread === "string" && search.thread
      ? { thread: search.thread.slice(0, 64) }
      : {}),
  }),
  component: MessagesRoute,
});

function MessagesRoute() {
  const { channel, thread } = Route.useSearch();
  return <MessagesPage channelId={channel ?? null} threadId={thread ?? null} />;
}
