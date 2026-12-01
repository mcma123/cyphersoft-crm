import { createFileRoute } from "@tanstack/react-router";
import { AdminUserDetailPage } from "@/features/admin/ui/admin-user-detail-page";

export const Route = createFileRoute("/admin/users/$userId")({
  head: () => ({ meta: [{ title: "User Details - Cyphersoft CRM" }] }),
  component: AdminUserDetailRoute,
});

function AdminUserDetailRoute() {
  const { userId } = Route.useParams();
  return <AdminUserDetailPage userId={userId} />;
}
