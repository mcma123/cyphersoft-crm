import { createFileRoute } from "@tanstack/react-router";
import { GoogleAnalyticsIntelligencePage } from "@/features/lead-intelligence/ui/google-analytics-intelligence-page";

export const Route = createFileRoute("/lead-intelligence_/google-analytics")({
  head: () => ({ meta: [{ title: "Google Analytics Intelligence - Cyphersoft CRM" }] }),
  component: GoogleAnalyticsIntelligencePage,
});
