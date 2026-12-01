import type { Contact } from "@/features/contacts/domain/contact";
import type { Demo } from "@/features/demos/domain/demo";
import type { QualifiedLead } from "@/features/leads/ports/qualified-lead-query-service";
import type { OrganizationDecisionProcess } from "@/features/organizations/domain/organization-decision-process";
import type { Organization } from "@/features/organizations/domain/organization";
import type { Task } from "@/features/tasks/domain/task";
import type { CalendarEvent } from "@/features/calendar/domain/calendar-event";

export function mapOrganizationDoc(document: {
  _id: string;
  name: string;
  type: string;
  status: string;
  location: string;
  region: string;
  website: string;
  phone: string;
  email: string;
  sizeLabel: string;
  learnerCount: number;
  gradeBands: string[];
  currentSolutions: string[];
  ownerUserId?: string;
  ownerName: string;
  notes: string;
  lastContactAt: string;
  nextFollowUpAt: string;
  contactName?: string;
  dealsCount?: number;
  openDeals?: number;
  touchpoints?: number;
  totalValueZar?: number;
  industry?: string;
  city?: string;
  employeeBand?: string;
  terms?: "Third term" | "Fourth term";
}) {
  return {
    id: document._id,
    name: document.name,
    type: document.type as Organization["type"],
    status: document.status as Organization["status"],
    location: document.location,
    region: document.region,
    website: document.website || null,
    phone: document.phone || null,
    email: document.email || null,
    sizeLabel: document.sizeLabel || null,
    learnerCount: document.learnerCount,
    gradeBands: document.gradeBands,
    currentSolutions: document.currentSolutions,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    notes: document.notes || null,
    lastContactAt: document.lastContactAt || null,
    nextFollowUpAt: document.nextFollowUpAt || null,
    contactName: document.contactName || null,
    dealsCount: document.dealsCount ?? 0,
    openDeals: document.openDeals ?? 0,
    touchpoints: document.touchpoints ?? 0,
    totalValueZar: document.totalValueZar ?? 0,
    industry: document.industry || null,
    city: document.city || null,
    employeeBand: document.employeeBand || null,
    terms: document.terms ?? null,
  } satisfies Organization;
}

export function mapOrganizationDecisionProcessDoc(document: {
  _id: string;
  organizationId: string;
  initiator: string;
  evaluator: string;
  budgetOwner: string;
  signOff: string;
  influencer: string;
  process: string;
  expectedDecisionAt: string;
  risks: string;
}) {
  return {
    id: document._id,
    organizationId: document.organizationId,
    initiator: document.initiator,
    evaluator: document.evaluator,
    budgetOwner: document.budgetOwner,
    signOff: document.signOff,
    influencer: document.influencer,
    process: document.process,
    expectedDecisionAt: document.expectedDecisionAt || null,
    risks: document.risks || null,
  } satisfies OrganizationDecisionProcess;
}

export function mapContactDoc(document: {
  _id: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  contactRole: string;
  title: string;
  position: string;
  department: string;
  email: string;
  phone: string;
  mobile?: string;
  whatsapp: string;
  emailOptOut?: boolean;
  lastActivityAt?: string;
  mailingAddressLine1?: string;
  mailingStreet?: string;
  mailingCity?: string;
  mailingStateProvince?: string;
  mailingPostalCode?: string;
  mailingCountry?: string;
  preferredCommunicationMethod: string;
  relationshipStrength: string;
  organizationId?: string;
  accountId?: string;
  ownerUserId?: string;
  ownerName: string;
  decisionRole: string;
  influenceLevel: string;
  isPrimaryForOrganization: boolean;
  notes: string;
}) {
  return {
    id: document._id,
    firstName: document.firstName || null,
    lastName: document.lastName || null,
    fullName: document.fullName,
    contactRole: document.contactRole as Contact["contactRole"],
    title: document.title || null,
    position: document.position,
    department: document.department || null,
    email: document.email || null,
    phone: document.phone || null,
    mobile: document.mobile || null,
    whatsapp: document.whatsapp || null,
    emailOptOut: document.emailOptOut ?? false,
    lastActivityAt: document.lastActivityAt || null,
    mailingAddressLine1: document.mailingAddressLine1 || null,
    mailingStreet: document.mailingStreet || null,
    mailingCity: document.mailingCity || null,
    mailingStateProvince: document.mailingStateProvince || null,
    mailingPostalCode: document.mailingPostalCode || null,
    mailingCountry: document.mailingCountry || null,
    preferredCommunicationMethod:
      (document.preferredCommunicationMethod as Contact["preferredCommunicationMethod"]) || null,
    relationshipStrength:
      (document.relationshipStrength as Contact["relationshipStrength"]) || null,
    organizationId: document.organizationId ?? null,
    accountId: document.accountId ?? null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    decisionRole: (document.decisionRole as Contact["decisionRole"]) || null,
    influenceLevel: (document.influenceLevel as Contact["influenceLevel"]) || null,
    isPrimaryForOrganization: document.isPrimaryForOrganization,
    notes: document.notes || null,
  } satisfies Contact;
}

