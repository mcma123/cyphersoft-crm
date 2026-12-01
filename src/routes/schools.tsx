import { createFileRoute } from "@tanstack/react-router";
import { SchoolsPage } from "@/features/schools/ui/schools-page";

export const Route = createFileRoute("/schools")({
  head: () => ({ meta: [{ title: "Schools - Cyphersoft CRM" }] }),
  // `?school=<id>` opens that school (global search and other deep links).
  validateSearch: (search: Record<string, unknown>): { school?: string } =>
    typeof search.school === "string" && search.school ? { school: search.school } : {},
  component: SchoolsPage,
});
