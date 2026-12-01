// Lead "Product Interested": which configured products a lead asked about, read from its description
// (lead-form text) and tag. Import-free so Convex functions, the browser and node tests share it.

const interestKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The configured product a lead is interested in, read from its description, else its tag: the
 * longest option whose name appears in the text (case/spacing-insensitive). "" when none is named or
 * no options are configured. Options are the managed "Product Interested" list plus Active catalogue
 * products (dropdownOptions.loadProductInterestOptions).
 */
export function productInterestFromText(
  description: string | null | undefined,
  tag: string | null | undefined,
  options: readonly string[],
): string {
  const candidates = options
    .map((option) => ({ option: option.replace(/\s+/g, " ").trim(), key: interestKey(option) }))
    .filter((candidate) => candidate.key.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  for (const source of [description, tag]) {
    const text = interestKey(String(source ?? ""));
    if (!text) continue;
    const match = candidates.find((candidate) => text.includes(candidate.key));
    if (match) return match.option;
  }
  return "";
}

export const MAX_PRODUCT_INTERESTS = 20;

/**
 * Every product a lead is interested in: `productsInterested`, else the legacy single
 * `productInterested`, else none. Trimmed and deduplicated (case-insensitive), first spelling kept.
 */
export function leadProductInterests(lead: {
  productsInterested?: readonly string[] | null;
  productInterested?: string | null;
}): string[] {
  const values = lead.productsInterested?.length ? lead.productsInterested : [lead.productInterested ?? ""];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const name = String(raw ?? "").replace(/\s+/g, " ").trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

/**
 * A manual product list: each value must be one of `options` (matched case/spacing-insensitively and
 * stored with the listed spelling), or one the lead already had so unrelated edits don't fail.
 * Deduplicated, at most MAX_PRODUCT_INTERESTS.
 */
export function normalizeProductInterests(
  values: readonly string[],
  options: readonly string[],
  previous: readonly string[] = [],
): { ok: true; value: string[] } | { ok: false; error: string } {
  const listed = new Map<string, string>();
  for (const option of [...previous, ...options]) {
    const key = interestKey(option);
    if (key) listed.set(key, option.replace(/\s+/g, " ").trim());
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const key = interestKey(String(value ?? ""));
    if (!key || seen.has(key)) continue;
    const name = listed.get(key);
    if (!name) return { ok: false, error: `"${String(value).trim()}" is not a listed product. Add it first.` };
    seen.add(key);
    result.push(name);
  }
  if (result.length > MAX_PRODUCT_INTERESTS) {
    return { ok: false, error: `Choose at most ${MAX_PRODUCT_INTERESTS} products.` };
  }
  return { ok: true, value: result };
}

/** True when any of the lead's products matches `value` (case/spacing-insensitive). */
export function leadHasProductInterest(
  lead: { productsInterested?: readonly string[] | null; productInterested?: string | null },
  value: string,
) {
  const key = interestKey(value);
  return Boolean(key) && leadProductInterests(lead).some((name) => interestKey(name) === key);
}
