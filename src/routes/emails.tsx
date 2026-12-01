import { createFileRoute } from "@tanstack/react-router";
import { parseEmailsSearch } from "@/features/emails/application/emails-navigation";
import { EmailsPage } from "@/features/emails/ui/emails-page";

export const Route = createFileRoute("/emails")({
  validateSearch: parseEmailsSearch,
  head: () => ({ meta: [{ title: "Emails | Cyphersoft CRM" }] }),
  component: EmailsPage,
});
