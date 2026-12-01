// Reasons a deal or lead was lost (dependency-free; shared with the browser and tests). The live list
// is managed in Settings > Dropdown fields (`crm_dropdown_options`, field "lossReason"); LOSS_REASONS
// is its default and must match DROPDOWN_FIELD_DEFS.lossReason.defaults.
export const LOSS_REASONS = [
  "Price too high",
  "Lost to competitor",
  "Budget constraints",
  "Timing / no decision made",
  "Chose an in-house solution",
  "Not a fit for our offering",
  "Already a customer",
  "Not interested - do not contact requested",
  "No response / lost contact",
  "Incorrect contact details/call blocked",
  "Other",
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
