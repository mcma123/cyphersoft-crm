import { useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";

const emptySummary = {
  totalProducts: 0,
  activeProducts: 0,
  trackedProducts: 0,
  trackedUnits: 0,
  lowStockCount: 0,
  outOfStockCount: 0,
  nonTrackedCount: 0,
  inventoryValue: 0,
  updatedAt: "",
};

export function useStockReport(canView: boolean) {
  const report = useQuery(api.products.getStockReport, canView ? {} : "skip");

  return {
    isLoading: canView && report === undefined,
    rows: report?.rows ?? [],
    summary: report?.summary ?? emptySummary,
  };
}
