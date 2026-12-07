import { createFileRoute } from "@tanstack/react-router";
import { GoogleMapsScraperPage } from "@/features/lead-hunter/ui/google-maps-scraper-page";

export const Route = createFileRoute("/lead-hunter_/google-maps")({
  component: GoogleMapsScraperPage,
});
