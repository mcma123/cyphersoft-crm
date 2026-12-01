import { createFileRoute } from "@tanstack/react-router";
import { TrackerPage, type TrackerSearch } from "@/features/tracker/ui/tracker-page";

export const Route = createFileRoute("/tracker")({
  validateSearch: (search: Record<string, unknown>): TrackerSearch => ({
    ...(typeof search.userId === "string" ? { userId: search.userId } : {}),
  }),
  head: () => ({ meta: [{ title: "Tracker | Cyphersoft CRM" }] }),
  component: TrackerRoute,
});

function TrackerRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return <TrackerPage search={search} onNavigate={(next) => navigate({ search: next })} />;
}