export function mapTaskDoc(document: {
  _id: string;
  title: string;
  description: string;
  type: string;
  status: string;
  priority: string;
  dueDate: string;
  reminderAt: string;
  ownerUserId?: string;
  ownerName: string;
  contactName?: string;
  linkedEntityType: string;
  linkedEntityId: string;
  linkedEntityLabel: string;
  isRecurring: boolean;
  recurrenceRule: string;
  completedAt: string;
}) {
  return {
    id: document._id,
    title: document.title,
    description: document.description || null,
    type: document.type as Task["type"],
    status: document.status as Task["status"],
    priority: document.priority as Task["priority"],
    dueDate: document.dueDate || null,
    reminderAt: document.reminderAt || null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    contactName: document.contactName || null,
    linkedEntityType: document.linkedEntityType as Task["linkedEntityType"],
    linkedEntityId: document.linkedEntityId || null,
    linkedEntityLabel: document.linkedEntityLabel,
    isRecurring: document.isRecurring,
    recurrenceRule: document.recurrenceRule || null,
    completedAt: document.completedAt || null,
  } satisfies Task;
}

export function mapDemoDoc(document: {
  _id: string;
  organizationId: string;
  contactId?: string;
  salespersonUserId?: string;
  salespersonName: string;
  scheduledDate: string;
  scheduledTime: string;
  type: string;
  productLabel: string;
  attendees: string[];
  status: string;
  outcome: string;
  notes: string;
  nextAction: string;
  followUpDate: string;
}) {
  return {
    id: document._id,
    organizationId: document.organizationId,
    contactId: document.contactId ?? null,
    salespersonUserId: document.salespersonUserId ?? null,
    salespersonName: document.salespersonName,
    scheduledDate: document.scheduledDate,
    scheduledTime: document.scheduledTime,
    type: document.type as Demo["type"],
    productLabel: document.productLabel,
    attendeeLabels: document.attendees,
    status: document.status as Demo["status"],
    outcome: (document.outcome as Demo["outcome"]) || null,
    notes: document.notes || null,
    nextAction: document.nextAction || null,
    followUpDate: document.followUpDate || null,
  } satisfies Demo;
}

export function mapCalendarEventDoc(document: {
  _id: string;
  title: string;
  startAt: string;
  endAt: string;
  ownerUserId?: string;
  ownerName: string;
  attendeeLabel: string;
  sourceType: string;
  sourceId: string;
  locationMode: string;
  notes: string;
  conferenceProvider?: string;
  attendeeEmails?: string[];
  durationMinutes?: number;
  joinUrl?: string;
  providerManageUrl?: string;
  linkStatus?: string;
  eventStatus?: string;
  invitationStatus?: string;
}) {
  return {
    id: document._id,
    title: document.title,
    startAt: document.startAt,
    endAt: document.endAt || null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    attendeeLabel: document.attendeeLabel || null,
    sourceType: document.sourceType as CalendarEvent["sourceType"],
    sourceId: document.sourceId || null,
    locationMode: document.locationMode as CalendarEvent["locationMode"],
    notes: document.notes || null,
    conferenceProvider:
      (document.conferenceProvider as CalendarEvent["conferenceProvider"]) ?? null,
    attendeeEmails: document.attendeeEmails ?? [],
    durationMinutes: document.durationMinutes ?? null,
    joinUrl: document.joinUrl ?? null,
    providerManageUrl: document.providerManageUrl ?? null,
    linkStatus: (document.linkStatus as CalendarEvent["linkStatus"]) ?? "none",
    eventStatus: (document.eventStatus as CalendarEvent["eventStatus"]) ?? "scheduled",
    invitationStatus:
      (document.invitationStatus as CalendarEvent["invitationStatus"]) ?? "not_applicable",
  } satisfies CalendarEvent;
}

export function mapQualifiedLeadDoc(document: {
  _id: string;
  name: string;
  company: string;
  organizationId?: string;
  organizationName?: string | null;
  score: number;
  scoreBand?: string;
  source: string;
  value: number;
  ownerName: string;
  convertedDealId?: string;
  status?: string;
}) {
  return {
    id: document._id,
    name: document.name,
    company: document.company,
    organizationId: document.organizationId ?? null,
    organizationName: document.organizationName ?? null,
    score: document.score,
    scoreBand:
      document.scoreBand ??
      (document.score >= 90 ? "90+" : document.score >= 80 ? "80-89" : "75-79"),
    source: document.source,
    value: document.value,
    ownerName: document.ownerName,
    convertedDealId: document.convertedDealId ?? null,
    status: document.status ?? "Qualified",
  } satisfies QualifiedLead;
}
