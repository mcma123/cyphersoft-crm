import { createFileRoute } from "@tanstack/react-router";
import { ProductsPage } from "@/features/products/ui/products-page";

export const Route = createFileRoute("/products")({
  head: () => ({ meta: [{ title: "Products | Cyphersoft CRM" }] }),
  // `?product=<id>` opens that product (global search and other deep links).
  validateSearch: (search: Record<string, unknown>): { product?: string } =>
    typeof search.product === "string" && search.product ? { product: search.product } : {},
  component: ProductsPage,
});
