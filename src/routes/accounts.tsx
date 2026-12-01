import { createFileRoute } from "@tanstack/react-router";
import { AccountsPage } from "@/features/accounts/ui/accounts-page";

export const Route = createFileRoute("/accounts")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    ...(typeof search.q === "string" ? { q: search.q.slice(0, 100) } : {}),
  }),
  head: () => ({ meta: [{ title: "Accounts | Cyphersoft CRM" }] }),
  component: AccountsPage,
});
