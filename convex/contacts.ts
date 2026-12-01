import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { distinctRegions, matchesAnyRegion, pickedRegions, resolveRegion } from "./region.lib";
import { listAssignableOwnerUsers, resolveImportedOwner, resolveOwnerSelection } from "./ownerSelection.lib";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendAdminAuditEvent, type AdminAuditEventType } from "./adminAudit.lib";
import { getDemoTiming, normalizeDemoType } from "./demoScheduling";
import { isBookableDeal, isBookableLead } from "./demoBooking.lib";
import { chooseContactDemoSource, validateContactActivityInput } from "./contactActivity.lib";
import { normalizeForecastRecipientEmail, suppressionReasonLabel } from "./forecastEmailSuppression";
import { requireUserEmailSender } from "./emailSenderSettingsData";
import { externalDisplayName } from "./ownerMatching.lib";
import {
  canAccessOrganizationManagementModule,
  requireDemoEditor,
  requireContactDeleter,
  requireContactEditor,
  requireContactViewer,
  requireOrganogramEditor,
  requireOrganogramViewer,
  requireOrganizationContactDeleter,
  requireOrganizationContactEditor,
  requireOrganizationContactViewer,
} from "./organizationManagementAccess";
import { findOrganizationIdByName } from "./organizationManagementSeed";
import {
  BulkOutcomes,
  combineBulkOutcomes,
  uniqueBulkFieldUpdates,
  uniqueBulkUpdateBatch,
  type BulkUpdateResult,
} from "./bulkUpdate.lib";
import { bulkFieldUpdatesValidator } from "./bulkUpdateValidators";
import {
  contactKeepsLink,
  orderContactBulkUpdates,
  parseContactBulkUpdate,
  type NormalizedContactBulkUpdate,
} from "./contactBulkUpdate.lib";
import { formatLeadNoteDate, getWorkspaceTimeZone } from "./leads";
import { listUserModuleViews } from "./savedViews";
import { filterValue, filterValues } from "./savedViews.lib";
import { requireAccountEditor } from "./accountAccess";
import {
  contactEmailIdentity,
  contactNameAccountIdentity,
  inferContactPosition,
  importedContactOwner,
  normalizeContactIdentityText,
} from "./contactImport.lib";
import {
  archivePatch,
  canActorArchiveRecord,
  isRecordArchived,
  matchesArchiveScope,
  normalizeArchiveScope,
  uniqueArchiveBatch,
  type ArchiveScope, ownershipRefusalMessage } from "./recordArchive.lib";
import {
  buildMergePatch,
  normalizeMergeIdentity,
  normalizeMergePhone,
  sharedMergeSignals,
} from "./recordMerge.lib";

const contactMergeFields = [
  "firstName",
  "lastName",
  "fullName",
  "contactRole",
  "title",
  "position",
  "department",
  "email",
  "phone",
  "mobile",
  "whatsapp",
  "emailOptOut",
  "lastActivityAt",
  "mailingAddressLine1",
  "mailingStreet",
  "mailingCity",
  "mailingStateProvince",
  "mailingPostalCode",
  "mailingCountry",
  "preferredCommunicationMethod",
  "relationshipStrength",
  "organizationId",
  "accountId",
  "ownerName",
  "decisionRole",
  "influenceLevel",
  "isPrimaryForOrganization",
  "notes",
] as const;

const contactMergeChoiceValidator = v.object({ field: v.string(), sourceId: v.id("crm_contacts") });

const contactRoles = ["Organization stakeholder", "Account stakeholder", "Shared stakeholder"] as const;

const contactPositions = [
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

const decisionRoles = [
  "Final decision maker",
  "Influencer",
  "Technical evaluator",
  "Finance approver",
  "User/champion",
  "Gatekeeper",
] as const;

const influenceLevels = ["Low", "Medium", "High", "Critical"] as const;
const preferredCommunicationMethods = ["Email", "Phone", "WhatsApp", "In-person"] as const;
const relationshipStrengths = ["Cold", "Warm", "Strong", "Champion"] as const;

type ContactRole = (typeof contactRoles)[number];
type ContactPosition = (typeof contactPositions)[number];
type DecisionRole = (typeof decisionRoles)[number];
type InfluenceLevel = (typeof influenceLevels)[number];
type PreferredCommunicationMethod = (typeof preferredCommunicationMethods)[number];
type RelationshipStrength = (typeof relationshipStrengths)[number];

function isContactRole(value: string): value is ContactRole {
  return contactRoles.includes(value as ContactRole);
}

function isDecisionRole(value: string): value is DecisionRole {
  return decisionRoles.includes(value as DecisionRole);
}

function isInfluenceLevel(value: string): value is InfluenceLevel {
  return influenceLevels.includes(value as InfluenceLevel);
}

function isPreferredCommunicationMethod(value: string): value is PreferredCommunicationMethod {
  return preferredCommunicationMethods.includes(value as PreferredCommunicationMethod);
}

function isRelationshipStrength(value: string): value is RelationshipStrength {
  return relationshipStrengths.includes(value as RelationshipStrength);
}

function optionalOrganizationId(value: string | undefined | null) {
  return value ? (value as Id<"crm_organizations">) : undefined;
}

function optionalAccountId(value: string | undefined | null) {
  return value ? (value as Id<"crm_accounts">) : undefined;
}

function normalizeRequiredText(value: string, field: string) {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError(`${field} is required.`);
  }
  return normalized;
}

function normalizeOptionalText(value: string | undefined) {
  const normalized = value?.trim() ?? "";
  return normalized ? normalized : "";
}

function normalizeOptionalEmail(value: string | undefined) {
  const normalized = normalizeOptionalText(value);
  if (!normalized) {
    return "";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new ConvexError("Email address is invalid.");
  }

  return normalized.toLowerCase();
}

function normalizeImportTimestamp(value: string, fallback: string) {
  const normalized = value.trim();
  return normalized && !Number.isNaN(Date.parse(normalized)) ? normalized : fallback;
}

function normalizeContactRole(
  value: string | undefined,
  organizationId: Id<"crm_organizations"> | undefined,
  accountId: Id<"crm_accounts"> | undefined,
): ContactRole {
  if (value) {
    if (!isContactRole(value)) {
      throw new ConvexError("Contact role is invalid.");
    }
    return value;
  }

  if (organizationId && accountId) {
    return "Shared stakeholder";
  }

  if (accountId) {
    return "Account stakeholder";
  }

  return "Organization stakeholder";
}

function normalizeDecisionRole(value: string | undefined) {
  if (!value) {
    return "";
  }

  if (!isDecisionRole(value)) {
    throw new ConvexError("Decision role is invalid.");
  }

  return value;
}

function normalizeContactPosition(value: string) {
  const normalized = normalizeRequiredText(value, "Position");
  if (!contactPositions.includes(normalized as ContactPosition)) {
    throw new ConvexError("Position is invalid.");
  }
  return normalized as ContactPosition;
}

function normalizeInfluenceLevel(value: string | undefined) {
  if (!value) {
    return "";
  }

  if (!isInfluenceLevel(value)) {
    throw new ConvexError("Influence level is invalid.");
  }

  return value;
}

function normalizePreferredCommunicationMethod(value: string | undefined) {
  if (!value) {
    return "";
  }

  if (!isPreferredCommunicationMethod(value)) {
    throw new ConvexError("Preferred communication method is invalid.");
  }

  return value;
}

function normalizeRelationshipStrength(value: string | undefined) {
  if (!value) {
    return "";
  }

  if (!isRelationshipStrength(value)) {
    throw new ConvexError("Relationship strength is invalid.");
  }

  return value;
}

async function validateLinkTargets(
  ctx: MutationCtx,
  organizationId: Id<"crm_organizations"> | undefined,
  accountId: Id<"crm_accounts"> | undefined,
) {
  if (!organizationId && !accountId) {
    throw new ConvexError("A contact must be linked to an organization, an account, or both.");
  }

  if (organizationId) {
    const organization = await ctx.db.get(organizationId);
    if (!organization) {
      throw new ConvexError("Linked organization was not found.");
    }
  }

  if (accountId) {
    const account = await ctx.db.get(accountId);
    if (!account) {
      throw new ConvexError("Linked account was not found.");
    }
  }
}

async function clearPrimaryContactForOrganization(
  ctx: MutationCtx,
  organizationId: Id<"crm_organizations"> | undefined,
  excludeContactId?: Id<"crm_contacts">,
) {
  if (!organizationId) {
    return;
  }

  const existingContacts = await ctx.db
    .query("crm_contacts")
    .withIndex("by_organizationId", (builder) => builder.eq("organizationId", organizationId))
    .collect();

  for (const contact of existingContacts) {
    if (contact._id === excludeContactId || !contact.isPrimaryForOrganization) {
      continue;
    }

    await ctx.db.patch(contact._id, {
      isPrimaryForOrganization: false,
      updatedAt: new Date().toISOString(),
    });
  }
}

