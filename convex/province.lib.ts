// South African province names for Lead State (the Region filter reads it). Import-free for node tests.
// Lead forms send codes ("free_state", "kwazulu-natal") and older imports use abbreviations ("KZN")
// or "Town, KZN"; everything recognised is stored as one of these names.

export const PROVINCES = [
  "Gauteng",
  "KwaZulu-Natal",
  "Western Cape",
  "Eastern Cape",
  "Free State",
  "Mpumalanga",
  "Limpopo",
  "Northern Cape",
  "North West",
] as const;
export type Province = (typeof PROVINCES)[number];

function key(value: string) {
  return value.toLowerCase().replace(/[^a-z]/g, "");
}

const PROVINCE_BY_KEY = new Map<string, Province>([
  ...PROVINCES.map((province) => [key(province), province] as const),
  ["gp", "Gauteng"],
  ["gauteng", "Gauteng"],
  ["kzn", "KwaZulu-Natal"],
  ["kwazulunatal", "KwaZulu-Natal"],
  ["natal", "KwaZulu-Natal"],
  ["wc", "Western Cape"],
  ["ec", "Eastern Cape"],
  ["fs", "Free State"],
  ["mp", "Mpumalanga"],
  ["lp", "Limpopo"],
  ["nc", "Northern Cape"],
  ["nw", "North West"],
  ["northwest", "North West"],
]);

/** A province from one value ("free_state", "KZN", "Western Cape"), or null. */
export function provinceFor(value: string | null | undefined): Province | null {
  return PROVINCE_BY_KEY.get(key(value ?? "")) ?? null;
}

/**
 * Normalizes a State value. A province on its own becomes its full name; "Durban Central, KZN"
 * becomes { province: "KwaZulu-Natal", town: "Durban Central" }; anything else is returned as it is
 * (province null).
 */
export function normalizeProvince(value: string | null | undefined): {
  state: string;
  province: Province | null;
  town: string;
} {
  const text = (value ?? "").trim();
  const whole = provinceFor(text);
  if (whole) return { state: whole, province: whole, town: "" };
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) {
    const last = provinceFor(parts[parts.length - 1]);
    if (last) return { state: last, province: last, town: parts.slice(0, -1).join(", ") };
  }
  return { state: text, province: null, town: "" };
}
