// Lead contact counters after logged calls. Import-free for node tests.

/**
 * Logged calls are contact: the count goes up by the calls made and the first contact date is set
 * the first time (it never moves later). `contactDate` is the workspace-local label used for leads.
 */
export function contactCountAfterCall(
  lead: { numberOfTimesContacted?: number; firstContactDate?: string },
  calls: number,
  contactDate: string,
) {
  return {
    numberOfTimesContacted: (lead.numberOfTimesContacted ?? 0) + calls,
    firstContactDate: lead.firstContactDate?.trim() || contactDate,
  };
}

/**
 * A note that says the lead was WhatsApped ("WhatsApped the operations manager", "sent a whats app") counts
 * as contact: it sets Last Contact Date and moves an uncontacted lead to 10%.
 */
export function noteMentionsWhatsApp(text: string) {
  return /whats\s*-?\s*app/i.test(text);
}