function mapContactProjection(
  document: Doc<"crm_contacts">,
  organizationMap: Map<string, Doc<"crm_organizations">>,
  accountMap: Map<string, Doc<"crm_accounts">>,
) {
  return {
    id: document._id,
    firstName: document.firstName || null,
    lastName: document.lastName || null,
    fullName: document.fullName,
    contactRole: document.contactRole,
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
    preferredCommunicationMethod: document.preferredCommunicationMethod || null,
    relationshipStrength: document.relationshipStrength || null,
    organizationId: document.organizationId ?? null,
    organizationName: document.organizationId ? (organizationMap.get(document.organizationId)?.name ?? null) : null,
    accountId: document.accountId ?? null,
    accountName: document.accountId ? (accountMap.get(document.accountId)?.name ?? null) : null,
    ownerUserId: document.ownerUserId ?? null,
    ownerName: document.ownerName,
    decisionRole: document.decisionRole || null,
    influenceLevel: document.influenceLevel || null,
    isPrimaryForOrganization: document.isPrimaryForOrganization,
    notes: document.notes || null,
    archivedAt: document.archivedAt ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

type ContactArchiveActor = Pick<Doc<"users">, "_id" | "fullName" | "username" | "profileKey">;

function normalizeContactOwnerIdentity(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

export function isContactOwnedByActor(
  actor: ContactArchiveActor,
  contact: Pick<Doc<"crm_contacts">, "ownerUserId" | "ownerName">,
) {
  if (contact.ownerUserId) return contact.ownerUserId === actor._id;
  const owner = normalizeContactOwnerIdentity(contact.ownerName);
  return (
    owner.length > 0 &&
    [actor.fullName, actor.username].some(
      (identity) => normalizeContactOwnerIdentity(identity) === owner,
    )
  );
}

function canActorArchiveContact(
  actor: ContactArchiveActor,
  contact: Pick<Doc<"crm_contacts">, "ownerUserId" | "ownerName">,
) {
  return canActorArchiveRecord(actor.profileKey, isContactOwnedByActor(actor, contact));
}

async function appendContactAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    eventType: AdminAuditEventType;
    contactId: Id<"crm_contacts">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: input.eventType,
    aggregateType: "contact",
    aggregateId: input.contactId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "contacts" },
  });
}

async function appendDecisionProcessAudit(
  ctx: MutationCtx,
  input: {
    actorUserId: Id<"users">;
    actorDisplayName: string;
    organizationId: Id<"crm_organizations">;
    detail: string;
    data?: Record<string, unknown>;
  },
) {
  await appendAdminAuditEvent(ctx, {
    occurredAt: new Date().toISOString(),
    actorUserId: input.actorUserId,
    actorDisplayName: input.actorDisplayName,
    eventType: "organization.decision_process_updated",
    aggregateType: "organization",
    aggregateId: input.organizationId,
    detail: input.detail,
    data: input.data ?? null,
    metadata: { source: "organogram" },
  });
}

