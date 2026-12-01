import type { CreateProductCommand } from "@/features/products/domain/product";
import type { ProductRepository } from "@/features/products/ports/product-repository";

function createProductId() {
  return `prd_${Math.random().toString(36).slice(2, 10)}`;
}

export function createProduct(
  command: CreateProductCommand,
  productRepository: ProductRepository,
) {
  const name = command.name.trim();
  const sku = command.sku.trim();
  const category = command.category.trim();
  const price = Number.parseFloat(command.price);

  if (!name || !sku || !category) {
    throw new Error("Name, SKU, and category are required.");
  }

  if (!Number.isFinite(price) || price < 0) {
    throw new Error("Price must be a valid positive number.");
  }

  const product = {
    id: createProductId(),
    sku,
    name,
    category,
    price,
    currency: "ZAR",
    stockPolicy: (command.stock || "Unlimited") as "Unlimited" | "On request" | "Out of stock",
    status: (command.status || "Active") as "Active" | "Draft" | "Archived",
  };

  productRepository.save(product);
  return product;
}
