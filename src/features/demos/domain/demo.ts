export const DEMO_TYPES = ["Online", "Onsite", "Phone", "Group demo"] as const;

export const DEMO_STATUSES = [
  "Scheduled",
  "Completed",
  "Cancelled",
  "Rescheduled",
  "No-show",
] as const;

export const DEMO_OUTCOMES = [
  "Interested",
  "Needs more information",
  "Requested proposal",
  "Not interested",
  "Decision pending",
  "Budget issue",
  "Follow-up required",
  "Closed sale",
] as const;

export type DemoType = (typeof DEMO_TYPES)[number];
export type DemoStatus = (typeof DEMO_STATUSES)[number];
export type DemoOutcome = (typeof DEMO_OUTCOMES)[number];

export type Demo = {
  id: string;
  organizationId: string;
  contactId: string | null;
  salespersonUserId: string | null;
  salespersonName: string;
  scheduledDate: string;
  scheduledTime: string;
  type: DemoType;
  productLabel: string;
  attendeeLabels: string[];
  status: DemoStatus;
  outcome: DemoOutcome | null;
  notes: string | null;
  nextAction: string | null;
  followUpDate: string | null;
};

export type UpsertDemoCommand = {
  organizationId: string;
  contactId?: string;
  salespersonName?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  type?: string;
  productLabel?: string;
  attendeeLabels?: string[];
  status?: string;
  outcome?: string;
  notes?: string;
  nextAction?: string;
  followUpDate?: string;
};

export function isDemoStatus(value: string): value is DemoStatus {
  return DEMO_STATUSES.includes(value as DemoStatus);
}

export function isDemoOutcome(value: string): value is DemoOutcome {
  return DEMO_OUTCOMES.includes(value as DemoOutcome);
}

// Statuses a demo can move to without extra input: dragging on the board and the
// details-view quick status both use these. Completed needs an outcome and
// Rescheduled needs a future time, so those go through their own per-demo flows.
// Must stay aligned with `DEMO_DIRECT_STATUSES` in `convex/demoDetails.lib.ts`.
export const DEMO_DIRECT_STATUSES = ["Cancelled", "No-show"] as const satisfies readonly DemoStatus[];

export function canMoveDemoDirectly(currentStatus: string, targetStatus: string) {
  return (
    currentStatus !== targetStatus &&
    (DEMO_DIRECT_STATUSES as readonly string[]).includes(targetStatus)
  );
}

// Statuses the details view can switch a demo to (Scheduled is only set on creation).
export const DEMO_EDITABLE_STATUSES = ["Completed", "Rescheduled", ...DEMO_DIRECT_STATUSES] as const;
