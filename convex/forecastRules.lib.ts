// Probability ladder rules shared by automatic lifecycle events and the one-off reclassification.
// Dependency-free so tests and the migration can use it directly.
//
//   0  Uncontacted              no contact evidence
//   10 Contacted                accepted email, WhatsApp click, logged call, or contact dates/count
//   20 Demo given               a linked demo is Completed, or demos given were logged
//   40 Quote awaiting approval  a linked active quote whose current revision is not approved
//   50 Quote approved           a linked active quote whose current revision is approved
//   80 Proforma invoice         a quote approved as an invoice (quotes.ts); never set by hand
//   100 Closed won              paid invoice or manual

export type RuleProbability = 0 | 10 | 20 | 40 | 50 | 80 | 100;

export type DealEvidence = {
  contacted: boolean;
  demoCompleted: boolean;
  hasPendingQuote: boolean;
  hasApprovedQuote: boolean;
};

export type DealRuleState = {
  probability: number;
  status: string;
};

/** The probability the evidence alone justifies (never 80 or 100). */
export function evidenceProbability(evidence: DealEvidence): RuleProbability {
  if (evidence.hasApprovedQuote) return 50;
  if (evidence.hasPendingQuote) return 40;
  if (evidence.demoCompleted) return 20;
  if (evidence.contacted) return 10;
  return 0;
}

/** Manual customer approval, closed won, and closed lost are never changed by automation. */
export function isStickyProbability(deal: DealRuleState) {
  return deal.status === "Closed Lost" || deal.probability >= 80;
}

/**
 * Next probability after an automatic lifecycle event.
 * Moves up to whatever the evidence supports. Only quote events (`quoteEvent`) move it down, and
 * only when the quote a quote stage asserts is gone (approved quote edited back to review → 40,
 * quote declined → lower), so manual classifications survive contact events.
 */
export function automaticProbability(
  deal: DealRuleState,
  evidence: DealEvidence,
  options: { quoteEvent?: boolean } = {},
): number {
  if (isStickyProbability(deal)) return deal.probability;
  const next = evidenceProbability(evidence);
  if (next > deal.probability) return next;
  if (!options.quoteEvent) return deal.probability;
  if (deal.probability === 50 && !evidence.hasApprovedQuote) return next;
  if (deal.probability === 40 && !evidence.hasPendingQuote && !evidence.hasApprovedQuote) return next;
  return deal.probability;
}

/**
 * Full reclassification used by the one-off migration: closed deals stay, every current 80%
 * (formerly set automatically on quote approval) becomes 50%, everything else follows the
 * evidence exactly. The old 20% meant "contacted", so any previous probability of 20%+ counts as
 * contact evidence.
 */
export function reclassifiedProbability(deal: DealRuleState, evidence: DealEvidence): number {
  if (deal.status === "Closed Lost" || deal.status === "Closed Won" || deal.probability === 100) {
    return deal.probability;
  }
  if (deal.probability === 80) return 50;
  return evidenceProbability({
    ...evidence,
    contacted: evidence.contacted || deal.probability >= 20,
  });
}

/**
 * Next probability after a contact event (logged call, WhatsApp, CRM email, campaign or demo
 * confirmation email): an uncontacted opportunity becomes Contacted (10%). Contact never
 * re-applies older demo or quote evidence, so a lead someone reset to 0% lands on 10%, not back
 * on 20% because of an old demo. Higher stages and sticky ones (closed, 80%+) are unchanged.
 */
export function contactProbability(deal: DealRuleState): number {
  if (isStickyProbability(deal)) return deal.probability;
  return Math.max(deal.probability, 10);
}
