// Allowlist for the Demos multi-field "Bulk update" action (dependency-free; also used by tests/browser).
// Bulk status is limited to side-effect-free outcomes: completing needs an outcome (and may create a
// follow-up task) and scheduling/rescheduling needs a valid future time, so those stay per-demo.
// Type changes have no calendar side effects (same as `updateDemo`): an existing online meeting
// stays linked, and a demo changed to Online can book its meeting from the details sheet.

export const DEMO_BULK_UPDATE_FIELDS = ["salesperson", "status", "type", "nextAction", "followUpDate"] as const;
export type DemoBulkUpdateField = (typeof DEMO_BULK_UPDATE_FIELDS)[number];

export const DEMO_BULK_STATUSES = ["Cancelled", "No-show"] as const;
// Mirrors demoTypeValidator in organizationManagementValidators.ts (kept local so Node tests load this file).
export const DEMO_BULK_TYPES = ["Online", "Onsite", "Phone", "Group demo"] as const;
export const MAX_DEMO_NEXT_ACTION_LENGTH = 200;

export const DEMO_BULK_UPDATE_LABELS: Record<DemoBulkUpdateField, string> = {
  salesperson: "Salesperson",
  status: "Status",
  type: "Type",
  nextAction: "Next action",
  followUpDate: "Follow-up date",
};

export type NormalizedDemoBulkUpdate = { field: DemoBulkUpdateField; value: string };

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validateDemoBulkUpdate(field: string, rawValue: string) {
  const value = rawValue.trim();
  if (!(DEMO_BULK_UPDATE_FIELDS as readonly string[]).includes(field)) {
    return { ok: false as const, error: "This demo field cannot be bulk updated." };
  }
  if (field === "salesperson") {
    return value
      ? { ok: true as const, field: "salesperson" as const, value }
      : { ok: false as const, error: "Choose a salesperson from the list of CRM users." };
  }
  if (field === "type") {
    return (DEMO_BULK_TYPES as readonly string[]).includes(value)
      ? { ok: true as const, field: "type" as const, value }
      : { ok: false as const, error: "Choose a valid demo type." };
  }
  if (field === "nextAction") {
    const text = value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ");
    return text.length <= MAX_DEMO_NEXT_ACTION_LENGTH
      ? { ok: true as const, field: "nextAction" as const, value: text }
      : { ok: false as const, error: `Next action must be ${MAX_DEMO_NEXT_ACTION_LENGTH} characters or fewer.` };
  }
  if (field === "followUpDate") {
    // Empty clears the follow-up date (stored as "").
    return !value || isCalendarDate(value)
      ? { ok: true as const, field: "followUpDate" as const, value }
      : { ok: false as const, error: "Follow-up date must be a valid date." };
  }
  return (DEMO_BULK_STATUSES as readonly string[]).includes(value)
    ? { ok: true as const, field: "status" as const, value }
    : {
        ok: false as const,
        error: "Bulk status can set Cancelled or No-show. Complete or reschedule demos one at a time.",
      };
}
