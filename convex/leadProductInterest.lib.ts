// Lead "Product Interested": which product a lead asked about, read from its description (lead-form
// text) and tag. Import-free so Convex functions, the browser and node tests share it.

export const PRODUCT_INTEREST_OPTIONS = [
  "Cubroid Coding Blocks",
  "Customised Organization App",
  "Coding & Robotics",
] as const;

export type ProductInterest = (typeof PRODUCT_INTEREST_OPTIONS)[number];

// First match wins. Cubroid lead forms also say "AI Coding", so Cubroid is checked before the
// general Coding & Robotics rule.
const RULES: ReadonlyArray<{ product: ProductInterest; text: RegExp; tag: RegExp }> = [
  {
    product: "Cubroid Coding Blocks",
    text: /cubroid|coding\s*blocks?/i,
    tag: /^cubroid/i,
  },
  {
    product: "Customised Organization App",
    text: /customi[sz]ed\s+organization\s+apps?|organization'?s?\s+apps?\b|app\s+to\s+help\s+with|parent\s+communication|fee\s+management|permission\s+slips|events\s+and\s+organization\s+calendars|\bcptd\b/i,
    tag: /organization\s*apps?/i,
  },
  {
    product: "Coding & Robotics",
    text: /robotic|\bmtiny\b|coding\s+club|coding\s*(?:and|&)\s*robotics/i,
    tag: /coding\s*(?:and|&)\s*robotics|robotic/i,
  },
];

/** The product a lead is interested in, from its description, else its tag; "" when none is named. */
export function productInterestFromText(description: string | null | undefined, tag?: string | null): string {
  const text = String(description ?? "");
  for (const rule of RULES) {
    if (rule.text.test(text)) return rule.product;
  }
  const tagText = String(tag ?? "").trim();
  if (tagText) {
    for (const rule of RULES) {
      if (rule.tag.test(tagText)) return rule.product;
    }
  }
  return "";
}

export const MAX_PRODUCT_INTERESTS = 20;

const interestKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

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
