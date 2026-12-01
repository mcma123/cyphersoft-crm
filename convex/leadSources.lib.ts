// Lead sources (dependency-free; shared with the browser and tests). The live list is managed in
// Settings > Dropdown fields (`crm_dropdown_options`, field "leadSource"); LEAD_SOURCES is its default
// and must match DROPDOWN_FIELD_DEFS.leadSource.defaults. Every rule takes the current `options`.
export const LEAD_SOURCES = [
  "Meta",
  "Google ads",
  "Website Lead",
  "Cold call",
  "Email outreach",
  "Expo/Event",
  "Internal Referral",
  "External Referral",
  "Drop-off",
  "Existing Contact",
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

const sourceKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

// Retired sources merged into Meta (applied only while Meta is listed).
const ALIASES: Record<string, string> = {
  facebook: "meta",
  instagram: "meta",
  facebookads: "meta",
  instagramads: "meta",
  metaads: "meta",
};

export function isLeadSource(value: string, options: readonly string[] = LEAD_SOURCES) {
  return options.includes(value);
}

/**
 * Spelling variants of a listed source ("Drop off", "drop-off", "Drop-Off") resolve to the listed
 * value so filters show one option; the retired Facebook and Instagram sources resolve to Meta.
 * Anything unlisted is returned trimmed and unchanged.
 */
export function canonicalLeadSource(value: string | undefined, options: readonly string[] = LEAD_SOURCES) {
  const source = (value ?? "").trim();
  if (!source) return source;
  const key = sourceKey(source);
  const byKey = (target: string) => options.find((option) => sourceKey(option) === target);
  return byKey(key) ?? (ALIASES[key] ? byKey(ALIASES[key]) : undefined) ?? source;
}

/**
 * Accepts a listed source (or a spelling variant of one), empty (the server falls back to its default), or the record's
 * unchanged legacy free-text source so historic values survive unrelated edits.
 */
export function normalizeLeadSource(
  value: string | undefined,
  previous?: string,
  options: readonly string[] = LEAD_SOURCES,
) {
  const source = canonicalLeadSource(value, options);
  if (!source || isLeadSource(source, options)) return { ok: true as const, value: source };
  if (previous !== undefined && source === previous.trim()) return { ok: true as const, value: source };
  return { ok: false as const, error: "Choose a lead source from the list." };
}

/** Dropdown options: the listed sources, plus a record's legacy source so it stays visible. */
export function leadSourceOptions(current?: string, options: readonly string[] = LEAD_SOURCES): string[] {
  const legacy = current?.trim();
  return legacy && !isLeadSource(legacy, options) ? [legacy, ...options] : [...options];
}
