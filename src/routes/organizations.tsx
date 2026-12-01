import { createFileRoute } from "@tanstack/react-router";
import { OrganizationsPage } from "@/features/organizations/ui/organizations-page";

export const Route = createFileRoute("/organizations")({
  head: () => ({ meta: [{ title: "Organizations - Cyphersoft CRM" }] }),
  // `?organization=<id>` opens that organization (global search and other deep links).
  validateSearch: (search: Record<string, unknown>): { organization?: string } =>
    typeof search.organization === "string" && search.organization ? { organization: search.organization } : {},
  component: OrganizationsPage,
});
