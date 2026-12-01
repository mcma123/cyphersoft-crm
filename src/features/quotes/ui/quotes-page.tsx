import { useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { QuotesWorkspace } from "@/features/quotes/ui/quotes-workspace";
import { Route as QuotesRoute } from "@/routes/quotes";
import { useSession } from "@/lib/use-session";

export function QuotesPage() {
  const search = QuotesRoute.useSearch();
  const navigate = useNavigate({ from: "/quotes" });
  const { can } = useSession();
  if (!can("quotes")) return <NoAccess moduleName="Quotes" />;
  return (
    <AppShell>
      <QuotesWorkspace search={search} onSearchChange={(next) => navigate({ search: next })} />
    </AppShell>
  );
}
