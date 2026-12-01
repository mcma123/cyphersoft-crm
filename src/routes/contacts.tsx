import { createFileRoute } from "@tanstack/react-router";
import { ContactsPage } from "@/features/contacts/ui/contacts-page";

export const Route = createFileRoute("/contacts")({
  validateSearch: (search: Record<string, unknown>): { q?: string; contact?: string } => ({
    ...(typeof search.q === "string" ? { q: search.q.slice(0, 100) } : {}),
    ...(typeof search.contact === "string" ? { contact: search.contact } : {}),
  }),
  head: () => ({ meta: [{ title: "Contacts - Cyphersoft CRM" }] }),
  component: ContactsPage,
});
