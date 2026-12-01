import type { FieldDef } from "@/components/entity-form-dialog";

export const productFormFields: FieldDef[] = [
  { name: "name", label: "Product name", required: true, placeholder: "e.g. Robot Kit" },
  { name: "sku", label: "SKU", required: true, placeholder: "e.g. sys-prd" },
  { name: "category", label: "Category", type: "text", required: true, placeholder: "e.g. Foundation Phase" },
  { name: "price", label: "Price (ZAR)", type: "number", required: true, placeholder: "e.g. 500" },
  { name: "stock", label: "Stock", type: "select", options: ["Unlimited", "On request", "Out of stock"] },
  { name: "status", label: "Status", type: "select", options: ["Active", "Draft", "Archived"] },
];
