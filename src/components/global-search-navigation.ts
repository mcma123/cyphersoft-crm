// Where each global search result opens. Pure so tests cover every type; the record id goes to
// the module's own deep-link param, which opens that record.

export const GLOBAL_SEARCH_TYPES = [
  "lead",
  "deal",
  "organization",
  "contact",
  "quote",
  "invoice",
  "deliveryNote",
  "task",
  "demo",
  "product",
  "account",
] as const;
export type GlobalSearchType = (typeof GLOBAL_SEARCH_TYPES)[number];

export type GlobalSearchResult = {
  id: string;
  type: GlobalSearchType;
  title: string;
  subtitle: string;
};

export type GlobalSearchDestination = { to: string; search: Record<string, string> };

export function globalSearchDestination(result: GlobalSearchResult): GlobalSearchDestination {
  switch (result.type) {
    case "lead":
      return { to: "/leads", search: { lead: result.id } };
    case "deal":
      return { to: "/deals", search: { deal: result.id } };
    case "organization":
      return { to: "/organizations", search: { organization: result.id } };
    case "contact":
      return { to: "/contacts", search: { contact: result.id } };
    case "quote":
      return { to: "/quotes", search: { quote: result.id } };
    case "invoice":
      return { to: "/quotes", search: { section: "invoices", invoice: result.id } };
    case "deliveryNote":
      return { to: "/quotes", search: { section: "deliveryNotes", deliveryNote: result.id } };
    case "task":
      return { to: "/tasks", search: { task: result.id } };
    case "demo":
      return { to: "/demos", search: { demo: result.id } };
    case "product":
      return { to: "/products", search: { product: result.id } };
    case "account":
      // Accounts have no record deep link yet; the list opens filtered to the name.
      return { to: "/accounts", search: { q: result.title } };
  }
}
