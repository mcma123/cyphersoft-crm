import type { Product } from "@/features/products/domain/product";

export interface ProductRepository {
  list(): Product[];
  save(product: Product): void;
}
