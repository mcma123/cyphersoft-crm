// Products whose price is negotiated per deal ("Customised App"): the catalog price is not used;
// the salesperson types the unit price on each quote line. Shared by Convex and the browser.

const NEGOTIATED_PRICE_CATEGORY_KEYS = new Set(["customised app"]);

function categoryKey(category: string | undefined | null) {
  return (category ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/customized/g, "customised");
}

/** True for the "Customised App" category, in any case and in either spelling (s/z). */
export function isNegotiatedPriceCategory(category: string | undefined | null) {
  return NEGOTIATED_PRICE_CATEGORY_KEYS.has(categoryKey(category));
}

function roundToCents(value: number) {
  return Math.round(value * 100) / 100;
}

/**
 * The unit price stored on a quote line.
 * - Normal products always use the catalog price; a price sent by the client is ignored.
 * - Negotiated products use the typed price, else the price already saved on the line.
 * Throws an Error with a user-facing message when a negotiated price is missing or invalid.
 */
export function resolveQuoteLineUnitPrice(
  product: { name: string; priceZar: number; category?: string },
  requestedPriceZar?: number | null,
  savedPriceZar?: number | null,
) {
  if (!isNegotiatedPriceCategory(product.category)) {
    return product.priceZar;
  }
  const price = requestedPriceZar ?? savedPriceZar;
  if (price === undefined || price === null) {
    throw new Error(`Enter the negotiated price for ${product.name}.`);
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`The price for ${product.name} must be greater than 0.`);
  }
  return roundToCents(price);
}
