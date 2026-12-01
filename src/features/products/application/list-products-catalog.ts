import type { ProductRepository } from "@/features/products/ports/product-repository";

export function listProductsCatalog(productRepository: ProductRepository) {
  const products = productRepository.list();

  return {
    featuredProducts: products.slice(0, 3),
    products,
  };
}
