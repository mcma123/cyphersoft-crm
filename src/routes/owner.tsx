import { createFileRoute } from "@tanstack/react-router";

import { OwnerPage } from "@/features/owner/ui/owner-page";

export const Route = createFileRoute("/owner")({
  head: () => ({ meta: [{ title: "Owner Portal - Cyphersoft CRM" }] }),
  component: OwnerPage,
});
