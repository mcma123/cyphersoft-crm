// 80% and 100% follow the invoice: 80% (Proforma invoice) means a quote was approved as an invoice,
// 100% (Closed won) means a Sales Manager marked that invoice paid (quotes.ts). Neither is picked by
// hand without that document; deals already there may stay. Dependency-free for browser and tests.

export const PROFORMA_PROBABILITY = 80;
export const CLOSED_WON_PROBABILITY = 100;

export const MANUAL_PROFORMA_ERROR =
  "80% (Proforma invoice) is set automatically when the deal's approved quote is approved as an invoice. Convert the quote to an invoice in Quotes instead.";

export const MANUAL_CLOSED_WON_ERROR =
  "100% (Closed won) is set automatically when a Sales Manager marks the deal's invoice as paid. Mark the invoice paid in Quotes > Invoices instead.";

/** True when a manual change would move a deal onto 80% (needs an unpaid proforma invoice). */
export function isManualProformaChange(next: number, current: number | undefined) {
  return next === PROFORMA_PROBABILITY && current !== PROFORMA_PROBABILITY;
}

/** True when a manual change would move a deal onto 100% (needs a paid invoice). */
export function isManualClosedWonChange(next: number, current: number | undefined) {
  return next === CLOSED_WON_PROBABILITY && current !== CLOSED_WON_PROBABILITY;
}

/** Probabilities a person may pick from a list, given the deal's current one. */
export function isManualProbabilityChoice(value: number, current: number | undefined) {
  return !isManualProformaChange(value, current) && !isManualClosedWonChange(value, current);
}
