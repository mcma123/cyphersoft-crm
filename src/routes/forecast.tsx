import { createFileRoute } from "@tanstack/react-router";
import { ForecastPage } from "@/features/forecast/ui/forecast-page";

export const Route = createFileRoute("/forecast")({
  head: () => ({ meta: [{ title: "Forecast - Cyphersoft CRM" }] }),
  component: ForecastPage,
});
