import assert from "node:assert/strict";
import test from "node:test";

import { deductTrackedStockForDelivery, restoreTrackedStockForDelivery } from "../convex/productStock.lib.ts";

function createContext(
  products: Record<
    string,
    {
      name: string;
      stockMode: "Tracked" | "Unlimited" | "On request" | "Out of stock";
      stockQuantity: number;
    }
  >,
) {
  const patches: Array<{ id: string; value: Record<string, unknown> }> = [];
  return {
    context: {
      db: {
        get: async (id: string) => products[id] ?? null,
        patch: async (id: string, value: Record<string, unknown>) => {
          patches.push({ id, value });
        },
      },
    },
    patches,
  };
}

test("delivery stock deduction aggregates tracked lines and skips unlimited stock", async () => {
  const { context, patches } = createContext({
    tracked: { name: "Tracked kit", stockMode: "Tracked", stockQuantity: 10 },
    unlimited: { name: "Training", stockMode: "Unlimited", stockQuantity: 0 },
  });

  const deductions = await deductTrackedStockForDelivery(
    context as never,
    [
      { productId: "tracked" as never, productName: "Tracked kit", quantity: 2 },
      { productId: "tracked" as never, productName: "Tracked kit", quantity: 3 },
      { productId: "unlimited" as never, productName: "Training", quantity: 1 },
    ],
    "user" as never,
    "2026-09-11T12:00:00.000Z",
  );

  assert.deepEqual(deductions, [
    {
      productId: "tracked",
      productName: "Tracked kit",
      quantity: 5,
      remainingQuantity: 5,
    },
  ]);
  assert.equal(patches.length, 1);
  assert.equal(patches[0]?.id, "tracked");
  assert.equal(patches[0]?.value.stockQuantity, 5);
});

test("insufficient tracked stock rejects the whole deduction before patching", async () => {
  const { context, patches } = createContext({
    tracked: { name: "Tracked kit", stockMode: "Tracked", stockQuantity: 2 },
  });

  await assert.rejects(
    deductTrackedStockForDelivery(
      context as never,
      [{ productId: "tracked" as never, productName: "Tracked kit", quantity: 3 }],
      "user" as never,
      "2026-09-11T12:00:00.000Z",
    ),
    /Insufficient stock for Tracked kit/,
  );
  assert.deepEqual(patches, []);
});

test("restoring delivered stock adds tracked quantities back and skips other or deleted products", async () => {
  const { context, patches } = createContext({
    workbook: { name: "Workbook", stockMode: "Tracked", stockQuantity: 4 },
    ebook: { name: "E-book", stockMode: "Unlimited", stockQuantity: 0 },
  });
  const restored = await restoreTrackedStockForDelivery(
    context as never,
    [
      { productId: "workbook" as never, productName: "Workbook", quantity: 2 },
      { productId: "workbook" as never, productName: "Workbook", quantity: 1 },
      { productId: "ebook" as never, productName: "E-book", quantity: 5 },
      { productId: "gone" as never, productName: "Old", quantity: 1 },
    ],
    "user" as never,
    "2026-10-23T08:00:00.000Z",
  );
  assert.deepEqual(restored.map((line) => [line.productId, line.quantity, line.remainingQuantity]), [["workbook", 3, 7]]);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].value.stockQuantity, 7);
});
