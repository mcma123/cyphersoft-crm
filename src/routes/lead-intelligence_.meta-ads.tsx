import { createFileRoute } from "@tanstack/react-router";
import { MetaAdsIntelligencePage } from "@/features/lead-intelligence/ui/meta-ads-intelligence-page";

export const Route = createFileRoute("/lead-intelligence_/meta-ads")({
  component: MetaAdsIntelligencePage,
});
