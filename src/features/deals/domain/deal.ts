export const DEAL_STAGES = [
  "Uncontacted",
  "Contacted",
  "Demo Given",
  "Quote Pending Approval",
  "Quote Sent",
  "Approved",
  "Closed Won",
] as const;

export const DEAL_STATUSES = [
  "On Track",
  "At Risk",
  "Blocked",
  "Closed Won",
  "Closed Lost",
] as const;

export type DealStage = (typeof DEAL_STAGES)[number];
export type DealStatus = (typeof DEAL_STATUSES)[number];
export type DealProbability = 0 | 10 | 20 | 40 | 50 | 80 | 100;

export const DEAL_STAGE_PROBABILITY: Record<DealStage, DealProbability> = {
  Uncontacted: 0,
  Contacted: 10,
  "Demo Given": 20,
  "Quote Pending Approval": 40,
  "Quote Sent": 50,
  Approved: 80,
  "Closed Won": 100,
};

// Readable names for the stored stage literals (the ladder in convex/forecastRules.lib.ts).
export const DEAL_STAGE_LABEL: Record<DealStage, string> = {
  Uncontacted: "Uncontacted",
  Contacted: "Contacted",
  "Demo Given": "Demo given",
  "Quote Pending Approval": "Quote awaiting approval",
  "Quote Sent": "Quote approved",
  Approved: "Proforma invoice",
  "Closed Won": "Closed won",
};

export function dealStageLabel(stage: string) {
  return DEAL_STAGE_LABEL[stage as DealStage] ?? stage;
}

// An opportunity becomes a deal once a quote is created (40%); earlier stages live in Leads/Campaigns.
export const DEAL_PIPELINE_STAGES = [
  "Quote Pending Approval",
  "Quote Sent",
  "Approved",
  "Closed Won",
] as const satisfies readonly DealStage[];

/** Kanban column holding Closed Lost history (grouped by status, not stage). */
export const DEAL_LOST_COLUMN = "Closed Lost";

export function isDealPipelineStage(stage: string): stage is (typeof DEAL_PIPELINE_STAGES)[number] {
  return (DEAL_PIPELINE_STAGES as readonly string[]).includes(stage);
}

export function dealKanbanColumn(deal: { stage: string; status: string }) {
  return deal.status === "Closed Lost" ? DEAL_LOST_COLUMN : deal.stage;
}

// Manual classification in Deals offers only the deal stages (40%+).
export const DEAL_CLASSIFICATIONS = DEAL_PIPELINE_STAGES.map((stage) => ({
  stage,
  probability: DEAL_STAGE_PROBABILITY[stage] as Exclude<DealProbability, 0>,
  label: `${DEAL_STAGE_LABEL[stage]} (${DEAL_STAGE_PROBABILITY[stage]}%)`,
}));

import type { DealLeadDetails } from "./deal-lead-fields";

export type Deal = {
  leadDetails?: DealLeadDetails;
  // The linked lead's Region, else the organization's (set by the server; filterable).
  region?: string;
  ownerUserId?: string | null;
  id: string;
  name: string;
  account: string;
  contactName: string;
  contactEmail: string;
  stage: DealStage;
  status: DealStatus;
  value: number;
  probability: number;
  closeDate: string;
  owner: string;
  description: string;
  leadSource: string;
  lossReason: string;
  tag: string;
  productId: string | null;
  quantity: number;
  organizationId?: string | null;
  sourceLeadId?: string | null;
  sourceQuoteId?: string | null;
  sourceContactId?: string | null;
  lastContactedAt?: string | null;
  // Latest update to the Deal or its Lead; shown as the Deal's Last Contact.
  lastActivityAt?: string | null;
};

export type UpsertDealCommand = {
  leadDetails?: DealLeadDetails;
  ownerUserId?: string;
  name: string;
  account: string;
  contactName?: string;
  contactEmail?: string;
  stage?: string;
  status?: string;
  value?: string;
  probability?: string;
  closeDate?: string;
  owner?: string;
  description?: string;
  leadSource?: string;
  lossReason?: string;
  tag?: string;
  productId?: string;
  quantity?: string;
};

export function isDealStage(value: string): value is DealStage {
  return DEAL_STAGES.includes(value as DealStage);
}

export function isDealStatus(value: string): value is DealStatus {
  return DEAL_STATUSES.includes(value as DealStatus);
}

export function normalizeDealStage(value?: string): DealStage {
  if (value && isDealStage(value)) return value;

  switch (value?.trim().toLowerCase()) {
    case "proposal":
    case "identify decision makers":
    case "negotiation":
    case "closing":
    case "proposal/price quote":
    case "negotiation/review":
      return "Quote Sent";
    case "closed won":
      return "Closed Won";
    default:
      return "Contacted";
  }
}

export function normalizeDealStatus(value: string | undefined, stage: DealStage): DealStatus {
  if (stage === "Closed Won") {
    return "Closed Won";
  }

  if (value && isDealStatus(value)) {
    return value;
  }

  return "On Track";
}

export function normalizeProbability(stage: DealStage, status: DealStatus, value?: string): number {
  if (status === "Closed Won") {
    return 100;
  }

  if (status === "Closed Lost") {
    return 0;
  }

  return DEAL_STAGE_PROBABILITY[stage];
}

export function stageForDealProbability(probability: DealProbability): DealStage {
  return DEAL_STAGES.find((stage) => DEAL_STAGE_PROBABILITY[stage] === probability) ?? "Contacted";
}

export function classificationForStage(stage: DealStage, currentStatus: DealStatus) {
  const status: DealStatus =
    stage === "Closed Won"
      ? "Closed Won"
      : currentStatus === "Closed Won" || currentStatus === "Closed Lost"
        ? "On Track"
        : currentStatus;
  return { stage, status, probability: normalizeProbability(stage, status) };
}

export function classificationForStatus(status: DealStatus, currentStage: DealStage) {
  const stage: DealStage =
    status === "Closed Won"
      ? "Closed Won"
      : status === "Closed Lost"
        ? "Contacted"
        : // Reopening a lost or won deal returns it to the first deal stage.
          currentStage === "Closed Won" || !isDealPipelineStage(currentStage)
          ? "Quote Pending Approval"
          : currentStage;
  return { stage, status, probability: normalizeProbability(stage, status) };
}

// Dragging on the Deals Kanban moves a deal to another deal stage (lost deals reopen); probability
// and the Closed Won/reopen status rules are applied by `deals.updateDealStage`. Nothing can be
// dropped into Closed lost: losing a deal goes through the drawer so a loss reason is picked.
export function canDropDealOnStage(deal: { stage: string; status?: string }, stage: string) {
  return (
    dealKanbanColumn({ stage: deal.stage, status: deal.status ?? "" }) !== stage &&
    isDealPipelineStage(stage) &&
    // 80% (Proforma invoice) and 100% (Closed won) follow the invoice (proformaRule.lib.ts).
    stage !== "Approved" &&
    stage !== "Closed Won"
  );
}

/** Stage choices a user may pick: Proforma invoice (80%) and Closed won only when already there. */
export function isManualStageChoice(stage: string, currentStage: string) {
  return (stage !== "Approved" && stage !== "Closed Won") || currentStage === stage;
}

/** Status choices a user may pick: Closed Won only when already there (it follows a paid invoice). */
export function isManualStatusChoice(status: string, currentStatus: string) {
  return status !== "Closed Won" || currentStatus === "Closed Won";
}
