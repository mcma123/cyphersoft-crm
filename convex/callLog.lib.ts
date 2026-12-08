// Click-to-call: call outcomes and how a logged call reads in the activity history. Pure, shared by
// the browser (Log call dialog) and tests.
import { normalizeWhatsAppNumber } from "./whatsapp.lib.ts";

export const CALL_OUTCOMES = [
  { value: "connected", label: "Spoke to them" },
  { value: "no_answer", label: "No answer" },
  { value: "voicemail", label: "Left a voicemail" },
  { value: "busy", label: "Busy / declined" },
  { value: "call_back", label: "Asked to call back" },
  { value: "wrong_number", label: "Wrong number" },
] as const;

export type CallOutcome = (typeof CALL_OUTCOMES)[number]["value"];

export function callOutcomeLabel(outcome: CallOutcome) {
  return CALL_OUTCOMES.find((option) => option.value === outcome)?.label ?? outcome;
}

/** "Call · No answer · 082 555 1234" plus the typed note on the next line. */
export function callLogNote(input: { outcome: CallOutcome; note?: string; number?: string }) {
  const heading = ["Call", callOutcomeLabel(input.outcome), input.number?.trim()].filter(Boolean).join(" · ");
  const note = input.note?.trim();
  return note ? `${heading}\n${note}` : heading;
}

/**
 * A tel: link the computer's dialler understands (3CX, a softphone, Teams or Phone Link): SA numbers
 * in international form (+27…), anything else with only digits and a leading +.
 */
export function telHref(value: string | null | undefined): string | null {
  const international = normalizeWhatsAppNumber(value);
  if (international) return `tel:+${international}`;
  const digits = value?.replace(/[^\d+]/g, "") ?? "";
  return digits.replace(/\D/g, "").length >= 3 ? `tel:${digits}` : null;
}

export type DialableNumber = { label: string; value: string; href: string };

/** The record's numbers that can be dialled, mobile first, without duplicates. */
export function dialableNumbers(numbers: Array<{ label: string; value?: string | null }>): DialableNumber[] {
  const result: DialableNumber[] = [];
  for (const number of numbers) {
    const value = number.value?.trim();
    const href = telHref(value);
    if (!value || !href || result.some((existing) => existing.href === href)) continue;
    result.push({ label: number.label, value, href });
  }
  return result;
}
