import { calculateStoredQuotePricing } from "./quoteReview.lib";

export type QuotedProduct = { productId: string; name: string; quantity: number; lineTotalZar: number };
export function quotedProducts(items: Array<{ productId: string; productName: string; quantity: number; lineTotalZar: number }>): QuotedProduct[] {
  const products = new Map<string, QuotedProduct>();
  for (const item of items) {
    const current = products.get(item.productId);
    products.set(item.productId, { productId: item.productId, name: item.productName,
      quantity: (current?.quantity ?? 0) + item.quantity, lineTotalZar: (current?.lineTotalZar ?? 0) + item.lineTotalZar });
  }
  return [...products.values()].sort((a, b) => b.lineTotalZar - a.lineTotalZar || a.productId.localeCompare(b.productId));
}

export function latestOpportunityQuote<T extends { _id: string; lastSentAt?: string; importSource?: string; createdAt: string }>(quotes: T[]): T | null {
  return [...quotes].filter(q => q.lastSentAt || q.importSource === "legacy_pdf")
    .sort((a, b) => (b.lastSentAt ?? b.createdAt).localeCompare(a.lastSentAt ?? a.createdAt) || b._id.localeCompare(a._id))[0] ?? null;
}
export { calculateStoredQuotePricing };
