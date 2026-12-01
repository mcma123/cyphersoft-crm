// Leads "Email follow-up": bulk-emailed leads at 10% (Contacted) that have not booked a meeting, so
// they can be sent a follow-up from Emails > Send. Computed from records, never stored. Import-free
// so Convex functions, the browser and node tests share it.

export const EMAIL_FOLLOW_UP_VALUES = ["Emailed once – no booking", "Followed up – no booking"] as const;
export type EmailFollowUpValue = (typeof EMAIL_FOLLOW_UP_VALUES)[number];

/** A demo in one of these states means the lead booked; Cancelled and No-show do not. */
const BOOKED_DEMO_STATUSES = new Set(["Scheduled", "Rescheduled", "Completed"]);

export function isBookingDemo(status: string) {
  return BOOKED_DEMO_STATUSES.has(status);
}

/**
 * "" unless the lead got at least one bulk email, sits at 10% and has not booked; then whether it has
 * had one bulk email or a follow-up (two or more).
 */
export function emailFollowUpStatus(input: {
  bulkEmailsSent: number;
  probability: number | null | undefined;
  booked: boolean;
}): EmailFollowUpValue | "" {
  if (input.bulkEmailsSent < 1 || input.probability !== 10 || input.booked) return "";
  return input.bulkEmailsSent === 1 ? EMAIL_FOLLOW_UP_VALUES[0] : EMAIL_FOLLOW_UP_VALUES[1];
}

type FollowUpSources = {
  messages: ReadonlyArray<{ targetType: string; targetId: string; status: string }>;
  demos: ReadonlyArray<{ status: string; sourceLeadId?: string | null; sourceDealId?: string | null }>;
  /** Booking links with status "booked". */
  bookedLinks: ReadonlyArray<{ leadId?: string | null }>;
  /** Deals linked to a lead, so a demo on the lead's deal counts as the lead booking. */
  deals: ReadonlyArray<{ _id: string; sourceLeadId?: string | null }>;
  /** Primary-opportunity probability per lead id (leadProbabilityMap). */
  probabilities: ReadonlyMap<string, number>;
};

/** Lead id -> Email follow-up value, for the given leads; leads that match neither value are absent. */
export function leadEmailFollowUpMap(leads: ReadonlyArray<{ _id: string }>, sources: FollowUpSources) {
  const sent = new Map<string, number>();
  for (const message of sources.messages) {
    if (message.targetType !== "lead" || message.status !== "sent") continue;
    sent.set(message.targetId, (sent.get(message.targetId) ?? 0) + 1);
  }
  const leadByDeal = new Map<string, string>();
  for (const deal of sources.deals) {
    if (deal.sourceLeadId) leadByDeal.set(String(deal._id), String(deal.sourceLeadId));
  }
  const booked = new Set<string>();
  for (const link of sources.bookedLinks) {
    if (link.leadId) booked.add(String(link.leadId));
  }
  for (const demo of sources.demos) {
    if (!isBookingDemo(demo.status)) continue;
    if (demo.sourceLeadId) booked.add(String(demo.sourceLeadId));
    const viaDeal = demo.sourceDealId ? leadByDeal.get(String(demo.sourceDealId)) : undefined;
    if (viaDeal) booked.add(viaDeal);
  }
  const result = new Map<string, EmailFollowUpValue>();
  for (const lead of leads) {
    const id = String(lead._id);
    const value = emailFollowUpStatus({
      bulkEmailsSent: sent.get(id) ?? 0,
      probability: sources.probabilities.get(id),
      booked: booked.has(id),
    });
    if (value) result.set(id, value);
  }
  return result;
}

export function hasEmailFollowUpFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "emailFollowUp");
}
