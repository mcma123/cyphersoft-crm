import {
  parseQuoteWorkspaceSearch,
  type QuoteWorkspaceSearch,
  type QuoteWorkspaceSection,
} from "../../quotes/application/quote-workspace-navigation.ts";

export type DealsWorkspaceSearch = {
  create?: "1";
  deal?: string;
  section?: "quotes";
  quoteSection?: QuoteWorkspaceSection;
  quote?: string;
  opportunity?: string;
  organization?: string;
  // Deal whose drawer was open when a quote was viewed; closing the preview returns to it.
  returnDeal?: string;
  // Opens All Deals filtered to this status (dashboard Won/Lost Deals cards), then clears itself.
  status?: string;
};

export function parseDealsWorkspaceSearch(search: Record<string, unknown>): DealsWorkspaceSearch {
  const quotes = parseQuoteWorkspaceSearch({ ...search, section: search.quoteSection });
  return {
    ...(search.create === "1" ? { create: "1" as const } : {}),
    ...(typeof search.deal === "string" ? { deal: search.deal } : {}),
    ...(typeof search.status === "string" && search.status.trim()
      ? { status: search.status.trim() }
      : {}),
    ...(search.section === "quotes"
      ? {
          section: "quotes" as const,
          quoteSection: quotes.section,
          quote: quotes.quote,
          opportunity: quotes.opportunity,
          organization: quotes.organization,
          ...(typeof search.returnDeal === "string" ? { returnDeal: search.returnDeal } : {}),
        }
      : {}),
  };
}

export function toDealsQuoteSearch(
  search: QuoteWorkspaceSearch,
  returnDeal?: string,
): DealsWorkspaceSearch {
  return {
    section: "quotes",
    quoteSection: search.section ?? "quotes",
    quote: search.quote,
    opportunity: search.opportunity,
    organization: search.organization,
    ...(returnDeal ? { returnDeal } : {}),
  };
}

export function getDealsQuoteSearch(search: DealsWorkspaceSearch): QuoteWorkspaceSearch {
  return {
    section: search.quoteSection ?? "quotes",
    quote: search.quote,
    opportunity: search.opportunity,
    organization: search.organization,
  };
}
