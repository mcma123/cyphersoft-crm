import type { Product } from "@/features/products/domain/product";
import type { ProductRepository } from "@/features/products/ports/product-repository";
import { products as seedProducts } from "@/lib/mock-data";

export function createSeedProducts(): Product[] {
  return seedProducts.map((product) => ({
    id: product.id,
    sku: product.sku,
    name: product.name,
    category: product.category,
    price: product.price,
    currency: product.currency,
    stockPolicy: product.stock as "Unlimited" | "On request" | "Out of stock",
    status: product.status as "Active" | "Draft" | "Archived",
  }));
}

export class InMemoryProductRepository implements ProductRepository {
  constructor(
    private readonly getProducts: () => Product[],
    private readonly setProducts: (updater: (current: Product[]) => Product[]) => void,
  ) {}

  list() {
    return this.getProducts();
  }

  save(product: Product) {
    this.setProducts((current) => [product, ...current]);
  }
}
