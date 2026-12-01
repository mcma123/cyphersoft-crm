import { createFileRoute } from "@tanstack/react-router";
import { DemosPage } from "@/features/demos/ui/demos-page";

export const Route = createFileRoute("/demos")({
  head: () => ({ meta: [{ title: "Demos - Cyphersoft CRM" }] }),
  // `?demo=<id>` opens that demo (global search and other deep links).
  validateSearch: (search: Record<string, unknown>): { demo?: string } =>
    typeof search.demo === "string" && search.demo ? { demo: search.demo } : {},
  component: DemosPage,
});
