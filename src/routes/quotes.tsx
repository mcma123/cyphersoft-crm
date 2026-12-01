import { createFileRoute } from "@tanstack/react-router";
import { QuotesPage } from "@/features/quotes/ui/quotes-page";
import { parseQuoteWorkspaceSearch } from "@/features/quotes/application/quote-workspace-navigation";

export const Route = createFileRoute("/quotes")({
  validateSearch: parseQuoteWorkspaceSearch,
  head: () => ({ meta: [{ title: "Quotes | Cyphersoft CRM" }] }),
  component: QuotesPage,
});
