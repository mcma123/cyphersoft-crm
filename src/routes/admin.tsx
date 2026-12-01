import { createFileRoute } from "@tanstack/react-router";
import { AdminDashboardPage } from "@/features/admin/ui";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin - Cyphersoft CRM" }] }),
  component: AdminDashboardPage,
});
