export type SearchableRecord<T> = {
  value: T;
  primary: string;
  fields: readonly unknown[];
  updatedAt: string;
  /** Phone numbers matched by digits, whatever the format (`082 123 4567`, `+27821234567`, …). */
  phones?: readonly unknown[];
  /**
   * Linked to a matched lead or contact (its demo, task, deal, quote…): listed after the direct
   * matches even when its own text doesn't contain the search.
   */
  related?: boolean;
  /** Archived records (leads) are still found, but listed after active records of the same rank. */
  archived?: boolean;
};

/** Rank given to linked records with no direct match: after every direct match (0-3). */
export const RELATED_RANK = 4;

function normalize(value: unknown) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase();
}

/** Digits in national form: `+27 82…`, `0027 82…` and `082…` all become `82…`. */
export function nationalPhoneDigits(value: unknown) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("27") && digits.length >= 11) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

/**
 * The digits to look for when the search looks like a phone number (only digits, spaces and
 * `+ - ( ) .`, with at least 6 digits); otherwise null.
 */
export function phoneSearchKey(query: string) {
  const trimmed = query.trim();
  if (!/^[\d\s+\-().]+$/.test(trimmed)) return null;
  if (trimmed.replace(/\D/g, "").length < 6) return null;
  const key = nationalPhoneDigits(trimmed);
  return key.length >= 5 ? key : null;
}

export function searchRank(
  primary: string,
  fields: readonly unknown[],
  query: string,
  phones: readonly unknown[] = [],
  phoneKey: string | null = phoneSearchKey(query),
) {
  const needle = normalize(query);
  if (!needle) return null;

  if (phoneKey) {
    const numbers = phones.map(nationalPhoneDigits).filter((digits) => digits.length >= 5);
    if (numbers.some((digits) => digits === phoneKey)) return 0;
    if (numbers.some((digits) => digits.includes(phoneKey))) return 2;
  }

  const normalizedPrimary = normalize(primary);
  const normalizedFields = fields.map(normalize).filter(Boolean);
  if (normalizedPrimary === needle) return 0;
  if (normalizedPrimary.startsWith(needle)) return 1;
  if (normalizedFields.some((field) => field.startsWith(needle))) return 2;
  if (normalizedFields.some((field) => field.includes(needle))) return 3;
  return null;
}

export function rankSearchRecords<T>(
  records: readonly SearchableRecord<T>[],
  query: string,
  limit: number,
) {
  const phoneKey = phoneSearchKey(query);
  return records
    .map((record) => ({
      ...record,
      rank:
        searchRank(record.primary, record.fields, query, record.phones, phoneKey) ??
        (record.related ? RELATED_RANK : null),
    }))
    .filter((record): record is typeof record & { rank: number } => record.rank !== null)
    .sort(
      (left, right) =>
        left.rank - right.rank ||
        Number(Boolean(left.archived)) - Number(Boolean(right.archived)) ||
        right.updatedAt.localeCompare(left.updatedAt),
    )
    .slice(0, limit)
    .map((record) => record.value);
}
