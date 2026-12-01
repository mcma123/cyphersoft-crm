// Reasons a deal or lead was lost (dependency-free; shared with the browser and tests). The live list
// is managed in Settings > Dropdown fields (`crm_dropdown_options`, field "lossReason"); LOSS_REASONS
// is its default and must match DROPDOWN_FIELD_DEFS.lossReason.defaults.
export const LOSS_REASONS = [
  "Do not offer C&R as a subject",
  "Lost to competitor",
  "Budget constraints",
  "Moved to next year budget",
  "Declined by Head Office",
  "AI training is done internally/Microsoft/Department/other",
  "Have purchased with us",
  "Not interested - do not contact requested",
  "Company looking to partner with SYS",
  "Potential Foundation recipient",
  "Incorrect contact details/call blocked",
] as const;

export type LossReason = (typeof LOSS_REASONS)[number];

export function isLossReason(value: string, options: readonly string[] = LOSS_REASONS) {
  return options.includes(value);
}

/**
 * Accepts a listed reason, empty (clears), or the record's unchanged legacy free-text value so
 * historic reasons survive unrelated edits. Anything else is rejected.
 */
export function normalizeLossReason(
  value: string | undefined,
  previous?: string,
  options: readonly string[] = LOSS_REASONS,
) {
  const reason = (value ?? "").trim();
  if (!reason || isLossReason(reason, options)) return { ok: true as const, value: reason };
  if (previous !== undefined && reason === previous.trim()) return { ok: true as const, value: reason };
  return { ok: false as const, error: "Choose a loss reason from the list." };
}

/** Dropdown options: the listed reasons, plus a record's legacy free-text reason so it stays visible. */
export function lossReasonOptions(current?: string, options: readonly string[] = LOSS_REASONS): string[] {
  const legacy = current?.trim();
  return legacy && !isLossReason(legacy, options) ? [legacy, ...options] : [...options];
}
