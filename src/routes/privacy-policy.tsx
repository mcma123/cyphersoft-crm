import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPolicyPage } from "@/features/legal/ui/privacy-policy-page";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | Cyphersoft CRM" },
      {
        name: "description",
        content:
          "Privacy information for Cyphersoft CRM and its connected Google and Zoom services.",
      },
    ],
  }),
  component: PrivacyPolicyPage,
});
