import { createFileRoute } from "@tanstack/react-router";
import { ConversationsPage } from "@/features/conversations/ui/conversations-page";

export const Route = createFileRoute("/conversations")({
  head: () => ({ meta: [{ title: "Conversations - Cyphersoft CRM" }] }),
  component: ConversationsPage,
});
