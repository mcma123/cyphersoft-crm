import { createFileRoute } from "@tanstack/react-router";
import { DevWorkPage } from "@/features/dev-work/ui/dev-work-page";

export const Route = createFileRoute("/dev-work")({
  head: () => ({ meta: [{ title: "Dev Work | Cyphersoft CRM" }] }),
  component: DevWorkPage,
});
