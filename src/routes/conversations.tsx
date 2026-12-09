import { createFileRoute } from "@tanstack/react-router";
import { ConversationsPage } from "@/features/conversations/ui/conversations-page";

export const Route = createFileRoute("/conversations")({
  head: () => ({ meta: [{ title: "Conversations - Cyphersoft CRM" }] }),
  // ?conversation=<id> opens that conversation (links from the AI assistant's cards).
  validateSearch: (search: Record<string, unknown>): { conversation?: string } =>
    typeof search.conversation === "string" && search.conversation
      ? { conversation: search.conversation }
      : {},
  component: ConversationsRoute,
});

function ConversationsRoute() {
  const { conversation } = Route.useSearch();
  return <ConversationsPage initialConversationId={conversation ?? null} />;
}
