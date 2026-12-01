import { createFileRoute } from "@tanstack/react-router";
import { OrganogramPage } from "@/features/organizations/ui/organogram-page";

export const Route = createFileRoute("/organogram")({
  head: () => ({ meta: [{ title: "Organogram - Cyphersoft CRM" }] }),
  component: OrganogramPage,
});
