import { createFileRoute } from "@tanstack/react-router";
import { AssistantPage } from "@/features/assistant/ui/assistant-page";

export const Route = createFileRoute("/assistant")({
  head: () => ({ meta: [{ title: "AI assistant | Cyphersoft CRM" }] }),
  component: AssistantPage,
});
