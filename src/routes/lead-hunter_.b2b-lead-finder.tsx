import { createFileRoute } from "@tanstack/react-router";
import { B2bLeadFinderPage } from "@/features/lead-hunter/ui/b2b-lead-finder-page";

export const Route = createFileRoute("/lead-hunter_/b2b-lead-finder")({
  component: B2bLeadFinderPage,
});
