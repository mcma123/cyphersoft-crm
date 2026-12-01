import { createFileRoute } from "@tanstack/react-router";
import { DealsPage } from "@/features/deals/ui/deals-page";
import { parseDealsWorkspaceSearch } from "@/features/deals/application/deal-workspace-navigation";

export const Route = createFileRoute("/deals")({
  validateSearch: parseDealsWorkspaceSearch,
  head: () => ({ meta: [{ title: "Deals | Cyphersoft CRM" }] }),
  component: DealsPage,
});