function matchesContactSearch(contact: ReturnType<typeof mapContactProjection>, search: string) {
  if (!search) {
    return true;
  }

  const haystack = [
    contact.fullName,
    contact.title,
    contact.position,
    contact.department,
    contact.email,
    contact.phone,
    contact.whatsapp,
    contact.ownerName,
    contact.contactRole,
    contact.decisionRole,
    contact.influenceLevel,
    contact.organizationName,
    contact.accountName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(search);
}

type ContactFilterCriteria = {
  mode: "all" | "organization";
  search?: string;
  organizationId?: string;
  accountId?: string;
  ownerName?: string;
  position?: string;
  decisionRole?: string;
  contactRole?: string;
  // The contact's own province, else its organization's region (region.lib.ts); any of these matches.
  regions?: readonly string[];
  archiveScope: ArchiveScope;
};

function contactRegion(contact: Doc<"crm_contacts">, organizationMap: Map<string, Doc<"crm_organizations">>) {
  return resolveRegion(
    contact.mailingStateProvince,
    contact.organizationId ? organizationMap.get(contact.organizationId)?.region : undefined,
  );
}

// Single filter path for the Contacts list, organization-contact list, and saved-view counts.
function filterContactDocuments(
  contacts: Doc<"crm_contacts">[],
  organizationMap: Map<string, Doc<"crm_organizations">>,
  accountMap: Map<string, Doc<"crm_accounts">>,
  criteria: ContactFilterCriteria,
) {
  const search = criteria.search?.trim().toLowerCase() ?? "";
  const ownerName = criteria.ownerName?.trim() ?? "";
  const position = criteria.position?.trim() ?? "";
  const decisionRole = criteria.decisionRole?.trim() ?? "";
  const contactRole = criteria.contactRole?.trim() ?? "";
  const regions = criteria.regions ?? [];
  return contacts
    .filter((contact) => matchesArchiveScope(contact, criteria.archiveScope))
    .filter((contact) => (criteria.mode === "organization" ? !!contact.organizationId : true))
    .filter((contact) => (criteria.organizationId ? contact.organizationId === criteria.organizationId : true))
    .filter((contact) => (criteria.accountId ? contact.accountId === criteria.accountId : true))
    .filter((contact) => (ownerName ? contact.ownerName === ownerName : true))
    .filter((contact) => (position ? contact.position === position : true))
    .filter((contact) => (decisionRole ? contact.decisionRole === decisionRole : true))
    .filter((contact) => (contactRole ? contact.contactRole === contactRole : true))
    .filter((contact) => matchesAnyRegion(contactRegion(contact, organizationMap), regions))
    .map((contact) => ({ contact, projection: mapContactProjection(contact, organizationMap, accountMap) }))
    .filter((row) => matchesContactSearch(row.projection, search));
}

async function buildContactResults(
  ctx: QueryCtx,
  input: {
    mode: "all" | "organization";
    search?: string;
    organizationId?: Id<"crm_organizations">;
    accountId?: Id<"crm_accounts">;
    ownerName?: string;
    position?: string;
    decisionRole?: string;
    contactRole?: string;
    regions?: readonly string[];
    archiveScope?: ArchiveScope;
    actor?: ContactArchiveActor;
  },
) {
  const archiveScope: ArchiveScope = input.mode === "organization" ? "active" : (input.archiveScope ?? "active");
  const [contacts, organizations, accounts] = await Promise.all([
    ctx.db.query("crm_contacts").collect(),
    ctx.db.query("crm_organizations").collect(),
    ctx.db.query("crm_accounts").collect(),
  ]);

  const organizationMap = new Map(organizations.map((organization) => [organization._id, organization]));
  const accountMap = new Map(accounts.map((account) => [account._id, account]));

  const items = filterContactDocuments(contacts, organizationMap, accountMap, { ...input, archiveScope })
    .map(({ contact, projection }) => ({
      ...projection,
      canArchive: input.actor ? canActorArchiveContact(input.actor, contact) : false,
    }))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  return {
    contacts: items,
    summary: {
      totalContacts: items.length,
      primaryContacts: items.filter((contact) => contact.isPrimaryForOrganization).length,
      decisionMakers: items.filter((contact) => contact.decisionRole === "Final decision maker")
        .length,
      criticalInfluence: items.filter((contact) => contact.influenceLevel === "Critical").length,
    },
    filters: {
      organizations: organizations
        .map((organization) => ({ id: organization._id, name: organization.name }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      accounts: accounts
        .map((account) => ({ id: account._id, name: account.name }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      owners: Array.from(
        new Set(
          contacts
            .filter((contact) => matchesArchiveScope(contact, archiveScope))
            .map((contact) => contact.ownerName),
        ),
      ).sort((a, b) =>
        a.localeCompare(b),
      ),
      regions: distinctRegions(
        contacts
          .filter((contact) => matchesArchiveScope(contact, archiveScope))
          .map((contact) => contactRegion(contact, organizationMap)),
      ),
      positions: [...contactPositions],
      decisionRoles: [...decisionRoles],
      contactRoles: [...contactRoles],
      influenceLevels: [...influenceLevels],
      preferredCommunicationMethods: [...preferredCommunicationMethods],
      relationshipStrengths: [...relationshipStrengths],
    },
  };
}

function getOrganogramBucketLabel(position: string) {
  if (["Principal", "Deputy Principal"].includes(position)) {
    return "Leadership";
  }

  if (["Head of Department", "Teacher"].includes(position)) {
    return "HODs / Teaching";
  }

  if (["Finance/Admin Officer", "Procurement Officer"].includes(position)) {
    return "Admin / Finance";
  }

  if (position === "IT Coordinator") {
    return "IT";
  }

  if (["Organization Board Member", "Owner/Director"].includes(position)) {
    return "Board / Owner";
  }

  return "Other";
}

function buildOrganogramBuckets(contacts: Doc<"crm_contacts">[]) {
  const order = [
    "Leadership",
    "HODs / Teaching",
    "Admin / Finance",
    "IT",
    "Board / Owner",
    "Other",
  ];

  return order
    .map((label) => ({
      label,
      contacts: contacts
        .filter((contact) => getOrganogramBucketLabel(contact.position) === label)
        .sort((left, right) => {
          if (left.isPrimaryForOrganization !== right.isPrimaryForOrganization) {
            return Number(right.isPrimaryForOrganization) - Number(left.isPrimaryForOrganization);
          }
          return left.fullName.localeCompare(right.fullName);
        })
        .map((contact) => ({
          id: contact._id,
          fullName: contact.fullName,
          position: contact.position,
          department: contact.department || null,
          decisionRole: contact.decisionRole || null,
          influenceLevel: contact.influenceLevel || null,
          isPrimaryForOrganization: contact.isPrimaryForOrganization,
          preferredCommunicationMethod: contact.preferredCommunicationMethod || null,
          notes: contact.notes || null,
        })),
    }))
    .filter((bucket) => bucket.contacts.length > 0);
}

export const listContacts = query({
  args: {
    search: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    accountId: v.optional(v.id("crm_accounts")),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.optional(v.string()),
    contactRole: v.optional(v.string()),
    region: v.optional(v.string()),
    regions: v.optional(v.array(v.string())),
    archiveScope: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireContactViewer(ctx);
    return buildContactResults(ctx, {
      mode: "all",
      archiveScope: normalizeArchiveScope(args.archiveScope),
      actor,
      search: args.search,
      organizationId: args.organizationId,
      accountId: args.accountId,
      ownerName: args.ownerName,
      contactRole: args.contactRole,
      regions: pickedRegions(args.region, args.regions),
    });
  },
});

/**
 * One contact as listContacts maps it, so `/contacts?contact=<id>` (e.g. opened in a new tab) shows
 * it even when the current view, filters or archive scope hide it from the list.
 */
export const getContactById = query({
  args: { contactId: v.id("crm_contacts") },
  handler: async (ctx, args) => {
    const actor = await requireContactViewer(ctx);
    const contact = await ctx.db.get(args.contactId);
    if (!contact) return null;
    const organization = contact.organizationId ? await ctx.db.get(contact.organizationId) : null;
    const account = contact.accountId ? await ctx.db.get(contact.accountId) : null;
    return {
      ...mapContactProjection(
        contact,
        new Map(organization ? [[organization._id as string, organization]] : []),
        new Map(account ? [[account._id as string, account]] : []),
      ),
      canArchive: canActorArchiveContact(actor, contact),
    };
  },
});

// Reactive record counts for "All Contacts" and each of the viewer's saved Contacts views.
export const getSavedViewCounts = query({
  args: {},
  handler: async (ctx) => {
    const actor = await requireContactViewer(ctx);
    const [views, contacts, organizations, accounts] = await Promise.all([
      listUserModuleViews(ctx, actor._id, "contacts"),
      ctx.db.query("crm_contacts").collect(),
      ctx.db.query("crm_organizations").collect(),
      ctx.db.query("crm_accounts").collect(),
    ]);
    const organizationMap = new Map<string, Doc<"crm_organizations">>(organizations.map((organization) => [organization._id, organization]));
    const accountMap = new Map<string, Doc<"crm_accounts">>(accounts.map((account) => [account._id, account]));
    return {
      total: contacts.filter((contact) => matchesArchiveScope(contact, "active")).length,
      views: views.map((view) => ({
        viewId: view._id,
        total: filterContactDocuments(contacts, organizationMap, accountMap, {
          mode: "all",
          search: view.searchText,
          accountId: filterValue(view, "accountId"),
          organizationId: filterValue(view, "organizationId"),
          contactRole: filterValue(view, "contactRole"),
          regions: filterValues(view, "region"),
          ownerName: filterValue(view, "ownerName"),
          archiveScope: normalizeArchiveScope(view.options.archiveScope),
        }).length,
      })),
    };
  },
});

export const getMergePreview = query({
  args: { recordIds: v.array(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    await requireContactViewer(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three contacts to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected contacts no longer exists.");
    const records = documents.map((document) => ({
      id: String(document!._id),
      ...document!,
      label: document!.fullName,
      organizationIdentity: `${document!.accountId ?? ""}|${document!.organizationId ?? ""}|${normalizeMergeIdentity(document!.fullName)}`,
    }));
    const signals = sharedMergeSignals(records, [
      { field: "email", label: "Email" },
      { field: "phone", label: "Phone", normalize: normalizeMergePhone },
      { field: "mobile", label: "Mobile", normalize: normalizeMergePhone },
      { field: "organizationIdentity", label: "Name and organization" },
    ]);
    const idSet = new Set(ids.map(String));
    const [demos, activities, deals, tasks] = await Promise.all([
      ctx.db.query("crm_demos").collect(),
      ctx.db.query("crm_organization_activity_entries").collect(),
      ctx.db.query("crm_deals").collect(),
      ctx.db.query("crm_tasks").collect(),
    ]);
    return {
      records,
      signals,
      likelyDuplicate: signals.length > 0,
      relatedCounts: {
        demos: demos.filter((row) => row.contactId && idSet.has(String(row.contactId))).length,
        activities: activities.filter((row) => row.contactId && idSet.has(String(row.contactId)))
          .length,
        deals: deals.filter((row) => row.sourceContactId && idSet.has(String(row.sourceContactId)))
          .length,
        tasks: tasks.filter(
          (row) => row.linkedEntityType === "contact" && idSet.has(row.linkedEntityId),
        ).length,
      },
    };
  },
});

export const mergeContacts = mutation({
  args: {
    recordIds: v.array(v.id("crm_contacts")),
    masterId: v.id("crm_contacts"),
    fieldChoices: v.array(contactMergeChoiceValidator),
    confirmWeakMatch: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireContactEditor(ctx);
    await requireContactDeleter(ctx);
    const ids = Array.from(new Set(args.recordIds));
    if (ids.length < 2 || ids.length > 3)
      throw new ConvexError("Select two or three contacts to merge.");
    const documents = await Promise.all(ids.map((id) => ctx.db.get(id)));
    if (documents.some((document) => !document))
      throw new ConvexError("One of the selected contacts no longer exists.");
    const records = documents.map((document) => ({
      id: String(document!._id),
      ...document!,
      organizationIdentity: `${document!.accountId ?? ""}|${document!.organizationId ?? ""}|${normalizeMergeIdentity(document!.fullName)}`,
    }));
    const signals = sharedMergeSignals(records, [
      { field: "email", label: "Email" },
      { field: "phone", label: "Phone", normalize: normalizeMergePhone },
      { field: "mobile", label: "Mobile", normalize: normalizeMergePhone },
      { field: "organizationIdentity", label: "Name and organization" },
    ]);
    if (!signals.length && !args.confirmWeakMatch)
      throw new ConvexError(
        "Confirm that these contacts should be merged despite having no strong duplicate match.",
      );
    let patch: Record<string, unknown>;
    try {
      patch = buildMergePatch(
        records,
        String(args.masterId),
        args.fieldChoices.map((choice) => ({
          field: choice.field,
          sourceId: String(choice.sourceId),
        })),
        contactMergeFields,
      );
    } catch (error) {
      throw new ConvexError(error instanceof Error ? error.message : "Invalid merge selection.");
    }
    const organizationId = patch.organizationId as Id<"crm_organizations"> | undefined;
    const accountId = patch.accountId as Id<"crm_accounts"> | undefined;
    await validateLinkTargets(ctx, organizationId, accountId);
    const ownerChoice = args.fieldChoices.find((choice) => choice.field === "ownerName");
    const ownerSource = records.find(
      (record) => record.id === String(ownerChoice?.sourceId ?? args.masterId),
    );
    patch.ownerUserId = ownerSource?.ownerUserId;
    const duplicateIds = ids.filter((id) => id !== args.masterId);
    const duplicateIdSet = new Set(duplicateIds.map(String));
    const now = new Date().toISOString();
    const moved = { demos: 0, organizationActivities: 0, deals: 0, tasks: 0 };
    const demos = await ctx.db.query("crm_demos").collect();
    for (const demo of demos)
      if (demo.contactId && duplicateIdSet.has(String(demo.contactId))) {
        await ctx.db.patch(demo._id, {
          contactId: args.masterId,
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.demos += 1;
      }
    const activities = await ctx.db.query("crm_organization_activity_entries").collect();
    for (const activity of activities)
      if (activity.contactId && duplicateIdSet.has(String(activity.contactId))) {
        await ctx.db.patch(activity._id, { contactId: args.masterId });
        moved.organizationActivities += 1;
      }
    const deals = await ctx.db.query("crm_deals").collect();
    for (const deal of deals)
      if (deal.sourceContactId && duplicateIdSet.has(String(deal.sourceContactId))) {
        await ctx.db.patch(deal._id, {
          sourceContactId: args.masterId,
          contactName: String(patch.fullName),
          contactEmail: String(patch.email ?? ""),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.deals += 1;
      }
    const tasks = await ctx.db.query("crm_tasks").collect();
    for (const task of tasks)
      if (task.linkedEntityType === "contact" && duplicateIdSet.has(task.linkedEntityId)) {
        await ctx.db.patch(task._id, {
          linkedEntityId: String(args.masterId),
          linkedEntityLabel: String(patch.fullName),
          contactName: String(patch.fullName),
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        moved.tasks += 1;
      }
    if (patch.isPrimaryForOrganization && organizationId)
      await clearPrimaryContactForOrganization(ctx, organizationId, args.masterId);
    await ctx.db.patch(args.masterId, {
      ...patch,
      updatedAt: now,
      updatedByUserId: actor._id,
    } as Partial<Omit<Doc<"crm_contacts">, "_id" | "_creationTime">>);
    for (const id of duplicateIds) await ctx.db.delete(id);
    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.merged",
      contactId: args.masterId,
      detail: `Merged ${ids.length} contact records into ${String(patch.fullName)}.`,
      data: {
        mergedIds: duplicateIds.map(String),
        selectedFields: args.fieldChoices.map((choice) => choice.field),
        moved,
      },
    });
    return { masterId: args.masterId, mergedIds: duplicateIds, movedCounts: moved };
  },
});

export const listOrganizationContacts = query({
  args: {
    search: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    position: v.optional(v.string()),
    decisionRole: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireOrganizationContactViewer(ctx);
    return buildContactResults(ctx, {
      mode: "organization",
      search: args.search,
      organizationId: args.organizationId,
      position: args.position,
      decisionRole: args.decisionRole,
    });
  },
});

export const createContact = mutation({
  args: {
    fullName: v.string(),
    contactRole: v.optional(v.string()),
    title: v.optional(v.string()),
    position: v.string(),
    department: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    whatsapp: v.optional(v.string()),
    preferredCommunicationMethod: v.optional(v.string()),
    relationshipStrength: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    accountId: v.optional(v.id("crm_accounts")),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.optional(v.string()),
    decisionRole: v.optional(v.string()),
    influenceLevel: v.optional(v.string()),
    isPrimaryForOrganization: v.optional(v.boolean()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const organizationId = args.organizationId;
    const accountId = args.accountId;
    const actor = organizationId
      ? await requireOrganizationContactEditor(ctx)
      : await requireContactEditor(ctx);

    await validateLinkTargets(ctx, organizationId, accountId);

    const now = new Date().toISOString();
    const { ownerUserId, ownerName } = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
    });

    if (args.isPrimaryForOrganization && organizationId) {
      await clearPrimaryContactForOrganization(ctx, organizationId);
    }

    const id = await ctx.db.insert("crm_contacts", {
      fullName: normalizeRequiredText(args.fullName, "Full name"),
      contactRole: normalizeContactRole(args.contactRole, organizationId, accountId),
      title: normalizeOptionalText(args.title),
      position: normalizeContactPosition(args.position),
      department: normalizeOptionalText(args.department),
      email: normalizeOptionalEmail(args.email),
      phone: normalizeOptionalText(args.phone),
      whatsapp: normalizeOptionalText(args.whatsapp),
      preferredCommunicationMethod: normalizePreferredCommunicationMethod(
        args.preferredCommunicationMethod,
      ),
      relationshipStrength: normalizeRelationshipStrength(args.relationshipStrength),
      organizationId,
      accountId,
      ownerUserId: ownerUserId ?? undefined,
      ownerName,
      decisionRole: normalizeDecisionRole(args.decisionRole),
      influenceLevel: normalizeInfluenceLevel(args.influenceLevel),
      isPrimaryForOrganization: args.isPrimaryForOrganization ?? false,
      notes: normalizeOptionalText(args.notes),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    const created = await ctx.db.get(id);
    if (!created) {
      throw new Error("Failed to load newly created contact.");
    }

    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.created",
      contactId: id,
      detail: `Created contact ${created.fullName}.`,
      data: {
        organizationId: created.organizationId ?? null,
        accountId: created.accountId ?? null,
        decisionRole: created.decisionRole || null,
        isPrimaryForOrganization: created.isPrimaryForOrganization,
      },
    });

    return { contactId: id };
  },
});

const contactImportRowValidator = v.object({
  firstName: v.string(),
  lastName: v.string(),
  fullName: v.string(),
  accountName: v.string(),
  email: v.string(),
  title: v.string(),
  department: v.string(),
  phone: v.string(),
  mobile: v.string(),
  notes: v.string(),
  emailOptOut: v.boolean(),
  lastActivityAt: v.string(),
  mailingAddressLine1: v.string(),
  mailingStreet: v.string(),
  mailingCity: v.string(),
  mailingStateProvince: v.string(),
  mailingPostalCode: v.string(),
  mailingCountry: v.string(),
  sourceCreatedAt: v.string(),
  sourceUpdatedAt: v.string(),
});

export const importContacts = mutation({
  args: {
    rows: v.array(contactImportRowValidator),
  },
  handler: async (ctx, args) => {
    if (args.rows.length > 100) {
      throw new ConvexError("Contact imports are limited to 100 rows per batch.");
    }

    const actor = await requireContactEditor(ctx);
    const importOwner = importedContactOwner(actor);
    const now = new Date().toISOString();
    const [existingAccounts, existingContacts] = await Promise.all([
      ctx.db.query("crm_accounts").collect(),
      ctx.db.query("crm_contacts").collect(),
    ]);
    const accountByNormalizedName = new Map(
      existingAccounts.map((account) => [normalizeContactIdentityText(account.name), account]),
    );
    const accountNameById = new Map(
      existingAccounts.map((account) => [String(account._id), account.name]),
    );
    const knownEmails = new Set(
      existingContacts.map((contact) => contactEmailIdentity(contact.email)).filter(Boolean),
    );
    const knownNameAccounts = new Set(
      existingContacts
        .map((contact) =>
          contactNameAccountIdentity(
            contact.fullName,
            contact.accountId ? accountNameById.get(String(contact.accountId)) : undefined,
          ),
        )
        .filter(Boolean),
    );

    const needsAccountCreation = args.rows.some((row) => {
      const accountName = normalizeContactIdentityText(row.accountName);
      return accountName && !accountByNormalizedName.has(accountName);
    });
    if (needsAccountCreation) {
      await requireAccountEditor(ctx);
    }

    let created = 0;
    let duplicates = 0;
    let skipped = 0;
    let accountsCreated = 0;

    for (const row of args.rows) {
      const firstName = normalizeOptionalText(row.firstName);
      const lastName = normalizeOptionalText(row.lastName);
      const fullName =
        normalizeOptionalText(row.fullName) || [firstName, lastName].filter(Boolean).join(" ");
      const accountName = normalizeOptionalText(row.accountName);
      if (!fullName || !accountName) {
        skipped += 1;
        continue;
      }

      const email = normalizeOptionalEmail(row.email);
      const emailIdentity = contactEmailIdentity(email);
      const nameAccountIdentity = contactNameAccountIdentity(fullName, accountName);
      if (
        (emailIdentity && knownEmails.has(emailIdentity)) ||
        (nameAccountIdentity && knownNameAccounts.has(nameAccountIdentity))
      ) {
        duplicates += 1;
        continue;
      }

      const normalizedAccountName = normalizeContactIdentityText(accountName);
      let account = accountByNormalizedName.get(normalizedAccountName);
      if (!account) {
        const accountId = await ctx.db.insert("crm_accounts", {
          name: accountName,
          contactName: fullName,
          dealsCount: 0,
          openDeals: 0,
          touchpoints: 0,
          lastContactAt: normalizeOptionalText(row.lastActivityAt),
          totalValueZar: 0,
          ownerName: actor.fullName,
          industry: "",
          city: normalizeOptionalText(row.mailingCity),
          website: "",
          employeeBand: "",
          notes: "",
          createdAt: now,
          updatedAt: now,
          createdByUserId: actor._id,
          updatedByUserId: actor._id,
        });
        const createdAccount = await ctx.db.get(accountId);
        if (!createdAccount) {
          throw new Error("Failed to load the account created during contact import.");
        }
        account = createdAccount;
        accountByNormalizedName.set(normalizedAccountName, account);
        accountsCreated += 1;
      }

      const createdAt = normalizeImportTimestamp(row.sourceCreatedAt, now);
      const updatedAt = normalizeImportTimestamp(row.sourceUpdatedAt, createdAt);
      const contactId = await ctx.db.insert("crm_contacts", {
        firstName,
        lastName,
        fullName,
        contactRole: "Account stakeholder",
        title: normalizeOptionalText(row.title),
        position: inferContactPosition(row.title, row.department),
        department: normalizeOptionalText(row.department),
        email,
        phone: normalizeOptionalText(row.phone),
        mobile: normalizeOptionalText(row.mobile),
        whatsapp: "",
        emailOptOut: row.emailOptOut,
        lastActivityAt: normalizeOptionalText(row.lastActivityAt),
        mailingAddressLine1: normalizeOptionalText(row.mailingAddressLine1),
        mailingStreet: normalizeOptionalText(row.mailingStreet),
        mailingCity: normalizeOptionalText(row.mailingCity),
        mailingStateProvince: normalizeOptionalText(row.mailingStateProvince),
        mailingPostalCode: normalizeOptionalText(row.mailingPostalCode),
        mailingCountry: normalizeOptionalText(row.mailingCountry),
        preferredCommunicationMethod: email ? "Email" : "",
        relationshipStrength: "",
        accountId: account._id,
        ownerUserId: importOwner.ownerUserId,
        ownerName: importOwner.ownerName,
        decisionRole: "",
        influenceLevel: "",
        isPrimaryForOrganization: false,
        notes: normalizeOptionalText(row.notes),
        createdAt,
        updatedAt,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      await appendContactAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "contact.created",
        contactId,
        detail: `Imported contact ${fullName}.`,
        data: { accountId: account._id, source: "spreadsheet" },
      });

      if (emailIdentity) knownEmails.add(emailIdentity);
      if (nameAccountIdentity) knownNameAccounts.add(nameAccountIdentity);
      created += 1;
    }

    return {
      created,
      updated: 0,
      duplicates,
      skipped,
      accountsCreated,
      total: args.rows.length,
    };
  },
});

export const importOrganizationContacts = mutation({
  args: {
    rows: v.array(v.any()),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationContactEditor(ctx);
    const now = new Date().toISOString();
    const organizations = await ctx.db.query("crm_organizations").collect();
    const organizationOptions = organizations.map((organization) => ({ id: organization._id, name: organization.name }));
    const assignableOwners = await listAssignableOwnerUsers(ctx);
    let created = 0;
    let skipped = 0;

    for (const row of args.rows as Record<string, unknown>[]) {
      const fullName = normalizeOptionalText(String(row.fullName ?? row.name ?? ""));
      const organizationName = normalizeOptionalText(String(row.organizationName ?? row.organization ?? ""));
      if (!fullName || !organizationName) {
        skipped += 1;
        continue;
      }

      const organizationId = findOrganizationIdByName(organizationOptions, organizationName);
      if (!organizationId) {
        skipped += 1;
        continue;
      }

      const normalizedEmail = normalizeOptionalText(String(row.email ?? "")).toLowerCase();
      if (normalizedEmail) {
        const existing = await ctx.db
          .query("crm_contacts")
          .withIndex("by_email", (builder) => builder.eq("email", normalizedEmail))
          .unique();
        if (existing) {
          skipped += 1;
          continue;
        }
      }

      const { ownerUserId, ownerName } = resolveImportedOwner(
        assignableOwners,
        normalizeOptionalText(String(row.ownerName ?? row.owner ?? "")),
        actor,
      );
      const isPrimaryForOrganization =
        normalizeOptionalText(
          String(row.isPrimaryForOrganization ?? row.primary ?? row.isPrimary ?? ""),
        ).toLowerCase() === "true" ||
        normalizeOptionalText(
          String(row.isPrimaryForOrganization ?? row.primary ?? row.isPrimary ?? ""),
        ).toLowerCase() === "yes";

      if (isPrimaryForOrganization) {
        await clearPrimaryContactForOrganization(ctx, organizationId as Id<"crm_organizations">);
      }

      await ctx.db.insert("crm_contacts", {
        fullName,
        contactRole: "Organization stakeholder",
        title: "",
        position: normalizeContactPosition(String(row.position ?? "")),
        department: normalizeOptionalText(String(row.department ?? "")),
        email: normalizedEmail,
        phone: normalizeOptionalText(String(row.phone ?? "")),
        whatsapp: normalizeOptionalText(String(row.whatsapp ?? "")),
        preferredCommunicationMethod: normalizePreferredCommunicationMethod(
          normalizeOptionalText(String(row.preferredCommunicationMethod ?? row.prefComm ?? "")) ||
            undefined,
        ),
        relationshipStrength: normalizeRelationshipStrength(
          normalizeOptionalText(String(row.relationshipStrength ?? "")) || undefined,
        ),
        organizationId: organizationId as Id<"crm_organizations">,
        ownerUserId: ownerUserId ?? undefined,
        ownerName,
        decisionRole: normalizeDecisionRole(
          normalizeOptionalText(String(row.decisionRole ?? "")) || undefined,
        ),
        influenceLevel: normalizeInfluenceLevel(
          normalizeOptionalText(String(row.influenceLevel ?? row.influence ?? "")) || undefined,
        ),
        isPrimaryForOrganization,
        notes: normalizeOptionalText(String(row.notes ?? "")),
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });

      created += 1;
    }

    return { created, skipped };
  },
});

export const updateContact = mutation({
  args: {
    contactId: v.id("crm_contacts"),
    fullName: v.string(),
    contactRole: v.optional(v.string()),
    title: v.optional(v.string()),
    position: v.string(),
    department: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    whatsapp: v.optional(v.string()),
    preferredCommunicationMethod: v.optional(v.string()),
    relationshipStrength: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    accountId: v.optional(v.id("crm_accounts")),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.optional(v.string()),
    decisionRole: v.optional(v.string()),
    influenceLevel: v.optional(v.string()),
    isPrimaryForOrganization: v.optional(v.boolean()),
    notes: v.optional(v.string()),
    // Contact drawer extras; patched only when provided.
    mobile: v.optional(v.string()),
    emailOptOut: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.contactId);
    if (!existing) {
      throw new ConvexError("Contact not found.");
    }
    if (isRecordArchived(existing)) {
      throw new ConvexError("Restore this contact before editing it.");
    }

    const organizationId = args.organizationId;
    const accountId = args.accountId;
    const actor =
      organizationId || existing.organizationId
        ? await requireOrganizationContactEditor(ctx)
        : await requireContactEditor(ctx);

    await validateLinkTargets(ctx, organizationId, accountId);

    const { ownerUserId, ownerName } = await resolveOwnerSelection(ctx, {
      ownerUserId: args.ownerUserId,
      ownerName: args.ownerName,
      actor,
      existing: { ownerUserId: existing.ownerUserId, ownerName: existing.ownerName },
    });
    const isPrimaryForOrganization = args.isPrimaryForOrganization ?? false;

    if (isPrimaryForOrganization && organizationId) {
      await clearPrimaryContactForOrganization(ctx, organizationId, args.contactId);
    }

    await ctx.db.patch(args.contactId, {
      fullName: normalizeRequiredText(args.fullName, "Full name"),
      contactRole: normalizeContactRole(args.contactRole, organizationId, accountId),
      title: normalizeOptionalText(args.title),
      position: normalizeContactPosition(args.position),
      department: normalizeOptionalText(args.department),
      email: normalizeOptionalEmail(args.email),
      phone: normalizeOptionalText(args.phone),
      whatsapp: normalizeOptionalText(args.whatsapp),
      preferredCommunicationMethod: normalizePreferredCommunicationMethod(
        args.preferredCommunicationMethod,
      ),
      relationshipStrength: normalizeRelationshipStrength(args.relationshipStrength),
      organizationId,
      accountId,
      ownerUserId: ownerUserId ?? undefined,
      ownerName,
      decisionRole: normalizeDecisionRole(args.decisionRole),
      influenceLevel: normalizeInfluenceLevel(args.influenceLevel),
      isPrimaryForOrganization,
      notes: normalizeOptionalText(args.notes),
      ...(args.mobile !== undefined ? { mobile: normalizeOptionalText(args.mobile) } : {}),
      ...(args.emailOptOut !== undefined ? { emailOptOut: args.emailOptOut } : {}),
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor._id,
    });

    const updated = await ctx.db.get(args.contactId);
    if (!updated) {
      throw new Error("Failed to load updated contact.");
    }

    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.updated",
      contactId: args.contactId,
      detail: `Updated contact ${updated.fullName}.`,
      data: {
        previousOrganizationId: existing.organizationId ?? null,
        nextOrganizationId: updated.organizationId ?? null,
        previousAccountId: existing.accountId ?? null,
        nextAccountId: updated.accountId ?? null,
        previousDecisionRole: existing.decisionRole || null,
        nextDecisionRole: updated.decisionRole || null,
        previousPrimary: existing.isPrimaryForOrganization,
        nextPrimary: updated.isPrimaryForOrganization,
      },
    });

    return { contactId: args.contactId };
  },
});

export const deleteContact = mutation({
  args: {
    contactId: v.id("crm_contacts"),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.contactId);
    if (!existing) {
      throw new ConvexError("Contact not found.");
    }

    const actor = existing.organizationId
      ? await requireOrganizationContactDeleter(ctx)
      : await requireContactDeleter(ctx);

    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.deleted",
      contactId: args.contactId,
      detail: `Deleted contact ${existing.fullName}.`,
      data: {
        organizationId: existing.organizationId ?? null,
        accountId: existing.accountId ?? null,
        decisionRole: existing.decisionRole || null,
        wasPrimaryForOrganization: existing.isPrimaryForOrganization,
      },
    });

    await ctx.db.delete(args.contactId);
    return { deleted: true };
  },
});

export const deleteOrganizationContacts = mutation({
  args: { contactIds: v.array(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    const actor = await requireOrganizationContactDeleter(ctx);
    const contactIds = Array.from(new Set(args.contactIds));
    if (contactIds.length === 0) {
      throw new ConvexError("Select at least one organization contact to delete.");
    }
    if (contactIds.length > 200) {
      throw new ConvexError("Contact delete batches are limited to 200 records.");
    }

    let deleted = 0;
    for (const contactId of contactIds) {
      const existing = await ctx.db.get(contactId);
      if (!existing?.organizationId) continue;

      const demos = await ctx.db
        .query("crm_demos")
        .withIndex("by_contactId", (q) => q.eq("contactId", contactId))
        .collect();
      for (const demo of demos) {
        await ctx.db.patch(demo._id, {
          contactId: undefined,
          updatedAt: new Date().toISOString(),
          updatedByUserId: actor._id,
        });
      }

      await appendContactAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "contact.deleted",
        contactId,
        detail: `Deleted organization contact ${existing.fullName}.`,
        data: {
          organizationId: existing.organizationId,
          accountId: existing.accountId ?? null,
          detachedDemos: demos.length,
          decisionRole: existing.decisionRole || null,
          wasPrimaryForOrganization: existing.isPrimaryForOrganization,
        },
      });
      await ctx.db.delete(contactId);
      deleted += 1;
    }

    return { deleted };
  },
});

export const setContactsArchived = mutation({
  args: { contactIds: v.array(v.id("crm_contacts")), archived: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await requireContactEditor(ctx);
    const batch = uniqueArchiveBatch(args.contactIds);
    if (batch.error) throw new ConvexError(batch.error);
    const contacts = (await Promise.all(batch.ids.map((contactId) => ctx.db.get(contactId)))).filter(
      (contact): contact is Doc<"crm_contacts"> => contact !== null,
    );
    // Authorize every row before changing any of them.
    const blocked = contacts.filter((contact) => !canActorArchiveContact(actor, contact));
    if (blocked.length) {
      throw new ConvexError(
        ownershipRefusalMessage({
          noun: { singular: "contact", plural: "contacts" },
          archived: args.archived,
          selectedCount: contacts.length,
          blocked: blocked.map((contact) => ({ label: contact.fullName, owner: contact.ownerName })),
        }),
      );
    }

    const now = new Date().toISOString();
    let affected = 0;
    let unchanged = 0;
    for (const contact of contacts) {
      if (isRecordArchived(contact) === args.archived) {
        unchanged += 1;
        continue;
      }
      await ctx.db.patch(contact._id, archivePatch(args.archived, actor._id, now));
      await appendContactAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: args.archived ? "contact.archived" : "contact.restored",
        contactId: contact._id,
        detail: `${args.archived ? "Archived" : "Restored"} contact ${contact.fullName}.`,
      });
      affected += 1;
    }
    return { affected, unchanged, forbidden: 0 };
  },
});

export const deleteContacts = mutation({
  args: { contactIds: v.array(v.id("crm_contacts")) },
  handler: async (ctx, args) => {
    const actor = await requireContactDeleter(ctx);
    const contactIds = Array.from(new Set(args.contactIds));
    if (contactIds.length === 0) {
      throw new ConvexError("Select at least one contact to delete.");
    }
    if (contactIds.length > 200) {
      throw new ConvexError("Contact delete batches are limited to 200 records.");
    }

    let deleted = 0;
    let detachedDemos = 0;
    for (const contactId of contactIds) {
      const existing = await ctx.db.get(contactId);
      if (!existing) continue;

      const demos = await ctx.db
        .query("crm_demos")
        .withIndex("by_contactId", (q) => q.eq("contactId", contactId))
        .collect();
      for (const demo of demos) {
        await ctx.db.patch(demo._id, {
          contactId: undefined,
          updatedAt: new Date().toISOString(),
          updatedByUserId: actor._id,
        });
      }

      await appendContactAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "contact.deleted",
        contactId,
        detail: `Deleted contact ${existing.fullName}.`,
        data: {
          organizationId: existing.organizationId ?? null,
          accountId: existing.accountId ?? null,
          detachedDemos: demos.length,
          decisionRole: existing.decisionRole || null,
          wasPrimaryForOrganization: existing.isPrimaryForOrganization,
        },
      });
      await ctx.db.delete(contactId);
      detachedDemos += demos.length;
      deleted += 1;
    }

    return { deleted, detachedDemos };
  },
});

