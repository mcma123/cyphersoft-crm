export const CONTACT_ROLES = [
  "Organization stakeholder",
  "Account stakeholder",
  "Shared stakeholder",
] as const;

export const CONTACT_POSITIONS = [
  "Principal",
  "Deputy Principal",
  "Head of Department",
  "Finance/Admin Officer",
  "Procurement Officer",
  "IT Coordinator",
  "Teacher",
  "Organization Board Member",
  "Owner/Director",
  "Other",
] as const;

export const DECISION_ROLES = [
  "Final decision maker",
  "Influencer",
  "Technical evaluator",
  "Finance approver",
  "User/champion",
  "Gatekeeper",
] as const;

export const INFLUENCE_LEVELS = ["Low", "Medium", "High", "Critical"] as const;

export const PREFERRED_COMMUNICATION_METHODS = [
  "Email",
  "Phone",
  "WhatsApp",
  "In-person",
] as const;

export const RELATIONSHIP_STRENGTHS = ["Cold", "Warm", "Strong", "Champion"] as const;

export type ContactRole = (typeof CONTACT_ROLES)[number];
export type ContactPosition = (typeof CONTACT_POSITIONS)[number];
export type DecisionRole = (typeof DECISION_ROLES)[number];
export type InfluenceLevel = (typeof INFLUENCE_LEVELS)[number];
export type PreferredCommunicationMethod = (typeof PREFERRED_COMMUNICATION_METHODS)[number];
export type RelationshipStrength = (typeof RELATIONSHIP_STRENGTHS)[number];

export type Contact = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  contactRole: ContactRole;
  title: string | null;
  position: ContactPosition | string;
  department: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  whatsapp: string | null;
  emailOptOut: boolean;
  lastActivityAt: string | null;
  mailingAddressLine1: string | null;
  mailingStreet: string | null;
  mailingCity: string | null;
  mailingStateProvince: string | null;
  mailingPostalCode: string | null;
  mailingCountry: string | null;
  preferredCommunicationMethod: PreferredCommunicationMethod | null;
  relationshipStrength: RelationshipStrength | null;
  organizationId: string | null;
  accountId: string | null;
  ownerUserId: string | null;
  ownerName: string;
  decisionRole: DecisionRole | null;
  influenceLevel: InfluenceLevel | null;
  isPrimaryForOrganization: boolean;
  notes: string | null;
};

export type UpsertContactCommand = {
  fullName: string;
  contactRole?: string;
  title?: string;
  position?: string;
  department?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  preferredCommunicationMethod?: string;
  relationshipStrength?: string;
  organizationId?: string;
  accountId?: string;
  ownerName?: string;
  decisionRole?: string;
  influenceLevel?: string;
  isPrimaryForOrganization?: boolean;
  notes?: string;
};

export function isContactRole(value: string): value is ContactRole {
  return CONTACT_ROLES.includes(value as ContactRole);
}

export function isDecisionRole(value: string): value is DecisionRole {
  return DECISION_ROLES.includes(value as DecisionRole);
}

export function isInfluenceLevel(value: string): value is InfluenceLevel {
  return INFLUENCE_LEVELS.includes(value as InfluenceLevel);
}

export function normalizeContactRole(value?: string): ContactRole {
  return value && isContactRole(value) ? value : "Organization stakeholder";
}
