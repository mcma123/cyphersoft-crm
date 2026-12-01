import {
  DEFAULT_LIST_SORT,
  NAME_OPTION,
  RECENTLY_ADDED_OPTION,
  RECENTLY_UPDATED_OPTION,
  sortRecords,
  type ListSort,
  type SortAccessors,
  type SortOption,
} from "../../../../convex/listSort.lib.ts";

// Client-side Products table sort; getCatalog already returns the whole catalog.

export type SortableProduct = {
  id: string;
  sku: string;
  name: string;
  price: number;
  stockMode: string;
  stockQuantity: number;
  createdAt?: string | null;
  updatedAt: string;
};

export const PRODUCT_SORT_OPTIONS: readonly SortOption[] = [
  RECENTLY_UPDATED_OPTION,
  RECENTLY_ADDED_OPTION,
  NAME_OPTION,
  { key: "priceZar", label: "Price", kind: "number", defaultDir: "desc" },
  { key: "stockQuantity", label: "Stock quantity", kind: "number", defaultDir: "desc" },
  { key: "sku", label: "SKU", kind: "text", defaultDir: "asc" },
];
export const DEFAULT_PRODUCT_SORT: ListSort = DEFAULT_LIST_SORT;

const productAccessors: SortAccessors<SortableProduct> = {
  updatedAt: (product) => product.updatedAt,
  createdAt: (product) => product.createdAt,
  name: (product) => product.name,
  priceZar: (product) => product.price,
  // Only Tracked products have a meaningful quantity; other stock modes sort last.
  stockQuantity: (product) => (product.stockMode === "Tracked" ? product.stockQuantity : null),
  sku: (product) => product.sku,
};

export function sortProducts<T extends SortableProduct>(products: readonly T[], sort: ListSort): T[] {
  return sortRecords(products, sort, PRODUCT_SORT_OPTIONS, productAccessors as SortAccessors<T>);
}