export const getOrganizationDecisionProcess = query({
  args: {
    organizationId: v.id("crm_organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrganogramViewer(ctx);

    const process = await ctx.db
      .query("crm_organization_decision_processes")
      .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
      .unique();

    return process
      ? {
          id: process._id,
          organizationId: process.organizationId,
          initiator: process.initiator,
          evaluator: process.evaluator,
          budgetOwner: process.budgetOwner,
          signOff: process.signOff,
          influencer: process.influencer,
          process: process.process,
          expectedDecisionAt: process.expectedDecisionAt || null,
          risks: process.risks || null,
        }
      : null;
  },
});

export const upsertOrganizationDecisionProcess = mutation({
  args: {
    organizationId: v.id("crm_organizations"),
    initiator: v.string(),
    evaluator: v.string(),
    budgetOwner: v.string(),
    signOff: v.string(),
    influencer: v.string(),
    process: v.string(),
    expectedDecisionAt: v.optional(v.string()),
    risks: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await requireOrganogramEditor(ctx);
    const organization = await ctx.db.get(args.organizationId);
    if (!organization) {
      throw new ConvexError("Organization not found.");
    }

    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("crm_organization_decision_processes")
      .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        initiator: normalizeRequiredText(args.initiator, "Initiator"),
        evaluator: normalizeRequiredText(args.evaluator, "Evaluator"),
        budgetOwner: normalizeRequiredText(args.budgetOwner, "Budget owner"),
        signOff: normalizeRequiredText(args.signOff, "Sign-off owner"),
        influencer: normalizeRequiredText(args.influencer, "Influencer"),
        process: normalizeRequiredText(args.process, "Decision process"),
        expectedDecisionAt: normalizeOptionalText(args.expectedDecisionAt),
        risks: normalizeOptionalText(args.risks),
        updatedAt: now,
        updatedByUserId: actor._id,
      });

      await appendDecisionProcessAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        organizationId: args.organizationId,
        detail: `Updated decision process for ${organization.name}.`,
        data: {
          previousExpectedDecisionAt: existing.expectedDecisionAt || null,
          nextExpectedDecisionAt: normalizeOptionalText(args.expectedDecisionAt) || null,
        },
      });

      return { decisionProcessId: existing._id };
    }

    const id = await ctx.db.insert("crm_organization_decision_processes", {
      organizationId: args.organizationId,
      initiator: normalizeRequiredText(args.initiator, "Initiator"),
      evaluator: normalizeRequiredText(args.evaluator, "Evaluator"),
      budgetOwner: normalizeRequiredText(args.budgetOwner, "Budget owner"),
      signOff: normalizeRequiredText(args.signOff, "Sign-off owner"),
      influencer: normalizeRequiredText(args.influencer, "Influencer"),
      process: normalizeRequiredText(args.process, "Decision process"),
      expectedDecisionAt: normalizeOptionalText(args.expectedDecisionAt),
      risks: normalizeOptionalText(args.risks),
      createdAt: now,
      updatedAt: now,
      createdByUserId: actor._id,
      updatedByUserId: actor._id,
    });

    await appendDecisionProcessAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      organizationId: args.organizationId,
      detail: `Created decision process for ${organization.name}.`,
      data: {
        expectedDecisionAt: normalizeOptionalText(args.expectedDecisionAt) || null,
      },
    });

    return { decisionProcessId: id };
  },
});

