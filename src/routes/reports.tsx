import { createFileRoute } from "@tanstack/react-router";

import { ReportsPage } from "@/features/reports/ui/reports-page";

export const Route = createFileRoute("/reports")({
  head: () => ({ meta: [{ title: "Reports - Cyphersoft CRM" }] }),
  component: ReportsPage,
});
