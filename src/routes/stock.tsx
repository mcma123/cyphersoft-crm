import { createFileRoute } from "@tanstack/react-router";

import { StockReportPage } from "@/features/stock/ui/stock-report-page";

export const Route = createFileRoute("/stock")({
  head: () => ({ meta: [{ title: "Stock Report | Cyphersoft CRM" }] }),
  component: StockReportPage,
});
