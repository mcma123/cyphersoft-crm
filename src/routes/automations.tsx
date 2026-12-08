import { createFileRoute } from "@tanstack/react-router";
import { AutomationsPage } from "@/features/automations/ui/automations-page";

export const Route = createFileRoute("/automations")({
  head: () => ({ meta: [{ title: "Automations - Cyphersoft CRM" }] }),
  component: AutomationsPage,
});
