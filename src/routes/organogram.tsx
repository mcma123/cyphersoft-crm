import { createFileRoute } from "@tanstack/react-router";
import { OrganogramPage } from "@/features/schools/ui/organogram-page";

export const Route = createFileRoute("/organogram")({
  head: () => ({ meta: [{ title: "Organogram - Cyphersoft CRM" }] }),
  component: OrganogramPage,
});
