import { createFileRoute } from "@tanstack/react-router";
import { TermsOfServicePage } from "@/features/legal/ui/terms-of-service-page";

export const Route = createFileRoute("/terms-of-service")({
  head: () => ({
    meta: [
      { title: "Terms of Service | Cyphersoft CRM" },
      {
        name: "description",
        content: "Terms governing access to and use of Cyphersoft CRM.",
      },
    ],
  }),
  component: TermsOfServicePage,
});
