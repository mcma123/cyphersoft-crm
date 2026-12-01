export type ProductStatus = "Active" | "Draft" | "Archived";
export type ProductStockPolicy = "Unlimited" | "On request" | "Out of stock";

export type Product = {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  currency: string;
  stockPolicy: ProductStockPolicy;
  status: ProductStatus;
};

export type CreateProductCommand = {
  name: string;
  sku: string;
  category: string;
  price: string;
  stock?: string;
  status?: string;
};
