import { ConvexError } from "convex/values";

import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

export type DeliveryStockLine = {
  productId: Id<"crm_products">;
  productName: string;
  quantity: number;
};

export async function deductTrackedStockForDelivery(
  ctx: MutationCtx,
  lines: DeliveryStockLine[],
  actorUserId: Id<"users">,
  occurredAt: string,
) {
  const quantities = new Map<
    Id<"crm_products">,
    { productId: Id<"crm_products">; productName: string; quantity: number }
  >();

  for (const line of lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new ConvexError(`Delivery quantity for ${line.productName} must be greater than 0.`);
    }
    const existing = quantities.get(line.productId);
    quantities.set(line.productId, {
      productId: line.productId,
      productName: line.productName,
      quantity: (existing?.quantity ?? 0) + line.quantity,
    });
  }

  const deductions: Array<{
    productId: Id<"crm_products">;
    productName: string;
    quantity: number;
    remainingQuantity: number;
  }> = [];

  for (const line of quantities.values()) {
    const product = await ctx.db.get(line.productId);
    // Deleted products have no stock to track; the document line keeps its own snapshot.
    if (!product) continue;
    if (product.stockMode === "Out of stock") {
      throw new ConvexError(`${product.name} is marked out of stock and cannot be delivered.`);
    }
    if (product.stockMode !== "Tracked") {
      continue;
    }
    if (!Number.isInteger(line.quantity)) {
      throw new ConvexError(`Tracked stock quantity for ${product.name} must be a whole number.`);
    }
    if (product.stockQuantity < line.quantity) {
      throw new ConvexError(
        `Insufficient stock for ${product.name}. ${product.stockQuantity} available, ${line.quantity} required.`,
      );
    }
    deductions.push({
      productId: line.productId,
      productName: product.name,
      quantity: line.quantity,
      remainingQuantity: product.stockQuantity - line.quantity,
    });
  }

  for (const deduction of deductions) {
    await ctx.db.patch(deduction.productId, {
      stockQuantity: deduction.remainingQuantity,
      updatedAt: occurredAt,
      updatedByUserId: actorUserId,
    });
  }

  return deductions;
}

/**
 * Puts delivered quantities back (a delivery note line removed, or an invoice reverted/deleted).
 * Only Tracked products change; products that no longer exist are skipped.
 */
export async function restoreTrackedStockForDelivery(
  ctx: MutationCtx,
  lines: DeliveryStockLine[],
  actorUserId: Id<"users">,
  occurredAt: string,
) {
  const quantities = new Map<Id<"crm_products">, DeliveryStockLine>();
  for (const line of lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) continue;
    const existing = quantities.get(line.productId);
    quantities.set(line.productId, { ...line, quantity: (existing?.quantity ?? 0) + line.quantity });
  }
  const restored: Array<{
    productId: Id<"crm_products">;
    productName: string;
    quantity: number;
    remainingQuantity: number;
  }> = [];
  for (const line of quantities.values()) {
    const product = await ctx.db.get(line.productId);
    if (!product || product.stockMode !== "Tracked") continue;
    const remainingQuantity = product.stockQuantity + line.quantity;
    await ctx.db.patch(line.productId, {
      stockQuantity: remainingQuantity,
      updatedAt: occurredAt,
      updatedByUserId: actorUserId,
    });
    restored.push({ productId: line.productId, productName: product.name, quantity: line.quantity, remainingQuantity });
  }
  return restored;
}
