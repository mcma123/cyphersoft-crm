// Allowlisted fields for the Contacts multi-field "Bulk update" action (dependency-free).

export const CONTACT_BULK_UPDATE_FIELDS = [
  "role",
  "organization",
  "account",
  "owner",
  "department",
  "decisionRole",
  "influenceLevel",
  "relationshipStrength",
  "preferredCommunicationMethod",
] as const;
export type ContactBulkUpdateField = (typeof CONTACT_BULK_UPDATE_FIELDS)[number];

export const CONTACT_BULK_ROLES = ["Organization stakeholder", "Account stakeholder", "Shared stakeholder"] as const;

// Mirrors the option lists in organizationManagementValidators.ts (the contact form selects).
export const CONTACT_BULK_DECISION_ROLES = [
  "Final decision maker",
  "Influencer",
  "Technical evaluator",
  "Finance approver",
  "User/champion",
  "Gatekeeper",
] as const;
export const CONTACT_BULK_INFLUENCE_LEVELS = ["Low", "Medium", "High", "Critical"] as const;
export const CONTACT_BULK_RELATIONSHIP_STRENGTHS = ["Cold", "Warm", "Strong", "Champion"] as const;
export const CONTACT_BULK_COMMUNICATION_METHODS = ["Email", "Phone", "WhatsApp", "In-person"] as const;

export const MAX_CONTACT_DEPARTMENT_LENGTH = 100;

export const CONTACT_BULK_UPDATE_LABELS: Record<ContactBulkUpdateField, string> = {
  role: "Contact role",
  organization: "Organization",
  account: "Account",
  owner: "Owner",
  department: "Department",
  decisionRole: "Decision role",
  influenceLevel: "Influence level",
  relationshipStrength: "Relationship strength",
  preferredCommunicationMethod: "Preferred communication",
};

// Optional select fields: empty clears the value (stored as "").
const CONTACT_BULK_OPTION_FIELDS = {
  decisionRole: CONTACT_BULK_DECISION_ROLES,
  influenceLevel: CONTACT_BULK_INFLUENCE_LEVELS,
  relationshipStrength: CONTACT_BULK_RELATIONSHIP_STRENGTHS,
  preferredCommunicationMethod: CONTACT_BULK_COMMUNICATION_METHODS,
} as const;
export type ContactBulkOptionField = keyof typeof CONTACT_BULK_OPTION_FIELDS;

export type NormalizedContactBulkUpdate =
  | { field: "role"; value: (typeof CONTACT_BULK_ROLES)[number] }
  | { field: "organization" | "account"; value: string | null }
  | { field: "owner"; value: string }
  | { field: "department"; value: string }
  | { field: ContactBulkOptionField; value: string };

export type ParsedContactBulkUpdate = ({ ok: true } & NormalizedContactBulkUpdate) | { ok: false; error: string };

// Validates the field and value shape; record existence and ownership are checked by the mutation.
export function parseContactBulkUpdate(field: string, rawValue: string): ParsedContactBulkUpdate {
  const value = rawValue.trim();
  switch (field) {
    case "role":
      return (CONTACT_BULK_ROLES as readonly string[]).includes(value)
        ? { ok: true, field, value: value as (typeof CONTACT_BULK_ROLES)[number] }
        : { ok: false, error: "Choose a valid contact role." };
    case "organization":
    case "account":
      return { ok: true, field, value: value || null };
    case "owner":
      return value ? { ok: true, field, value } : { ok: false, error: "Choose an owner from the list of CRM users." };
    case "department": {
      const text = value.replace(/\s+/g, " ");
      return text.length > MAX_CONTACT_DEPARTMENT_LENGTH
        ? { ok: false, error: `Department must be ${MAX_CONTACT_DEPARTMENT_LENGTH} characters or fewer.` }
        : { ok: true, field, value: text };
    }
    case "decisionRole":
    case "influenceLevel":
    case "relationshipStrength":
    case "preferredCommunicationMethod": {
      if (!value) return { ok: true, field, value: "" };
      const options: readonly string[] = CONTACT_BULK_OPTION_FIELDS[field];
      const match = options.find((option) => option.toLowerCase() === value.toLowerCase());
      return match
        ? { ok: true, field, value: match }
        : { ok: false, error: `Choose a valid ${CONTACT_BULK_UPDATE_LABELS[field].toLowerCase()}.` };
    }
    default:
      return { ok: false, error: "This field cannot be bulk updated." };
  }
}

// Apply link additions before link removals, so "set account + clear organization" in one bulk update
// does not skip contacts that would only briefly have no link.
export function orderContactBulkUpdates<T extends NormalizedContactBulkUpdate>(updates: readonly T[]): T[] {
  const isLinkRemoval = (update: T) => (update.field === "organization" || update.field === "account") && !update.value;
  return [...updates.filter((update) => !isLinkRemoval(update)), ...updates.filter(isLinkRemoval)];
}

// A contact must stay linked to an organization, an account, or both.
export function contactKeepsLink(next: { organizationId?: string | null; accountId?: string | null }) {
  return Boolean(next.organizationId) || Boolean(next.accountId);
}
