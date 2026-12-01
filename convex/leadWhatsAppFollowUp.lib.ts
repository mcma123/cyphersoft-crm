// Leads "WhatsApp follow-up": bulk-emailed leads still at 10% that never engaged, so they can be sent a
// WhatsApp from WhatsApp > Send without bothering anyone who had a demo, booked, replied, or was
// WhatsApp'd in the last 7 days. Computed from records, never stored. Import-free so Convex
// functions, the browser and node tests share it (callers pass phone numbers already normalised
// with whatsapp.lib.ts normalizeWhatsAppNumber).

export const WHATSAPP_FOLLOW_UP_VALUES = [
  "Not yet WhatsApp'd",
  "WhatsApp'd once – no reply",
  "Followed up 2+ – no reply",
] as const;
export type WhatsAppFollowUpValue = (typeof WHATSAPP_FOLLOW_UP_VALUES)[number];

/** A lead WhatsApp'd more recently than this is left alone. */
export const WHATSAPP_FOLLOW_UP_RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** Message statuses that mean WhatsApp accepted the message (pending/failed never reached the lead). */
const ACCEPTED_STATUSES = new Set(["sent", "delivered", "read", "replied"]);

export function isAcceptedWhatsApp(status: string) {
  return ACCEPTED_STATUSES.has(status);
}

/**
 * "" unless the lead got at least one bulk email, sits at 10%, has no demo (any status), no booked
 * link, never replied on WhatsApp and was not WhatsApp'd recently; then how many WhatsApps it has had.
 */
export function whatsAppFollowUpStatus(input: {
  bulkEmailsSent: number;
  probability: number | null | undefined;
  hasDemo: boolean;
  booked: boolean;
  replied: boolean;
  whatsAppsSent: number;
  lastWhatsAppMs: number | null;
  nowMs: number;
}): WhatsAppFollowUpValue | "" {
  if (input.bulkEmailsSent < 1 || input.probability !== 10) return "";
  if (input.hasDemo || input.booked || input.replied) return "";
  if (input.lastWhatsAppMs !== null && input.nowMs - input.lastWhatsAppMs < WHATSAPP_FOLLOW_UP_RECENT_MS) return "";
  if (input.whatsAppsSent === 0) return WHATSAPP_FOLLOW_UP_VALUES[0];
  return input.whatsAppsSent === 1 ? WHATSAPP_FOLLOW_UP_VALUES[1] : WHATSAPP_FOLLOW_UP_VALUES[2];
}

type WhatsAppSources = {
  bulkEmails: ReadonlyArray<{ targetType: string; targetId: string; status: string }>;
  demos: ReadonlyArray<{ sourceLeadId?: string | null; sourceDealId?: string | null }>;
  /** Booking links with status "booked". */
  bookedLinks: ReadonlyArray<{ leadId?: string | null }>;
  /** Deals linked to a lead: a demo or WhatsApp on the lead's deal counts for the lead. */
  deals: ReadonlyArray<{ _id: string; sourceLeadId?: string | null }>;
  whatsApps: ReadonlyArray<{
    targetType: string;
    targetId: string;
    phone: string;
    status: string;
    sentAt?: string | null;
    createdAt: string;
  }>;
  /** Response threads; a customer message (lastInboundAt) counts as a reply. */
  threads: ReadonlyArray<{ phone: string; lastInboundAt?: string | null }>;
  /** Primary-opportunity probability per lead id (leadProbabilityMap). */
  probabilities: ReadonlyMap<string, number>;
};

/**
 * Lead id -> WhatsApp follow-up value; leads that do not qualify are absent. `phones` are the lead's
 * normalised mobile/phone numbers, so WhatsApps sent from Contacts or Organizations to the same number count.
 */
export function leadWhatsAppFollowUpMap(
  leads: ReadonlyArray<{ _id: string; phones: readonly string[] }>,
  sources: WhatsAppSources,
  nowMs: number,
) {
  const emailed = new Map<string, number>();
  for (const message of sources.bulkEmails) {
    if (message.targetType !== "lead" || message.status !== "sent") continue;
    emailed.set(message.targetId, (emailed.get(message.targetId) ?? 0) + 1);
  }
  const leadByDeal = new Map<string, string>();
  for (const deal of sources.deals) {
    if (deal.sourceLeadId) leadByDeal.set(String(deal._id), String(deal.sourceLeadId));
  }
  const withDemo = new Set<string>();
  for (const demo of sources.demos) {
    if (demo.sourceLeadId) withDemo.add(String(demo.sourceLeadId));
    const viaDeal = demo.sourceDealId ? leadByDeal.get(String(demo.sourceDealId)) : undefined;
    if (viaDeal) withDemo.add(viaDeal);
  }
  const booked = new Set<string>();
  for (const link of sources.bookedLinks) {
    if (link.leadId) booked.add(String(link.leadId));
  }

  // WhatsApps by lead (target or the lead's deal) and by number.
  type Tally = { count: number; replied: boolean; lastMs: number | null };
  const byLead = new Map<string, Array<(typeof sources.whatsApps)[number]>>();
  const byPhone = new Map<string, Array<(typeof sources.whatsApps)[number]>>();
  for (const message of sources.whatsApps) {
    const leadId =
      message.targetType === "lead"
        ? message.targetId
        : message.targetType === "deal"
          ? leadByDeal.get(message.targetId)
          : undefined;
    if (leadId) (byLead.get(leadId) ?? byLead.set(leadId, []).get(leadId)!).push(message);
    if (message.phone) (byPhone.get(message.phone) ?? byPhone.set(message.phone, []).get(message.phone)!).push(message);
  }
  const inboundPhones = new Set(sources.threads.filter((thread) => thread.lastInboundAt).map((thread) => thread.phone));

  const tally = (lead: { _id: string; phones: readonly string[] }): Tally => {
    const seen = new Set<(typeof sources.whatsApps)[number]>();
    for (const message of byLead.get(lead._id) ?? []) seen.add(message);
    for (const phone of lead.phones) for (const message of byPhone.get(phone) ?? []) seen.add(message);
    let count = 0;
    let replied = lead.phones.some((phone) => inboundPhones.has(phone));
    let lastMs: number | null = null;
    for (const message of seen) {
      if (message.status === "replied") replied = true;
      if (!isAcceptedWhatsApp(message.status)) continue;
      count += 1;
      const at = Date.parse(message.sentAt || message.createdAt);
      if (Number.isFinite(at) && (lastMs === null || at > lastMs)) lastMs = at;
    }
    return { count, replied, lastMs };
  };

  const result = new Map<string, WhatsAppFollowUpValue>();
  for (const lead of leads) {
    const id = String(lead._id);
    const bulkEmailsSent = emailed.get(id) ?? 0;
    const probability = sources.probabilities.get(id);
    // Cheap checks first; WhatsApp history only for leads that could still qualify.
    if (bulkEmailsSent < 1 || probability !== 10 || withDemo.has(id) || booked.has(id)) continue;
    const whatsApp = tally({ _id: id, phones: lead.phones });
    const value = whatsAppFollowUpStatus({
      bulkEmailsSent,
      probability,
      hasDemo: false,
      booked: false,
      replied: whatsApp.replied,
      whatsAppsSent: whatsApp.count,
      lastWhatsAppMs: whatsApp.lastMs,
      nowMs,
    });
    if (value) result.set(id, value);
  }
  return result;
}

export function hasWhatsAppFollowUpFilter(filters: ReadonlyArray<{ column: string }>) {
  return filters.some((filter) => filter.column === "whatsAppFollowUp");
}