export const getOrganogram = query({
  args: {
    organizationId: v.id("crm_organizations"),
  },
  handler: async (ctx, args) => {
    await requireOrganogramViewer(ctx);

    const organization = await ctx.db.get(args.organizationId);
    if (!organization) {
      throw new ConvexError("Organization not found.");
    }

    const [contacts, process] = await Promise.all([
      ctx.db
        .query("crm_contacts")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .collect()
        .then((rows) => rows.filter((contact) => !isRecordArchived(contact))),
      ctx.db
        .query("crm_organization_decision_processes")
        .withIndex("by_organizationId", (builder) => builder.eq("organizationId", args.organizationId))
        .unique(),
    ]);

    return {
      organization: {
        id: organization._id,
        name: organization.name,
        type: organization.type,
        region: organization.region,
        learnerCount: organization.learnerCount,
        ownerName: organization.ownerName,
      },
      buckets: buildOrganogramBuckets(contacts),
      process: process
        ? {
            id: process._id,
            initiator: process.initiator,
            evaluator: process.evaluator,
            budgetOwner: process.budgetOwner,
            signOff: process.signOff,
            influencer: process.influencer,
            process: process.process,
            expectedDecisionAt: process.expectedDecisionAt || null,
            risks: process.risks || null,
          }
        : null,
    };
  },
});

