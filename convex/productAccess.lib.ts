// Who may view the product catalog. Shared by products.ts and the app-shell global search.
export function canViewProductCatalog(profileKey: string) {
  return [
    "sales_only",
    "sales_plus_development",
    "sales_manager",
    "admin",
    "product_stock_manager",
  ].includes(profileKey);
}
