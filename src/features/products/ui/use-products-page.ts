import { useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

function parseNumber(value: string | undefined) {
  if (!value?.trim()) {
    return 0;
  }

  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const EMPTY_PRODUCTS: never[] = [];

export function useProductsPage(canView: boolean) {
  const catalog = useQuery(api.products.getCatalog, canView ? {} : "skip");
  const ensureSeedData = useMutation(api.products.ensureSeedData);
  const createProductMutation = useMutation(api.products.createProduct);
  const updateProductMutation = useMutation(api.products.updateProduct);
  const deleteProductMutation = useMutation(api.products.deleteProduct);
  const deleteProductsMutation = useMutation(api.products.deleteProducts);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData().catch(() => {});
  }, [canView, ensureSeedData]);

  return {
    featuredProducts: catalog?.featuredProducts ?? [],
    lowStockProducts: catalog?.lowStockProducts ?? [],
    summary: catalog?.summary ?? {
      totalProducts: 0,
      lowStockCount: 0,
      outOfStockCount: 0,
      trackedProducts: 0,
    },
    products: catalog?.products ?? EMPTY_PRODUCTS,
    createProduct: (values: Record<string, string>) =>
      createProductMutation({
        sku: values.sku?.trim() ?? "",
        name: values.name?.trim() ?? "",
        category: values.category?.trim() ?? "",
        priceZar: parseNumber(values.price),
        currency: "ZAR",
        stockMode: values.stockMode?.trim() ?? "Tracked",
        stockQuantity: parseNumber(values.stockQuantity),
        lowStockThreshold: parseNumber(values.lowStockThreshold),
        status: values.status?.trim() ?? "Active",
        description: values.description?.trim() ?? "",
      }),
    updateProduct: (productId: string, values: Record<string, string>) =>
      updateProductMutation({
        productId: productId as never,
        sku: values.sku?.trim() ?? "",
        name: values.name?.trim() ?? "",
        category: values.category?.trim() ?? "",
        priceZar: parseNumber(values.price),
        currency: "ZAR",
        stockMode: values.stockMode?.trim() ?? "Tracked",
        stockQuantity: parseNumber(values.stockQuantity),
        lowStockThreshold: parseNumber(values.lowStockThreshold),
        status: values.status?.trim() ?? "Active",
        description: values.description?.trim() ?? "",
      }),
    deleteProduct: (productId: string) =>
      deleteProductMutation({
        productId: productId as never,
      }),
    // Backend accepts at most 100 ids per call; larger selections are sent in batches.
    deleteProducts: async (productIds: string[]) => {
      let deleted = 0;
      for (let index = 0; index < productIds.length; index += 100) {
        deleted += (
          await deleteProductsMutation({ productIds: productIds.slice(index, index + 100) as never })
        ).deleted;
      }
      return { deleted };
    },
  };
}