// Bulk update for Contacts: role, organization/account links, owner, department, and decision metadata.
// Archived contacts and changes that would leave a contact without any organization or account link are skipped.
async function applyContactFieldUpdate(
  ctx: MutationCtx,
  actor: Doc<"users">,
  contactIds: readonly Id<"crm_contacts">[],
  update: NormalizedContactBulkUpdate,
  now: string,
): Promise<BulkOutcomes> {
  const outcomes = new BulkOutcomes();
  let owner: { ownerUserId: Id<"users"> | undefined; ownerName: string } | null = null;
  if (update.field === "organization" && update.value) {
    const organizationId = ctx.db.normalizeId("crm_organizations", update.value);
    const organization = organizationId ? await ctx.db.get(organizationId) : null;
    if (!organization || isRecordArchived(organization)) throw new ConvexError("Choose an active organization.");
  }
  if (update.field === "account" && update.value) {
    const accountId = ctx.db.normalizeId("crm_accounts", update.value);
    const account = accountId ? await ctx.db.get(accountId) : null;
    if (!account || isRecordArchived(account)) throw new ConvexError("Choose an active account.");
  }
  if (update.field === "owner") {
    const ownerUserId = ctx.db.normalizeId("users", update.value);
    if (!ownerUserId) throw new ConvexError("Choose an owner from the list of CRM users.");
    owner = await resolveOwnerSelection(ctx, { ownerUserId, actor });
  }

  for (const contactId of contactIds) {
    const contact = await ctx.db.get(contactId);
    if (!contact || isRecordArchived(contact)) {
      outcomes.mark(contactId, "skipped");
      continue;
    }
    const patch: Partial<Doc<"crm_contacts">> = {};
    if (update.field === "role") {
      if (contact.contactRole !== update.value) patch.contactRole = update.value;
    } else if (update.field === "organization") {
      const organizationId = (update.value ?? undefined) as Id<"crm_organizations"> | undefined;
      if (!contactKeepsLink({ organizationId, accountId: contact.accountId })) {
        outcomes.mark(contactId, "skipped");
        continue;
      }
      if (contact.organizationId !== organizationId) {
        patch.organizationId = organizationId;
        if (contact.isPrimaryForOrganization) patch.isPrimaryForOrganization = false;
      }
    } else if (update.field === "account") {
      const accountId = (update.value ?? undefined) as Id<"crm_accounts"> | undefined;
      if (!contactKeepsLink({ organizationId: contact.organizationId, accountId })) {
        outcomes.mark(contactId, "skipped");
        continue;
      }
      if (contact.accountId !== accountId) patch.accountId = accountId;
    } else if (update.field === "owner") {
      if (owner && (contact.ownerUserId !== owner.ownerUserId || contact.ownerName !== owner.ownerName)) {
        patch.ownerUserId = owner.ownerUserId;
        patch.ownerName = owner.ownerName;
      }
    } else if (update.field === "department") {
      if ((contact.department ?? "") !== update.value) patch.department = update.value;
    } else if ((contact[update.field] ?? "") !== update.value) {
      // Option values were validated against the same lists as the schema unions.
      Object.assign(patch, { [update.field]: update.value });
    }
    if (!Object.keys(patch).length) {
      outcomes.mark(contactId, "unchanged");
      continue;
    }
    await ctx.db.patch(contact._id, { ...patch, updatedAt: now, updatedByUserId: actor._id });
    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.updated",
      contactId: contact._id,
      detail: `Updated ${update.field} on contact ${contact.fullName}.`,
      data: { bulk: true, changedFields: [update.field] },
    });
    outcomes.mark(contactId, "changed");
  }
  return outcomes;
}

