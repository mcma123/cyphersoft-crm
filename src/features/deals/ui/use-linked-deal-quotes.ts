import { useMemo } from "react";
import { useQuery } from "convex/react";

import { api } from "../../../../convex/_generated/api";
import {
  groupDealQuoteLinks,
  type DealQuoteLink,
} from "@/features/deals/application/deal-quote-links";

export function useLinkedDealQuotes(canViewQuotes: boolean) {
  const links = useQuery(api.quotes.listDealQuoteLinks, canViewQuotes ? {} : "skip");
  const normalizedLinks = (links ?? []) as DealQuoteLink[];
  const byDealId = useMemo(() => groupDealQuoteLinks(normalizedLinks), [links]);

  return {
    byDealId,
    isLoading: canViewQuotes && links === undefined,
  };
}
