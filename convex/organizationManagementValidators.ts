import { v } from "convex/values";

export const organizationTypes = [
  "Primary",
  "High Organization",
  "Combined",
  "Private",
  "Public",
  "International",
] as const;

export const organizationStatuses = [
  "Prospect",
  "Engaged",
  "Active customer",
  "At risk",
  "Lost",
] as const;

export const organizationTerms = ["Third term", "Fourth term"] as const;

export const contactRoles = [
  "Organization stakeholder",
  "Account stakeholder",
  "Shared stakeholder",
] as const;

export const contactPositions = [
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

export const decisionRoles = [
  "Final decision maker",
  "Influencer",
  "Technical evaluator",
  "Finance approver",
  "User/champion",
  "Gatekeeper",
] as const;

export const influenceLevels = ["Low", "Medium", "High", "Critical"] as const;
export const preferredCommunicationMethods = ["Email", "Phone", "WhatsApp", "In-person"] as const;
export const relationshipStrengths = ["Cold", "Warm", "Strong", "Champion"] as const;

export const taskTypes = [
  "Call",
  "Email",
  "WhatsApp",
  "Meeting",
  "Admin",
  "Proposal",
  "Follow-up",
] as const;

export const taskStatuses = ["To Do", "In Progress", "Waiting", "Done", "Overdue"] as const;
export const taskPriorities = ["Low", "Medium", "High", "Urgent"] as const;
export const linkedEntityTypes = [
  "organization",
  "account",
  "contact",
  "lead",
  "deal",
  "demo",
  "calendar_event",
  "internal",
] as const;

export const demoTypes = ["Online", "Onsite", "Phone", "Group demo"] as const;
export const demoStatuses = [
  "Scheduled",
  "Completed",
  "Cancelled",
  "Rescheduled",
  "No-show",
] as const;
export const demoOutcomes = [
  "Interested",
  "Needs more information",
  "Requested proposal",
  "Not interested",
  "Decision pending",
  "Budget issue",
  "Follow-up required",
  "Closed sale",
] as const;

export const calendarSourceTypes = ["meeting", "demo", "task_reminder", "follow_up", "blocked_time"] as const;
export const calendarLocationModes = ["Video", "Onsite", "Phone", "Unspecified"] as const;
export const calendarConferenceProviders = ["google_meet", "zoom"] as const;

export const organizationTypeValidator = v.union(
  v.literal("Primary"),
  v.literal("High Organization"),
  v.literal("Combined"),
  v.literal("Private"),
  v.literal("Public"),
  v.literal("International"),
);

export const organizationStatusValidator = v.union(
  v.literal("Prospect"),
  v.literal("Engaged"),
  v.literal("Active customer"),
  v.literal("At risk"),
  v.literal("Lost"),
);

export const organizationTermValidator = v.union(v.literal("Third term"), v.literal("Fourth term"));

export const contactRoleValidator = v.union(
  v.literal("Organization stakeholder"),
  v.literal("Account stakeholder"),
  v.literal("Shared stakeholder"),
);

export const contactPositionValidator = v.union(
  v.literal("Principal"),
  v.literal("Deputy Principal"),
  v.literal("Head of Department"),
  v.literal("Finance/Admin Officer"),
  v.literal("Procurement Officer"),
  v.literal("IT Coordinator"),
  v.literal("Teacher"),
  v.literal("Organization Board Member"),
  v.literal("Owner/Director"),
  v.literal("Other"),
);

export const decisionRoleValidator = v.union(
  v.literal("Final decision maker"),
  v.literal("Influencer"),
  v.literal("Technical evaluator"),
  v.literal("Finance approver"),
  v.literal("User/champion"),
  v.literal("Gatekeeper"),
);

export const influenceLevelValidator = v.union(
  v.literal("Low"),
  v.literal("Medium"),
  v.literal("High"),
  v.literal("Critical"),
);

export const preferredCommunicationMethodValidator = v.union(
  v.literal("Email"),
  v.literal("Phone"),
  v.literal("WhatsApp"),
  v.literal("In-person"),
);

export const relationshipStrengthValidator = v.union(
  v.literal("Cold"),
  v.literal("Warm"),
  v.literal("Strong"),
  v.literal("Champion"),
);

export const taskTypeValidator = v.union(
  v.literal("Call"),
  v.literal("Email"),
  v.literal("WhatsApp"),
  v.literal("Meeting"),
  v.literal("Admin"),
  v.literal("Proposal"),
  v.literal("Follow-up"),
);

export const taskStatusValidator = v.union(
  v.literal("To Do"),
  v.literal("In Progress"),
  v.literal("Waiting"),
  v.literal("Done"),
  v.literal("Overdue"),
);

export const taskPriorityValidator = v.union(
  v.literal("Low"),
  v.literal("Medium"),
  v.literal("High"),
  v.literal("Urgent"),
);

export const linkedEntityTypeValidator = v.union(
  v.literal("organization"),
  v.literal("account"),
  v.literal("contact"),
  v.literal("lead"),
  v.literal("deal"),
  v.literal("demo"),
  v.literal("calendar_event"),
  v.literal("internal"),
);

export const demoTypeValidator = v.union(
  v.literal("Online"),
  v.literal("Onsite"),
  v.literal("Phone"),
  v.literal("Group demo"),
);

export const demoStatusValidator = v.union(
  v.literal("Scheduled"),
  v.literal("Completed"),
  v.literal("Cancelled"),
  v.literal("Rescheduled"),
  v.literal("No-show"),
);

export const demoOutcomeValidator = v.union(
  v.literal("Interested"),
  v.literal("Needs more information"),
  v.literal("Requested proposal"),
  v.literal("Not interested"),
  v.literal("Decision pending"),
  v.literal("Budget issue"),
  v.literal("Follow-up required"),
  v.literal("Closed sale"),
);

export const calendarSourceTypeValidator = v.union(
  v.literal("meeting"),
  v.literal("demo"),
  v.literal("task_reminder"),
  v.literal("follow_up"),
  // Time someone (or the whole team) blocked out on the Calendar.
  v.literal("blocked_time"),
);

/** Who a busy block or team meeting makes unavailable: its owner, or everyone. */
export const calendarBlockScopeValidator = v.union(v.literal("personal"), v.literal("team"));

export const calendarLocationModeValidator = v.union(
  v.literal("Video"),
  v.literal("Onsite"),
  v.literal("Phone"),
  v.literal("Unspecified"),
);

export const calendarConferenceProviderValidator = v.union(
  v.literal("google_meet"),
  v.literal("zoom"),
);

export const optionalDecisionRoleValidator = v.union(v.literal(""), decisionRoleValidator);
export const optionalInfluenceLevelValidator = v.union(v.literal(""), influenceLevelValidator);
export const optionalPreferredCommunicationMethodValidator = v.union(
  v.literal(""),
  preferredCommunicationMethodValidator,
);
export const optionalRelationshipStrengthValidator = v.union(
  v.literal(""),
  relationshipStrengthValidator,
);
export const optionalDemoOutcomeValidator = v.union(v.literal(""), demoOutcomeValidator);