// One or more column/value pairs applied to up to 100 Contacts in one transaction.
export const bulkUpdateContactFields = mutation({
  args: { contactIds: v.array(v.id("crm_contacts")), updates: bulkFieldUpdatesValidator },
  handler: async (ctx, args): Promise<BulkUpdateResult> => {
    const actor = await requireContactEditor(ctx);
    const batch = uniqueBulkUpdateBatch(args.contactIds);
    if (batch.error) throw new ConvexError(batch.error);
    const requested = uniqueBulkFieldUpdates(args.updates);
    if (requested.error) throw new ConvexError(requested.error);
    const updates = orderContactBulkUpdates(
      requested.updates.map((item): NormalizedContactBulkUpdate => {
        const parsed = parseContactBulkUpdate(item.field, item.value);
        if (!parsed.ok) throw new ConvexError(parsed.error);
        const { ok: _ok, ...update } = parsed;
        return update as NormalizedContactBulkUpdate;
      }),
    );
    const now = new Date().toISOString();
    const outcomes: BulkOutcomes[] = [];
    for (const update of updates) {
      outcomes.push(await applyContactFieldUpdate(ctx, actor, batch.ids, update, now));
    }
    return combineBulkOutcomes(batch.ids, outcomes);
  },
});

// "Contact left the organization": archive (or unlink) the old contact, optionally create the replacement
// at the same organization/account, and optionally move matching Leads at that organization to the new person.
export const markContactLeftOrganization = mutation({
  args: {
    contactId: v.id("crm_contacts"),
    archiveContact: v.boolean(),
    replacement: v.optional(
      v.object({
        fullName: v.string(),
        email: v.optional(v.string()),
        phone: v.optional(v.string()),
        title: v.optional(v.string()),
        role: v.optional(v.string()),
      }),
    ),
    updateLinkedLeads: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireContactEditor(ctx);
    const contact = await ctx.db.get(args.contactId);
    if (!contact) throw new ConvexError("Contact not found.");
    if (isRecordArchived(contact)) throw new ConvexError("Restore this contact before editing it.");
    const organizationId = contact.organizationId;
    if (!organizationId) throw new ConvexError("This contact is not linked to an organization.");
    if (!args.archiveContact && !contact.accountId) {
      throw new ConvexError(
        "This contact is only linked to the organization, so it cannot be unlinked. Archive it instead.",
      );
    }
    if (args.archiveContact && !canActorArchiveContact(actor, contact)) {
      throw new ConvexError(
        ownershipRefusalMessage({
          noun: { singular: "contact", plural: "contacts" },
          archived: true,
          selectedCount: 1,
          blocked: [{ label: contact.fullName, owner: contact.ownerName }],
        }),
      );
    }

    const replacement = args.replacement
      ? {
          fullName: normalizeRequiredText(args.replacement.fullName, "Replacement name"),
          email: normalizeOptionalEmail(args.replacement.email),
          phone: normalizeOptionalText(args.replacement.phone),
          title: normalizeOptionalText(args.replacement.title),
          role: args.replacement.role,
        }
      : null;
    if (args.updateLinkedLeads && !replacement?.email) {
      throw new ConvexError("Enter the replacement email address to update the linked leads.");
    }

    const now = new Date().toISOString();
    if (args.archiveContact) {
      await ctx.db.patch(contact._id, {
        ...archivePatch(true, actor._id, now),
        isPrimaryForOrganization: false,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    } else {
      await ctx.db.patch(contact._id, {
        organizationId: undefined,
        isPrimaryForOrganization: false,
        updatedAt: now,
        updatedByUserId: actor._id,
      });
    }

    let replacementContactId: Id<"crm_contacts"> | null = null;
    if (replacement) {
      replacementContactId = await ctx.db.insert("crm_contacts", {
        fullName: replacement.fullName,
        contactRole: normalizeContactRole(replacement.role, organizationId, contact.accountId),
        title: replacement.title,
        position: "Other",
        department: "",
        email: replacement.email,
        phone: replacement.phone,
        whatsapp: "",
        preferredCommunicationMethod: normalizePreferredCommunicationMethod(undefined),
        relationshipStrength: normalizeRelationshipStrength(undefined),
        decisionRole: normalizeDecisionRole(undefined),
        influenceLevel: normalizeInfluenceLevel(undefined),
        organizationId,
        accountId: contact.accountId,
        ownerUserId: actor._id,
        ownerName: actor.fullName,
        isPrimaryForOrganization: contact.isPrimaryForOrganization,
        notes: "",
        createdAt: now,
        updatedAt: now,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      await appendContactAudit(ctx, {
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "contact.created",
        contactId: replacementContactId,
        detail: `Created contact ${replacement.fullName} replacing ${contact.fullName}.`,
        data: { organizationId, replacesContactId: contact._id },
      });
    }

    let leadsUpdated = 0;
    const oldEmail = contact.email.trim().toLowerCase();
    if (args.updateLinkedLeads && replacement?.email && oldEmail) {
      const leads = await ctx.db
        .query("crm_leads")
        .withIndex("by_organizationId", (index) => index.eq("organizationId", organizationId))
        .collect();
      const timeZone = await getWorkspaceTimeZone(ctx);
      const [firstName, ...rest] = replacement.fullName.split(/\s+/);
      for (const lead of leads) {
        if (isRecordArchived(lead) || lead.email.trim().toLowerCase() !== oldEmail) continue;
        await ctx.db.patch(lead._id, {
          email: replacement.email,
          contactName: replacement.fullName,
          firstName,
          lastName: rest.join(" "),
          ...(replacement.phone ? { phone: replacement.phone } : {}),
          notes: [
            ...lead.notes,
            {
              date: formatLeadNoteDate(new Date(now), timeZone),
              text: `Contact changed: ${contact.fullName} left the organization; replaced by ${replacement.fullName}.`,
              authorUserId: actor._id,
              authorName: actor.fullName,
              createdAt: now,
            },
          ],
          updatedAt: now,
          updatedByUserId: actor._id,
        });
        await appendAdminAuditEvent(ctx, {
          occurredAt: now,
          actorUserId: actor._id,
          actorDisplayName: actor.fullName,
          eventType: "lead.updated",
          aggregateType: "lead",
          aggregateId: lead._id,
          detail: `Replaced the contact person on lead ${lead.company || lead.name}.`,
          data: {
            contactReplaced: true,
            changedFields: ["email", "contactName", "firstName", "lastName"],
          },
          metadata: { source: "contact-left-organization" },
        });
        leadsUpdated += 1;
      }
    }

    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: args.archiveContact ? "contact.archived" : "contact.updated",
      contactId: contact._id,
      detail: `${contact.fullName} left the organization.`,
      data: {
        leftOrganization: true,
        organizationId,
        archived: args.archiveContact,
        replacementContactId,
        leadsUpdated,
      },
    });

    return {
      archived: args.archiveContact,
      unlinked: !args.archiveContact,
      replacementContactId,
      leadsUpdated,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Contact drawer: activity, notes, demo booking, WhatsApp, and one-to-one email support.
// Organization-linked contacts need Organization-contacts edit; other contacts need Contacts edit.

async function requireContactRecordEditor(ctx: MutationCtx, contactId: Id<"crm_contacts">) {
  const contact = await ctx.db.get(contactId);
  if (!contact) throw new ConvexError("Contact not found.");
  const actor = contact.organizationId ? await requireOrganizationContactEditor(ctx) : await requireContactEditor(ctx);
  if (isRecordArchived(contact)) throw new ConvexError("Restore this contact before editing it.");
  return { actor, contact };
}

async function requireContactRecordEditorByUserId(
  ctx: MutationCtx,
  userId: Id<"users">,
  contactId: Id<"crm_contacts">,
) {
  const actor = await ctx.db.get(userId);
  if (!actor || actor.status !== "active") throw new ConvexError("This account is not active.");
  const contact = await ctx.db.get(contactId);
  if (!contact) throw new ConvexError("Contact not found.");
  const moduleKey = contact.organizationId ? "organization-contacts" : "contacts";
  if (!canAccessOrganizationManagementModule(actor.profileKey, moduleKey, "edit")) {
    throw new ConvexError("You do not have permission to edit this contact.");
  }
  if (isRecordArchived(contact)) throw new ConvexError("Restore this contact before editing it.");
  return { actor, contact };
}

function contactDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export const getContactActivityHistory = query({
  args: { contactId: v.id("crm_contacts") },
  handler: async (ctx, args) => {
    const contact = await ctx.db.get(args.contactId);
    if (!contact) throw new ConvexError("Contact not found.");
    if (contact.organizationId) await requireOrganizationContactViewer(ctx);
    else await requireContactViewer(ctx);
    const [entries, demos] = await Promise.all([
      ctx.db
        .query("crm_contact_activity_entries")
        .withIndex("by_contact_createdAt", (index) => index.eq("contactId", args.contactId))
        .order("desc")
        .take(100),
      ctx.db
        .query("crm_demos")
        .withIndex("by_contactId", (index) => index.eq("contactId", args.contactId))
        .collect(),
    ]);
    const now = new Date().toISOString();
    const upcoming = demos
      .filter(
        (demo) =>
          (demo.status === "Scheduled" || demo.status === "Rescheduled") &&
          (demo.scheduledAt ?? `${demo.scheduledDate}T${demo.scheduledTime}`) >= now,
      )
      .sort((left, right) =>
        (left.scheduledAt ?? left.scheduledDate).localeCompare(right.scheduledAt ?? right.scheduledDate),
      );
    const totals = entries.reduce(
      (sum, entry) => ({
        callsMade: sum.callsMade + entry.callsMade,
        demosGiven: sum.demosGiven + entry.demosGiven,
      }),
      { callsMade: 0, demosGiven: 0 },
    );
    return {
      entries: entries.map((entry) => ({
        id: entry._id,
        userName: entry.userName,
        activityDate: entry.activityDate,
        callsMade: entry.callsMade,
        demosBooked: entry.demosBooked,
        demosGiven: entry.demosGiven,
        demoScheduledDate: entry.demoScheduledDate ?? null,
        demoScheduledTime: entry.demoScheduledTime ?? null,
        note: entry.note,
        createdAt: entry.createdAt,
      })),
      totals: {
        ...totals,
        demosBooked: demos.filter((demo) => demo.status !== "Cancelled").length,
        nextDemo: upcoming[0]
          ? {
              scheduledDate: upcoming[0].scheduledDate,
              scheduledTime: upcoming[0].scheduledTime,
              productLabel: upcoming[0].productLabel,
            }
          : null,
      },
    };
  },
});

export const logContactActivity = mutation({
  args: {
    contactId: v.id("crm_contacts"),
    callsMade: v.number(),
    demosGiven: v.number(),
    note: v.string(),
    demoBooking: v.optional(
      v.object({
        scheduledDate: v.string(),
        scheduledTime: v.string(),
        type: v.string(),
        productLabel: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { actor, contact } = await requireContactRecordEditor(ctx, args.contactId);
    const input = validateContactActivityInput({
      callsMade: args.callsMade,
      demosGiven: args.demosGiven,
      note: args.note,
      hasDemoBooking: Boolean(args.demoBooking),
    });
    if (!input.ok) throw new ConvexError(input.error);

    const now = new Date();
    const nowIso = now.toISOString();
    const timeZone = await getWorkspaceTimeZone(ctx);
    const activityDate = contactDateKey(now, timeZone);
    let scheduledDemoId: Id<"crm_demos"> | undefined;
    let demoSchedule: ReturnType<typeof getDemoTiming> | undefined;
    if (args.demoBooking) {
      await requireDemoEditor(ctx);
      if (!contact.organizationId) {
        throw new ConvexError("Link this contact to an organization before booking a demo.");
      }
      const organization = await ctx.db.get(contact.organizationId);
      if (!organization) throw new ConvexError("The contact's organization was not found.");
      const type = normalizeDemoType(args.demoBooking.type, true);
      const productLabel = normalizeRequiredText(args.demoBooking.productLabel, "Product");
      demoSchedule = getDemoTiming(args.demoBooking.scheduledDate, args.demoBooking.scheduledTime, timeZone, {
        requireFuture: true,
        now,
      });
      const contactEmail = contact.email.trim().toLowerCase();
      const [deals, leads] = await Promise.all([
        ctx.db
          .query("crm_deals")
          .withIndex("by_sourceContactId", (index) => index.eq("sourceContactId", contact._id))
          .collect(),
        contactEmail
          ? ctx.db
              .query("crm_leads")
              .withIndex("by_organizationId", (index) => index.eq("organizationId", contact.organizationId))
              .collect()
          : Promise.resolve([]),
      ]);
      const source = chooseContactDemoSource({
        deals: deals.filter((deal) => isBookableDeal(deal)),
        leads: leads.filter(
          (lead) => isBookableLead(lead) && lead.email.trim().toLowerCase() === contactEmail,
        ),
      }) as { sourceDealId?: Id<"crm_deals">; sourceLeadId?: Id<"crm_leads"> };
      scheduledDemoId = await ctx.db.insert("crm_demos", {
        organizationId: contact.organizationId,
        contactId: contact._id,
        ...source,
        salespersonUserId: actor._id,
        salespersonName: actor.fullName,
        ...demoSchedule,
        type,
        productLabel,
        attendees: [contact.fullName],
        status: "Scheduled",
        outcome: "",
        notes: "",
        nextAction: "",
        followUpDate: "",
        createdAt: nowIso,
        updatedAt: nowIso,
        createdByUserId: actor._id,
        updatedByUserId: actor._id,
      });
      // Online demos get their Google Meet / Zoom link on the server (invitations go out with it).
      if (type === "Online") {
        await ctx.scheduler.runAfter(0, internal.demoMeetingActions.ensureDemoMeeting, {
          demoId: scheduledDemoId,
          actorUserId: actor._id,
        });
      }
      await appendAdminAuditEvent(ctx, {
        occurredAt: nowIso,
        actorUserId: actor._id,
        actorDisplayName: actor.fullName,
        eventType: "demo.scheduled",
        aggregateType: "demo",
        aggregateId: scheduledDemoId,
        detail: `Scheduled demo for ${organization.name} from contact ${contact.fullName}.`,
        data: { organizationId: organization._id, contactId: contact._id, ...source },
        metadata: { source: "contact-detail" },
      });
    }

    const demosBooked = scheduledDemoId ? 1 : 0;
    const existingLog = await ctx.db
      .query("crm_activity_logs")
      .withIndex("by_user_date", (index) => index.eq("userId", actor._id).eq("activityDate", activityDate))
      .first();
    const totals = {
      callsMade: (existingLog?.callsMade ?? 0) + input.callsMade,
      demosBooked: (existingLog?.demosBooked ?? 0) + demosBooked,
      demosGiven: (existingLog?.demosGiven ?? 0) + input.demosGiven,
    };
    if (input.callsMade || input.demosGiven || demosBooked) {
      if (existingLog) {
        await ctx.db.patch(existingLog._id, { ...totals, updatedAt: nowIso, updatedByUserId: actor._id });
      } else {
        await ctx.db.insert("crm_activity_logs", {
          userId: actor._id,
          activityDate,
          ...totals,
          notes: "",
          createdAt: nowIso,
          updatedAt: nowIso,
          createdByUserId: actor._id,
          updatedByUserId: actor._id,
        });
      }
    }
    await ctx.db.patch(contact._id, { lastActivityAt: nowIso, updatedAt: nowIso, updatedByUserId: actor._id });
    const id = await ctx.db.insert("crm_contact_activity_entries", {
      contactId: contact._id,
      userId: actor._id,
      userName: actor.fullName,
      activityDate,
      callsMade: input.callsMade,
      demosBooked,
      demosGiven: input.demosGiven,
      scheduledDemoId,
      demoScheduledDate: demoSchedule?.scheduledDate,
      demoScheduledTime: demoSchedule?.scheduledTime,
      note: input.note,
      createdAt: nowIso,
    });
    // Note text stays out of audit metadata.
    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "activity.logged",
      contactId: contact._id,
      detail: `${actor.fullName} logged activity for contact ${contact.fullName}.`,
      data: { callsMade: input.callsMade, demosBooked, demosGiven: input.demosGiven, hasNote: Boolean(input.note) },
    });
    return { id, scheduledDemoId: scheduledDemoId ?? null };
  },
});

export const recordContactWhatsAppContact = mutation({
  args: { contactId: v.id("crm_contacts") },
  handler: async (ctx, args) => {
    const { actor, contact } = await requireContactRecordEditor(ctx, args.contactId);
    const nowIso = new Date().toISOString();
    await ctx.db.patch(contact._id, { lastActivityAt: nowIso, updatedAt: nowIso, updatedByUserId: actor._id });
    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.whatsapp_opened",
      contactId: contact._id,
      detail: `${actor.fullName} opened WhatsApp for ${contact.fullName}.`,
    });
    return { contactId: contact._id };
  },
});

export const prepareContactEmail = internalMutation({
  args: { actorUserId: v.id("users"), contactId: v.id("crm_contacts") },
  handler: async (ctx, args) => {
    const { actor, contact } = await requireContactRecordEditorByUserId(ctx, args.actorUserId, args.contactId);
    if (contact.emailOptOut) throw new ConvexError("This contact has opted out of email.");
    const recipientEmail = normalizeForecastRecipientEmail(contact.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 254) {
      throw new ConvexError("This contact does not have a valid email address.");
    }
    const suppression = await ctx.db
      .query("crm_forecast_email_suppressions")
      .withIndex("by_recipientEmail", (index) => index.eq("recipientEmail", recipientEmail))
      .unique();
    if (suppression) throw new ConvexError(suppressionReasonLabel(suppression.reason));
    const sender = await requireUserEmailSender(ctx, actor);
    return {
      recipientEmail,
      actorName: externalDisplayName(actor),
      recipientName: contact.fullName || "",
      targetLabel: contact.fullName || "",
      ...sender,
    };
  },
});

export const recordContactEmailSent = internalMutation({
  args: {
    actorUserId: v.id("users"),
    contactId: v.id("crm_contacts"),
    recipientEmail: v.string(),
    providerEmailId: v.string(),
    senderEmail: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorUserId);
    const contact = await ctx.db.get(args.contactId);
    if (!actor || !contact) throw new ConvexError("Contact not found.");
    const nowIso = new Date().toISOString();
    await ctx.db.patch(contact._id, { lastActivityAt: nowIso, updatedAt: nowIso, updatedByUserId: actor._id });
    // Subject and body stay out of audit metadata.
    await appendContactAudit(ctx, {
      actorUserId: actor._id,
      actorDisplayName: actor.fullName,
      eventType: "contact.email_sent",
      contactId: contact._id,
      detail: `${actor.fullName} emailed ${contact.fullName}.`,
      data: {
        recipientEmail: args.recipientEmail,
        senderEmail: args.senderEmail,
        providerEmailId: args.providerEmailId,
      },
    });
    return { contactId: contact._id };
  },
});
