import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { adminAuditEventTypeValidator } from "./adminAudit.lib";
import {
  actionItemValidator,
  conversationKindValidator,
  conversationSourceValidator,
  conversationStatusValidator,
  participantValidator,
  playbookCriterionValidator,
  scorecardValidator,
  sentimentValidator,
  transcriptSegmentValidator,
} from "./conversationValidators";
import {
  socialDestinationValidator,
  socialMediaItemValidator,
  socialPostStatusValidator,
  socialResultValidator,
} from "./socialValidators";
import {
  automationConfigValidator,
  automationStatusValidator,
  automationTemplateValidator,
} from "./automationValidators";
import {
  b2bFiltersValidator,
  b2bProspectFields,
  leadHunterSearchStatusValidator,
  mapsPlaceFields,
  mapsSearchInputValidator,
} from "./leadHunterValidators";
import {
  calendarConferenceProviderValidator,
  calendarLocationModeValidator,
  calendarBlockScopeValidator,
  calendarSourceTypeValidator,
  contactPositionValidator,
  demoStatusValidator,
  demoTypeValidator,
  linkedEntityTypeValidator,
  optionalDecisionRoleValidator,
  optionalDemoOutcomeValidator,
  optionalInfluenceLevelValidator,
  optionalPreferredCommunicationMethodValidator,
  optionalRelationshipStrengthValidator,
  organizationStatusValidator,
  organizationTypeValidator,
  taskPriorityValidator,
  taskStatusValidator,
  taskTypeValidator,
} from "./organizationManagementValidators";

const profileKey = v.union(
  v.literal("sales_only"),
  v.literal("sales_plus_development"),
  v.literal("product_stock_manager"),
  v.literal("sales_manager"),
  v.literal("admin"),
);

const userStatus = v.union(v.literal("active"), v.literal("invited"), v.literal("disabled"));

const auditAggregateType = v.union(
  v.literal("auth"),
  v.literal("activity"),
  v.literal("contact"),
  v.literal("task"),
  v.literal("demo"),
  v.literal("calendar"),
  v.literal("lead_intelligence"),
  v.literal("lead"),
  v.literal("deal"),
  v.literal("user"),
  v.literal("organization"),
  v.literal("settings"),
  v.literal("quote"),
  v.literal("invoice"),
  v.literal("delivery_note"),
  v.literal("forecast"),
  v.literal("product"),
  v.literal("lead_hunter"),
  v.literal("conversation"),
  v.literal("social"),
  v.literal("automation"),
  v.literal("chat"),
);

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    fullName: v.string(),
    username: v.string(),
    passwordHash: v.optional(v.string()),
    status: userStatus,
    profileKey,
    initials: v.string(),
    createdAt: v.string(),
    createdByUserId: v.optional(v.id("users")),
    updatedAt: v.optional(v.string()),
    updatedByUserId: v.optional(v.id("users")),
    lastLoginAt: v.optional(v.string()),
    isBootstrapAdmin: v.optional(v.boolean()),
    emailDisplayName: v.optional(v.string()),
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_username", ["username"])
    .index("by_profileKey", ["profileKey"])
    .index("by_status", ["status"]),

  authSessions: authTables.authSessions,
  authAccounts: authTables.authAccounts,
  authRefreshTokens: authTables.authRefreshTokens,
  authVerificationCodes: authTables.authVerificationCodes,
  authVerifiers: authTables.authVerifiers,
  authRateLimits: authTables.authRateLimits,

  audit_events: defineTable({
    occurredAt: v.string(),
    actorUserId: v.optional(v.id("users")),
    actorDisplayName: v.string(),
    eventType: adminAuditEventTypeValidator,
    aggregateType: auditAggregateType,
    aggregateId: v.string(),
    detail: v.string(),
    data: v.optional(v.any()),
    metadata: v.optional(v.any()),
  })
    .index("by_occurredAt", ["occurredAt"])
    .index("by_actorUserId", ["actorUserId"])
    .index("by_eventType", ["eventType"])
    .index("by_aggregate", ["aggregateType", "aggregateId"]),

  // Single row: workspace defaults plus the admin-edited Company Profile printed on documents and
  // used for email identity (convex/companyProfile.ts; blanks merge over DEFAULT_COMPANY_PROFILE).
  workspace_settings: defineTable({
    companyName: v.string(),
    website: v.string(),
    currency: v.string(),
    timeZone: v.string(),
    legalName: v.optional(v.string()),
    addressLines: v.optional(v.array(v.string())),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    vatNumber: v.optional(v.string()),
    registrationNumber: v.optional(v.string()),
    logoStorageId: v.optional(v.id("_storage")),
    bankAccountName: v.optional(v.string()),
    bankName: v.optional(v.string()),
    bankBranch: v.optional(v.string()),
    bankAccountNumber: v.optional(v.string()),
    paymentTerms: v.optional(v.string()),
    emailSenderDomain: v.optional(v.string()),
    systemSenderName: v.optional(v.string()),
    emailSignOff: v.optional(v.string()),
    updatedAt: v.string(),
    updatedByUserId: v.optional(v.id("users")),
  }),

  security_settings: defineTable({
    requireStrongPasswords: v.boolean(),
    requireTwoFactorAuth: v.boolean(),
    autoSignOutMinutes: v.number(),
    updatedAt: v.string(),
    updatedByUserId: v.optional(v.id("users")),
  }),

  // Single row: company-wide AI assistant settings (convex/ai/settings.ts). Missing values fall back to
  // DEFAULT_CHAT_MODEL_ID / DEFAULT_TRANSCRIPTION_MODEL_ID in convex/ai/settings.lib.ts.
  ai_settings: defineTable({
    chatModelId: v.string(),
    transcriptionModelId: v.string(),
    allowUserModelOverride: v.boolean(),
    updatedAt: v.string(),
    updatedByUserId: v.optional(v.id("users")),
  }),

  // A user's own chat model choice; used only while ai_settings.allowUserModelOverride is on.
  ai_user_settings: defineTable({
    userId: v.id("users"),
    chatModelId: v.optional(v.string()),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  // Single row: cached OpenRouter models that support tool calling, for the model picker.
  ai_model_catalog: defineTable({
    models: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        contextLength: v.number(),
        inputPricePerMillion: v.union(v.number(), v.null()),
        outputPricePerMillion: v.union(v.number(), v.null()),
      }),
    ),
    fetchedAt: v.string(),
  }),

  quote_sender_settings: defineTable({
    userId: v.id("users"),
    companyName: v.string(),
    representative: v.string(),
    website: v.string(),
    updatedAt: v.string(),
    updatedByUserId: v.id("users"),
  }).index("by_userId", ["userId"]),

  // Which automated notification emails each user wants (notificationEmails.ts). A missing key means on.
  user_notification_settings: defineTable({
    userId: v.id("users"),
    prefs: v.object({
      leadAssigned: v.optional(v.boolean()),
      taskDigest: v.optional(v.boolean()),
      taskReminders: v.optional(v.boolean()),
      meetingReminders: v.optional(v.boolean()),
      approvals: v.optional(v.boolean()),
      socialFailures: v.optional(v.boolean()),
      weeklyPipeline: v.optional(v.boolean()),
      chatMentions: v.optional(v.boolean()),
      ownerDigest: v.optional(v.boolean()),
    }),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  user_email_settings: defineTable({
    userId: v.id("users"),
    localPart: v.string(),
    emailAddress: v.string(),
    updatedAt: v.string(),
    updatedByUserId: v.id("users"),
  })
    .index("by_userId", ["userId"])
    .index("by_emailAddress", ["emailAddress"]),

  dev_work_projects: defineTable({
    title: v.string(),
    client: v.string(),
    plannedHours: v.number(),
    hourlyRate: v.number(),
    status: v.union(
      v.literal("Planned"),
      v.literal("In Progress"),
      v.literal("Blocked"),
      v.literal("Completed"),
    ),
    nextStep: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_status", ["status"])
    .index("by_updatedAt", ["updatedAt"]),

  dev_work_logs: defineTable({
    projectId: v.id("dev_work_projects"),
    hours: v.number(),
    workDate: v.string(),
    note: v.string(),
    loggedByUserId: v.id("users"),
    loggedByName: v.string(),
    createdAt: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_workDate", ["workDate"]),

  ai_clinic_cohorts: defineTable({
    organization: v.string(),
    teachers: v.number(),
    status: v.union(
      v.literal("Confirmed"),
      v.literal("Taster booked"),
      v.literal("Proposal sent"),
      v.literal("In conversation"),
      v.literal("Completed"),
      v.literal("Cancelled"),
    ),
    startDate: v.string(),
    seatPrice: v.number(),
    notes: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_status", ["status"])
    .index("by_startDate", ["startDate"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_organizations: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    name: v.string(),
    type: organizationTypeValidator,
    status: organizationStatusValidator,
    location: v.string(),
    region: v.string(),
    website: v.string(),
    phone: v.string(),
    email: v.string(),
    employeeCount: v.number(),
    currentSolutions: v.array(v.string()),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.string(),
    notes: v.string(),
    lastContactAt: v.string(),
    nextFollowUpAt: v.string(),
    contactName: v.optional(v.string()),
    dealsCount: v.optional(v.number()),
    openDeals: v.optional(v.number()),
    touchpoints: v.optional(v.number()),
    totalValueZar: v.optional(v.number()),
    industry: v.optional(v.string()),
    city: v.optional(v.string()),
    employeeBand: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_name", ["name"])
    .index("by_ownerName", ["ownerName"])
    .index("by_status", ["status"])
    .index("by_region", ["region"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_contacts: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    fullName: v.string(),
    title: v.string(),
    position: contactPositionValidator,
    department: v.string(),
    email: v.string(),
    phone: v.string(),
    mobile: v.optional(v.string()),
    whatsapp: v.string(),
    emailOptOut: v.optional(v.boolean()),
    lastActivityAt: v.optional(v.string()),
    mailingAddressLine1: v.optional(v.string()),
    mailingStreet: v.optional(v.string()),
    mailingCity: v.optional(v.string()),
    mailingStateProvince: v.optional(v.string()),
    mailingPostalCode: v.optional(v.string()),
    mailingCountry: v.optional(v.string()),
    preferredCommunicationMethod: optionalPreferredCommunicationMethodValidator,
    relationshipStrength: optionalRelationshipStrengthValidator,
    organizationId: v.optional(v.id("crm_organizations")),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.string(),
    decisionRole: optionalDecisionRoleValidator,
    influenceLevel: optionalInfluenceLevelValidator,
    isPrimaryForOrganization: v.boolean(),
    notes: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_organizationId", ["organizationId"])
    .index("by_email", ["email"])
    .index("by_ownerName", ["ownerName"])
    .index("by_isPrimaryForOrganization", ["isPrimaryForOrganization"])
    .index("by_decisionRole", ["decisionRole"])
    .index("by_influenceLevel", ["influenceLevel"]),

  crm_organization_decision_processes: defineTable({
    organizationId: v.id("crm_organizations"),
    initiator: v.string(),
    evaluator: v.string(),
    budgetOwner: v.string(),
    signOff: v.string(),
    influencer: v.string(),
    process: v.string(),
    expectedDecisionAt: v.string(),
    risks: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_organizationId", ["organizationId"])
    .index("by_expectedDecisionAt", ["expectedDecisionAt"]),

  crm_tasks: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    title: v.string(),
    description: v.string(),
    type: taskTypeValidator,
    status: taskStatusValidator,
    priority: taskPriorityValidator,
    dueDate: v.string(),
    // Optional HH:mm due time in the workspace time zone (taskSchedule.lib.ts).
    dueTime: v.optional(v.string()),
    // UTC instant the reminder fires ("" = none); computed from due date/time and the preset below.
    reminderAt: v.string(),
    reminderMinutesBefore: v.optional(v.number()),
    // reminderAt value the reminder email was sent for (taskReminderEmails.ts).
    reminderEmailSentFor: v.optional(v.string()),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.string(),
    contactName: v.optional(v.string()),
    linkedEntityType: linkedEntityTypeValidator,
    linkedEntityId: v.string(),
    linkedEntityLabel: v.string(),
    isRecurring: v.boolean(),
    recurrenceRule: v.string(),
    completedAt: v.string(),
    sourceTaskId: v.optional(v.id("crm_tasks")),
    // Optional tag from the shared Lead/Deal tag list (dropdown field "tag"), e.g. a follow-up batch.
    tag: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_ownerName", ["ownerName"])
    .index("by_sourceTaskId", ["sourceTaskId"])
    .index("by_dueDate", ["dueDate"])
    .index("by_status", ["status"])
    .index("by_linkedEntity", ["linkedEntityType", "linkedEntityId"])
    .index("by_reminderAt", ["reminderAt"]),

  crm_task_notes: defineTable({
    taskId: v.id("crm_tasks"),
    authorUserId: v.id("users"),
    authorName: v.string(),
    body: v.string(),
    createdAt: v.string(),
  }).index("by_task_createdAt", ["taskId", "createdAt"]),

  crm_email_attachments: defineTable({
    name: v.string(),
    storageId: v.id("_storage"),
    contentType: v.string(),
    size: v.number(),
    kind: v.union(v.literal("price_list"), v.literal("general")),
    active: v.boolean(),
    uploadedByUserId: v.id("users"),
    uploadedByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_kind_active", ["kind", "active"]),

  // Unified log of every outgoing CRM email attempt (all send paths), read by Emails > Reports.
  crm_email_log: defineTable({
    kind: v.union(
      v.literal("bulk"),
      v.literal("lead"),
      v.literal("deal"),
      v.literal("contact"),
      v.literal("organization"),
      v.literal("quote"),
      v.literal("invoice"),
      v.literal("demo_confirmation"),
      v.literal("forecast_campaign"),
      v.literal("calendar_meeting"),
      v.literal("approval"),
      v.literal("bucket_alert"),
      v.literal("task_reminder"),
      v.literal("meeting_reminder"),
      v.literal("lead_assigned"),
      v.literal("task_digest"),
      v.literal("automation_approval"),
      v.literal("automation_status"),
      v.literal("social_failure"),
      v.literal("weekly_pipeline"),
      v.literal("welcome"),
      v.literal("test_email"),
      v.literal("chat_mention"),
      v.literal("owner_digest"),
    ),
    status: v.union(v.literal("sent"), v.literal("failed")),
    senderUserId: v.optional(v.id("users")),
    senderName: v.string(),
    senderEmail: v.string(),
    recipientEmail: v.string(),
    recipientName: v.optional(v.string()),
    subject: v.optional(v.string()),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    targetLabel: v.optional(v.string()),
    providerEmailId: v.optional(v.string()),
    componentEmailId: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorStatus: v.optional(v.number()),
    errorCategory: v.optional(v.union(
        v.literal("rate_limit"),
        v.literal("daily_quota"),
        v.literal("monthly_quota"),
        v.literal("validation"),
        v.literal("invalid_sender"),
        v.literal("suppressed"),
        v.literal("test_mode"),
        v.literal("interrupted"),
        v.literal("missing_sender"),
        v.literal("missing_recipient"),
        v.literal("other"),
      )),
    errorMessage: v.optional(v.string()),
    sourceRef: v.string(),
    attemptedAt: v.string(),
    dayKey: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_sourceRef", ["sourceRef"])
    .index("by_dayKey", ["dayKey"])
    .index("by_sender_dayKey", ["senderUserId", "dayKey"])
    .index("by_status_dayKey", ["status", "dayKey"]),

  // One drawn signature per user, embedded inline in every outgoing email when enabled.
  user_email_signatures: defineTable({
    userId: v.id("users"),
    storageId: v.id("_storage"),
    width: v.number(),
    height: v.number(),
    // Missing = drawn on the signature pad; "uploaded" = an image file (larger display limits).
    source: v.optional(v.union(v.literal("drawn"), v.literal("uploaded"))),
    enabled: v.boolean(),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  // Personal bulk-email templates; managers/admins may share one with the whole team.
  crm_email_templates: defineTable({
    ownerUserId: v.id("users"),
    ownerName: v.string(),
    name: v.string(),
    subject: v.string(),
    body: v.string(),
    bodyDocument: v.optional(v.string()),
    shared: v.boolean(),
    createdAt: v.string(),
    updatedAt: v.string(),
    lastUsedAt: v.optional(v.string()),
    archivedAt: v.optional(v.string()),
  })
    .index("by_owner", ["ownerUserId"])
    .index("by_shared", ["shared"]),

  crm_bulk_emails: defineTable({
    requestKey: v.string(),
    actorUserId: v.id("users"),
    sourceModule: v.union(
      v.literal("tasks"),
      v.literal("leads"),
      v.literal("deals"),
      v.literal("organizations"),
      v.literal("contacts"),
      v.literal("demos"),
      v.literal("quotes"),
    ),
    followUpTasksCreatedAt: v.optional(v.string()),
    subject: v.string(),
    message: v.string(),
    messageDocument: v.optional(v.string()),
    attachmentIds: v.array(v.id("crm_email_attachments")),
    senderEmail: v.string(),
    status: v.union(
      v.literal("sending"),
      v.literal("sent"),
      v.literal("partially_sent"),
      v.literal("failed"),
    ),
    requestedCount: v.number(),
    recipientCount: v.number(),
    excludedCount: v.number(),
    sentCount: v.number(),
    failedCount: v.number(),
    templateId: v.optional(v.id("crm_email_templates")),
    // Lease held while a chunk is sending (bulkEmailActions); cleared when the batch finishes.
    continuingUntil: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_actor_requestKey", ["actorUserId", "requestKey"]),

  crm_bulk_email_messages: defineTable({
    bulkEmailId: v.id("crm_bulk_emails"),
    recipientEmail: v.string(),
    recipientName: v.string(),
    company: v.string(),
    targetType: v.union(
      v.literal("lead"),
      v.literal("deal"),
      v.literal("contact"),
      v.literal("organization"),
    ),
    targetId: v.string(),
    contactId: v.optional(v.id("crm_contacts")),
    sourceIds: v.array(v.string()),
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("failed")),
    providerEmailId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    sentAt: v.optional(v.string()),
    updatedAt: v.string(),
  })
    .index("by_bulkEmailId", ["bulkEmailId"])
    .index("by_bulkEmailId_status", ["bulkEmailId", "status"])
    // Bulk emails a record received (Leads "Email follow-up", leadEmailFollowUp.lib.ts).
    .index("by_target", ["targetType", "targetId"]),

  // WhatsApp module (bulk WhatsApp follow-ups through Zernio; rules in whatsapp.lib.ts).
  // The connected Zernio WhatsApp account messages are sent from (one row).
  crm_whatsapp_settings: defineTable({
    accountId: v.string(),
    accountLabel: v.string(),
    phoneNumber: v.optional(v.string()),
    profileId: v.optional(v.string()),
    webhookId: v.optional(v.string()),
    webhookUrl: v.optional(v.string()),
    updatedByUserId: v.id("users"),
    updatedAt: v.string(),
  }),

  // One bulk WhatsApp send (WhatsApp > Send), like crm_bulk_emails.
  crm_whatsapp_sends: defineTable({
    requestKey: v.string(),
    actorUserId: v.id("users"),
    sourceModule: v.union(
      v.literal("leads"),
      v.literal("deals"),
      v.literal("contacts"),
      v.literal("organizations"),
    ),
    accountId: v.string(),
    templateName: v.string(),
    templateLanguage: v.string(),
    // Template text and placeholder slots as they were when sent (for previews and the log).
    templateComponents: v.string(),
    paramMapping: v.array(
      v.object({
        field: v.union(
          v.literal("first_name"),
          v.literal("name"),
          v.literal("company"),
          v.literal("sender_name"),
          v.literal("booking_link"),
          v.literal("custom"),
        ),
        customValue: v.optional(v.string()),
      }),
    ),
    senderName: v.string(),
    status: v.union(
      v.literal("sending"),
      v.literal("sent"),
      v.literal("partially_sent"),
      v.literal("failed"),
    ),
    requestedCount: v.number(),
    recipientCount: v.number(),
    excludedCount: v.number(),
    sentCount: v.number(),
    failedCount: v.number(),
    continuingUntil: v.optional(v.string()),
    followUpTasksCreatedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_actor_requestKey", ["actorUserId", "requestKey"]),

  // One WhatsApp message to one person; also the WhatsApp log (Reports). Status advances through
  // Zernio webhooks (sent -> delivered -> read -> replied), never backwards.
  crm_whatsapp_messages: defineTable({
    sendId: v.id("crm_whatsapp_sends"),
    actorUserId: v.id("users"),
    phone: v.string(),
    recipientName: v.string(),
    company: v.string(),
    recipientEmail: v.optional(v.string()),
    targetType: v.union(
      v.literal("lead"),
      v.literal("deal"),
      v.literal("contact"),
      v.literal("organization"),
    ),
    targetId: v.string(),
    contactId: v.optional(v.id("crm_contacts")),
    sourceIds: v.array(v.string()),
    templateName: v.string(),
    params: v.optional(v.array(v.string())),
    renderedText: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("read"),
      v.literal("replied"),
      v.literal("failed"),
    ),
    providerMessageId: v.optional(v.string()),
    conversationId: v.optional(v.string()),
    errorCode: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    replyText: v.optional(v.string()),
    sentAt: v.optional(v.string()),
    deliveredAt: v.optional(v.string()),
    readAt: v.optional(v.string()),
    repliedAt: v.optional(v.string()),
    dayKey: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_sendId", ["sendId"])
    .index("by_sendId_status", ["sendId", "status"])
    .index("by_target", ["targetType", "targetId"])
    .index("by_providerMessageId", ["providerMessageId"])
    .index("by_phone", ["phone"])
    .index("by_createdAt", ["createdAt"])
    // Activity "Bulk WhatsApp Sent" per person (activity.ts).
    .index("by_actor_createdAt", ["actorUserId", "createdAt"]),

  // One row per one-to-one WhatsApp a user sent from WhatsApp > Responses (reply or template), written
  // when Zernio accepts it. Kept for Activity "WhatsApp Sent"; chat messages themselves are purged
  // after 7 days, this log is not.
  crm_whatsapp_sent_log: defineTable({
    userId: v.id("users"),
    // The chat message that was sent (may be purged later); one log row per chat message.
    chatMessageId: v.string(),
    kind: v.union(v.literal("reply"), v.literal("template")),
    templateName: v.optional(v.string()),
    phone: v.string(),
    recipientName: v.string(),
    company: v.string(),
    targetType: v.optional(
      v.union(v.literal("lead"), v.literal("deal"), v.literal("contact"), v.literal("organization")),
    ),
    targetId: v.optional(v.string()),
    // First part of the message, for the Activity report.
    preview: v.string(),
    sentAt: v.string(),
  })
    .index("by_user_sentAt", ["userId", "sentAt"])
    .index("by_chatMessageId", ["chatMessageId"]),

  // Numbers that must never get WhatsApp messages (replied STOP, or added in Settings).
  crm_whatsapp_opt_outs: defineTable({
    phone: v.string(),
    reason: v.string(),
    createdByUserId: v.optional(v.id("users")),
    createdAt: v.string(),
  }).index("by_phone", ["phone"]),

  // Zernio webhook deliveries already handled (Zernio retries; the envelope id stays the same).
  // Pruned after 7 days with the chats.
  crm_whatsapp_webhook_events: defineTable({
    eventId: v.string(),
    event: v.string(),
    receivedAt: v.string(),
  })
    .index("by_eventId", ["eventId"])
    .index("by_receivedAt", ["receivedAt"]),

  // WhatsApp > Responses: one chat per customer number on the shared Zernio number. The owner is
  // the salesperson who last messaged the number from the CRM; only they (and admins / Sales
  // Managers) can read or answer it. Deleted 7 days after the last message.
  crm_whatsapp_threads: defineTable({
    phone: v.string(),
    ownerUserId: v.optional(v.id("users")),
    targetType: v.optional(
      v.union(v.literal("lead"), v.literal("deal"), v.literal("contact"), v.literal("organization")),
    ),
    targetId: v.optional(v.string()),
    displayName: v.string(),
    company: v.string(),
    conversationId: v.optional(v.string()),
    lastMessageAt: v.string(),
    lastInboundAt: v.optional(v.string()),
    lastPreview: v.string(),
    lastDirection: v.union(v.literal("in"), v.literal("out")),
    unreadCount: v.number(),
    createdAt: v.string(),
  })
    .index("by_phone", ["phone"])
    .index("by_owner_lastMessageAt", ["ownerUserId", "lastMessageAt"])
    .index("by_lastMessageAt", ["lastMessageAt"]),

  // Messages in a WhatsApp > Responses chat. Text only (media stays on Zernio; we keep its link).
  crm_whatsapp_chat_messages: defineTable({
    threadId: v.id("crm_whatsapp_threads"),
    direction: v.union(v.literal("in"), v.literal("out")),
    text: v.string(),
    mediaType: v.optional(v.string()),
    mediaUrl: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("read"),
      v.literal("failed"),
    ),
    providerMessageId: v.optional(v.string()),
    error: v.optional(v.string()),
    sentByUserId: v.optional(v.id("users")),
    clientKey: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_thread_createdAt", ["threadId", "createdAt"])
    .index("by_thread_clientKey", ["threadId", "clientKey"])
    .index("by_providerMessageId", ["providerMessageId"])
    .index("by_createdAt", ["createdAt"]),

  crm_demos: defineTable({
    confirmationEmail: v.optional(v.object({
      actorUserId: v.id("users"), recipientEmail: v.string(), senderEmail: v.string(), from: v.string(),
      subject: v.string(), message: v.string(), scheduledAt: v.string(),
      status: v.union(v.literal("pending"), v.literal("sending"), v.literal("sent"), v.literal("failed")),
      error: v.optional(v.string()), providerEmailId: v.optional(v.string()), claimedAt: v.optional(v.string()), sentAt: v.optional(v.string()),
    })),
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    sourceLeadId: v.optional(v.id("crm_leads")),
    sourceDealId: v.optional(v.id("crm_deals")),
    // Online demo's Google Meet / Zoom meeting (crm_calendar_events with sourceType "demo").
    calendarEventId: v.optional(v.id("crm_calendar_events")),
    salespersonUserId: v.optional(v.id("users")),
    salespersonName: v.string(),
    scheduledDate: v.string(),
    scheduledTime: v.string(),
    scheduledAt: v.optional(v.string()),
    reminderAt: v.optional(v.string()),
    reminderAcknowledgedAt: v.optional(v.string()),
    type: demoTypeValidator,
    productLabel: v.string(),
    attendees: v.array(v.string()),
    // CRM team members added to a demo that has no online meeting (otherwise the meeting holds them).
    attendeeUserIds: v.optional(v.array(v.id("users"))),
    // Outside guests' emails added to a demo that has no online meeting.
    attendeeEmails: v.optional(v.array(v.string())),
    status: demoStatusValidator,
    outcome: optionalDemoOutcomeValidator,
    notes: v.string(),
    nextAction: v.string(),
    followUpDate: v.string(),
    // When the demo was marked completed, and the day it took place (the reporting day).
    completedAt: v.optional(v.string()),
    completedDate: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_organizationId", ["organizationId"])
    .index("by_contactId", ["contactId"])
    .index("by_sourceLeadId", ["sourceLeadId"])
    .index("by_sourceDealId", ["sourceDealId"])
    .index("by_scheduledDate", ["scheduledDate"])
    .index("by_salesperson_scheduledAt", ["salespersonUserId", "scheduledAt"])
    .index("by_status", ["status"])
    .index("by_salespersonName", ["salespersonName"])
    .index("by_followUpDate", ["followUpDate"]),

  crm_activity_logs: defineTable({
    userId: v.id("users"),
    activityDate: v.string(),
    callsMade: v.number(),
    demosBooked: v.number(),
    demosGiven: v.number(),
    notes: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_user_date", ["userId", "activityDate"])
    .index("by_activityDate", ["activityDate"]),

  // The sales manager's "Easy Task Tracker" (tracker.ts): one row per task in a single running list.
  tracker_tasks: defineTable({
    ownerUserId: v.id("users"),
    position: v.number(),
    task: v.string(),
    priority: v.union(v.literal("high"), v.literal("normal"), v.literal("low")),
    status: v.union(
      v.literal("not_started"),
      v.literal("in_progress"),
      v.literal("waiting"),
      v.literal("on_hold"),
      v.literal("completed"),
    ),
    due: v.string(),
    nextStep: v.string(),
    // Log: each saved Next Step is added with its day label ("03 Nov", or "03 Nov (Admin name)" when an
    // admin wrote it); imported lines keep the sheet's own labels ("Plan", "Wednesday").
    history: v.array(v.object({ label: v.string(), text: v.string(), createdAt: v.string() })),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  }).index("by_owner_position", ["ownerUserId", "position"]),

  crm_lead_activity_entries: defineTable({
    leadId: v.id("crm_leads"),
    userId: v.id("users"),
    userName: v.string(),
    activityDate: v.string(),
    callsMade: v.number(),
    demosBooked: v.number(),
    demosGiven: v.number(),
    scheduledDemoId: v.optional(v.id("crm_demos")),
    demoScheduledDate: v.optional(v.string()),
    demoScheduledTime: v.optional(v.string()),
    note: v.string(),
    createdAt: v.string(),
    sourceAuditEventId: v.optional(v.id("audit_events")),
  })
    .index("by_user_activityDate", ["userId", "activityDate"])
    .index("by_lead_createdAt", ["leadId", "createdAt"])
    .index("by_sourceAuditEventId", ["sourceAuditEventId"]),

  // Contact drawer activity and attributed notes (Contacts module).
  crm_contact_activity_entries: defineTable({
    contactId: v.id("crm_contacts"),
    userId: v.id("users"),
    userName: v.string(),
    activityDate: v.string(),
    callsMade: v.number(),
    demosBooked: v.number(),
    demosGiven: v.number(),
    scheduledDemoId: v.optional(v.id("crm_demos")),
    demoScheduledDate: v.optional(v.string()),
    demoScheduledTime: v.optional(v.string()),
    note: v.string(),
    createdAt: v.string(),
  })
    .index("by_contact_createdAt", ["contactId", "createdAt"])
    .index("by_user_activityDate", ["userId", "activityDate"]),

  crm_organization_activity_entries: defineTable({
    organizationId: v.id("crm_organizations"),
    contactId: v.optional(v.id("crm_contacts")),
    userId: v.id("users"),
    userName: v.string(),
    activityDate: v.string(),
    callsMade: v.number(),
    demosBooked: v.number(),
    demosGiven: v.number(),
    scheduledDemoId: v.optional(v.id("crm_demos")),
    demoScheduledDate: v.optional(v.string()),
    demoScheduledTime: v.optional(v.string()),
    note: v.string(),
    createdAt: v.string(),
    sourceAuditEventId: v.optional(v.id("audit_events")),
  })
    .index("by_user_activityDate", ["userId", "activityDate"])
    .index("by_organization_createdAt", ["organizationId", "createdAt"])
    .index("by_sourceAuditEventId", ["sourceAuditEventId"]),

  crm_deal_activity_entries: defineTable({
    submissionKey: v.optional(v.string()),
    dealId: v.id("crm_deals"),
    userId: v.id("users"),
    userName: v.string(),
    activityDate: v.string(),
    callsMade: v.number(),
    demosBooked: v.number(),
    demosGiven: v.number(),
    scheduledDemoId: v.optional(v.id("crm_demos")),
    demoScheduledDate: v.optional(v.string()),
    demoScheduledTime: v.optional(v.string()),
    note: v.string(),
    createdAt: v.string(),
    sourceAuditEventId: v.optional(v.id("audit_events")),
  })
    .index("by_user_activityDate", ["userId", "activityDate"])
    .index("by_user_submissionKey", ["userId", "submissionKey"])
    .index("by_deal_createdAt", ["dealId", "createdAt"])
    .index("by_sourceAuditEventId", ["sourceAuditEventId"]),

  crm_calendar_events: defineTable({
    title: v.string(),
    startAt: v.string(),
    endAt: v.string(),
    ownerUserId: v.optional(v.id("users")),
    ownerName: v.string(),
    attendeeLabel: v.string(),
    sourceType: calendarSourceTypeValidator,
    sourceId: v.string(),
    locationMode: calendarLocationModeValidator,
    notes: v.string(),
    conferenceProvider: v.optional(calendarConferenceProviderValidator),
    attendeeEmails: v.optional(v.array(v.string())),
    attendeeUserIds: v.optional(v.array(v.id("users"))),
    durationMinutes: v.optional(v.number()),
    providerMeetingId: v.optional(v.string()),
    providerCalendarId: v.optional(v.string()),
    providerEventId: v.optional(v.string()),
    joinUrl: v.optional(v.string()),
    providerManageUrl: v.optional(v.string()),
    linkStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("provisioning"),
        v.literal("ready"),
        v.literal("failed"),
      ),
    ),
    eventStatus: v.optional(v.union(v.literal("scheduled"), v.literal("cancelled"))),
    // Google Meet only: "open" once the CRM set the link so guests join without being let in.
    meetAccess: v.optional(v.union(v.literal("open"), v.literal("failed"))),
    meetAccessError: v.optional(v.string()),
    invitationStatus: v.optional(
      v.union(
        v.literal("not_applicable"),
        v.literal("provider_managed"),
        v.literal("pending"),
        v.literal("sent"),
        v.literal("partial"),
        v.literal("failed"),
      ),
    ),
    sendInvitations: v.optional(v.boolean()),
    requestKey: v.optional(v.string()),
    cancelledAt: v.optional(v.string()),
    // Google's "updated" stamp last applied by the Google -> CRM sync (calendarSync.ts).
    providerUpdatedAt: v.optional(v.string()),
    // Meetings without a video link copied to the organizer's Google Calendar
    // (calendarIntegrations.mirrorMeetingToGoogle). Separate from providerEventId so
    // conferenceProvider logic is untouched.
    googleEventId: v.optional(v.string()),
    googleSyncStatus: v.optional(v.union(v.literal("synced"), v.literal("failed"))),
    googleSyncError: v.optional(v.string()),
    // Busy time: "personal" blocks the owner, "team" blocks everyone (team blocks and team meetings).
    blockScope: v.optional(calendarBlockScopeValidator),
    // Recorded after it happened (calendar.recordPastMeeting): the UTC instant it started. No
    // invitations were sent; Meetings Booked credits this time instead of createdAt.
    recordedHeldAt: v.optional(v.string()),
    // Recorded meetings: the lead, deal or contact the meeting was with (logged on its activity).
    relatedRecordType: v.optional(v.union(v.literal("lead"), v.literal("deal"), v.literal("contact"))),
    relatedRecordId: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_startAt", ["startAt"])
    .index("by_ownerName", ["ownerName"])
    .index("by_sourceType", ["sourceType"])
    .index("by_creator_requestKey", ["createdByUserId", "requestKey"]),

  calendar_provider_connections: defineTable({
    userId: v.id("users"),
    provider: calendarConferenceProviderValidator,
    providerAccountId: v.string(),
    providerEmail: v.string(),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
    status: v.union(v.literal("connected"), v.literal("reauthorization_required")),
    connectedAt: v.string(),
    updatedAt: v.string(),
    // Google only: changes up to this time were read by the Google -> CRM sync (calendarSync.ts).
    eventsSyncedAt: v.optional(v.string()),
  })
    .index("by_user_provider", ["userId", "provider"])
    .index("by_provider_account", ["provider", "providerAccountId"]),

  calendar_oauth_states: defineTable({
    userId: v.id("users"),
    provider: calendarConferenceProviderValidator,
    stateHash: v.string(),
    expiresAt: v.string(),
    createdAt: v.string(),
  })
    .index("by_stateHash", ["stateHash"])
    .index("by_userId", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  google_intelligence_connections: defineTable({
    connectedByUserId: v.id("users"),
    providerAccountId: v.string(),
    providerEmail: v.string(),
    encryptedAccessToken: v.string(),
    encryptedRefreshToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
    status: v.union(
      v.literal("connected"),
      v.literal("reauthorization_required"),
      v.literal("configuration_required"),
    ),
    selectedGaPropertyId: v.optional(v.string()),
    selectedGaPropertyName: v.optional(v.string()),
    selectedAdsCustomerId: v.optional(v.string()),
    selectedAdsCustomerName: v.optional(v.string()),
    adsCurrencyCode: v.optional(v.string()),
    adsTimeZone: v.optional(v.string()),
    brandTerms: v.array(v.string()),
    // Google Ads lead-form sync (googleLeadForms.ts): last successful run and last error.
    leadFormSyncedAt: v.optional(v.string()),
    leadFormSyncError: v.optional(v.string()),
    connectedAt: v.string(),
    updatedAt: v.string(),
  }).index("by_updatedAt", ["updatedAt"]),

  // Public booking links ({{booking_link}}): one per recipient per send. Only the token hash is
  // stored; a link books once (bookingLinks.ts).
  crm_booking_links: defineTable({
    tokenHash: v.string(),
    salesUserId: v.id("users"),
    leadId: v.optional(v.id("crm_leads")),
    dealId: v.optional(v.id("crm_deals")),
    recipientEmail: v.string(),
    recipientName: v.string(),
    company: v.string(),
    // Entered by the booker on a personal link (/meet/<token>).
    recipientPhone: v.optional(v.string()),
    status: v.union(v.literal("open"), v.literal("booking"), v.literal("booked"), v.literal("cancelled")),
    slotStartAt: v.optional(v.string()),
    slotEndAt: v.optional(v.string()),
    claimedAt: v.optional(v.string()),
    demoId: v.optional(v.id("crm_demos")),
    calendarEventId: v.optional(v.id("crm_calendar_events")),
    joinUrl: v.optional(v.string()),
    // "personal": made when someone books through a salesperson's personal link.
    source: v.union(v.literal("automation"), v.literal("manual"), v.literal("personal")),
    createdAt: v.string(),
    expiresAt: v.string(),
    bookedAt: v.optional(v.string()),
    // Reminder emails to the booker (bookingReminders.lib.ts): the meeting start each was sent for.
    reminder24hSentFor: v.optional(v.string()),
    reminder30mSentFor: v.optional(v.string()),
    // Booked through a booking link for a specific time (crm_time_booking_links).
    timeLinkId: v.optional(v.id("crm_time_booking_links")),
    // A registration for a group session: everyone shares the time link's one meeting.
    groupSession: v.optional(v.boolean()),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_salesUser_slot", ["salesUserId", "slotStartAt"])
    .index("by_status_slot", ["status", "slotStartAt"])
    .index("by_lead", ["leadId"])
    .index("by_timeLink", ["timeLinkId"]),

  // Booking links for a specific time (/meet/<token>): the visitor only sees open slots in this
  // window on this day (e.g. 19 November 15:00-16:00). Made from Calendar; the token is meant to
  // be shared, so it is stored as-is. The link stops working when the window ends.
  crm_time_booking_links: defineTable({
    userId: v.id("users"),
    token: v.string(),
    date: v.string(),
    startMinutes: v.number(),
    endMinutes: v.number(),
    meetingMinutes: v.number(),
    // Closes after the first booking (default); otherwise every open slot in the window can be booked.
    singleUse: v.boolean(),
    // Group session: one shared Google Meet for the whole window; any number of people register
    // (up to maxAttendees) and all get the same link. Created with the link.
    group: v.optional(v.boolean()),
    title: v.optional(v.string()),
    maxAttendees: v.optional(v.number()),
    calendarEventId: v.optional(v.id("crm_calendar_events")),
    joinUrl: v.optional(v.string()),
    // Group session: the Lead Tag given to registrants (a "tag" dropdown option), e.g. the campaign.
    tag: v.optional(v.string()),
    // Turned off from the dialog: nobody can book or register any more. Kept (not deleted) so a
    // group session's registrations stay listed under Past sessions.
    disabledAt: v.optional(v.string()),
    expiresAt: v.string(),
    createdAt: v.string(),
  })
    .index("by_token", ["token"])
    .index("by_user_expiresAt", ["userId", "expiresAt"]),

  // Personal booking links (/meet/<token>): one reusable link per salesperson to share anywhere
  // (WhatsApp, signatures). The visitor enters their own details. The token is made to be shared,
  // so it is stored as-is; making a new link replaces (and turns off) the old one.
  crm_personal_booking_links: defineTable({
    userId: v.id("users"),
    token: v.string(),
    createdAt: v.string(),
  })
    .index("by_userId", ["userId"])
    .index("by_token", ["token"]),

  // Singleton: automatic booking email for new Google Ads form leads (round-robin team) and the
  // availability rules used by every booking link.
  booking_automation_settings: defineTable({
    enabled: v.boolean(),
    templateId: v.optional(v.id("crm_email_templates")),
    teamUserIds: v.array(v.id("users")),
    nextIndex: v.number(),
    // Hours per weekday (0 = Sunday); replaces the old single window below.
    weekHours: v.optional(v.array(v.object({ day: v.number(), startMinutes: v.number(), endMinutes: v.number() }))),
    // Legacy single window (rows saved before per-day hours); read only through bookingRulesFromSettings.
    workDays: v.optional(v.array(v.number())),
    dayStartMinutes: v.optional(v.number()),
    dayEndMinutes: v.optional(v.number()),
    meetingMinutes: v.number(),
    minNoticeMinutes: v.number(),
    horizonDays: v.number(),
    bufferMinutes: v.optional(v.number()),
    maxPerDay: v.optional(v.number()),
    // Shown to the person who booked (page, confirmation email, and Google invite description).
    confirmationMessage: v.optional(v.string()),
    lastRunAt: v.optional(v.string()),
    lastRunError: v.optional(v.string()),
    updatedAt: v.string(),
    updatedByUserId: v.optional(v.id("users")),
  }),

  // One row per processed Google Ads lead-form submission, so each is handled exactly once.
  google_lead_form_submissions: defineTable({
    submissionId: v.string(),
    submittedAt: v.string(),
    outcome: v.union(v.literal("created"), v.literal("duplicate"), v.literal("skipped")),
    leadId: v.optional(v.id("crm_leads")),
    campaign: v.optional(v.string()),
    processedAt: v.string(),
  })
    .index("by_submissionId", ["submissionId"])
    .index("by_submittedAt", ["submittedAt"])
    .index("by_leadId", ["leadId"]),

  google_intelligence_oauth_states: defineTable({
    userId: v.id("users"),
    stateHash: v.string(),
    expiresAt: v.string(),
    createdAt: v.string(),
  })
    .index("by_stateHash", ["stateHash"])
    .index("by_expiresAt", ["expiresAt"]),

  google_intelligence_cache: defineTable({
    cacheKey: v.string(),
    reportKey: v.string(),
    payload: v.any(),
    generatedAt: v.string(),
    expiresAt: v.string(),
    staleUntil: v.string(),
    refreshingUntil: v.optional(v.string()),
    updatedAt: v.string(),
  })
    .index("by_cacheKey", ["cacheKey"])
    .index("by_expiresAt", ["expiresAt"]),

  meta_intelligence_connections: defineTable({
    connectedByUserId: v.id("users"),
    providerAccountId: v.string(),
    providerDisplayName: v.string(),
    encryptedAccessToken: v.string(),
    accessTokenExpiresAt: v.string(),
    scopes: v.array(v.string()),
    status: v.union(
      v.literal("connected"),
      v.literal("reauthorization_required"),
      v.literal("configuration_required"),
      v.literal("access_blocked"),
    ),
    selectedAdAccountId: v.optional(v.string()),
    selectedAdAccountName: v.optional(v.string()),
    currencyCode: v.optional(v.string()),
    timeZone: v.optional(v.string()),
    connectedAt: v.string(),
    updatedAt: v.string(),
    leadFormSyncedAt: v.optional(v.string()),
    leadFormSyncError: v.optional(v.string()),
  }).index("by_updatedAt", ["updatedAt"]),

  // Meta lead ad submissions already turned into bucket Leads (metaLeadForms.ts), one row per lead id.
  meta_lead_form_submissions: defineTable({
    submissionId: v.string(),
    submittedAt: v.string(),
    outcome: v.union(v.literal("created"), v.literal("duplicate"), v.literal("skipped")),
    leadId: v.optional(v.id("crm_leads")),
    campaign: v.optional(v.string()),
    processedAt: v.string(),
    // The exact Meta ad (Reports > Meta ads ROI); rows before 2026-11-05 were filled by metaAdBackfill.
    adId: v.optional(v.string()),
    adName: v.optional(v.string()),
    campaignId: v.optional(v.string()),
    campaignName: v.optional(v.string()),
  })
    .index("by_submissionId", ["submissionId"])
    .index("by_submittedAt", ["submittedAt"])
    .index("by_leadId", ["leadId"])
    .index("by_adId", ["adId"]),

  // Last sales-team bucket alert (bucketAlerts.ts). pendingMetaLeads is from the old every-10-leads
  // rule and now stays 0.
  // Salesperson meeting reminder emails already sent (meetingReminderEmails.ts): one row per user,
  // meeting, and stage, holding the start time it was sent for so a rescheduled meeting is emailed again.
  crm_meeting_reminder_emails: defineTable({
    userId: v.id("users"),
    meetingId: v.string(),
    stage: v.union(v.literal("24h"), v.literal("30m")),
    startAt: v.string(),
    sentAt: v.string(),
  }).index("by_user_meeting", ["userId", "meetingId"]),

  // Lead-form Leads waiting for the 08:00 daily summary email (bucketAlerts.ts); rows are removed
  // once the summary has gone out. Names and organizations only, no contact details.
  lead_bucket_alert_queue: defineTable({
    leadId: v.string(),
    name: v.string(),
    organization: v.string(),
    campaign: v.string(),
    sourceLabel: v.string(),
    returningOwner: v.optional(v.string()),
    queuedAt: v.string(),
  }).index("by_queuedAt", ["queuedAt"]),

  lead_bucket_alert_state: defineTable({
    pendingMetaLeads: v.number(),
    lastAlertAt: v.optional(v.string()),
    lastAlertCount: v.optional(v.number()),
    updatedAt: v.string(),
  }),

  meta_intelligence_oauth_states: defineTable({
    userId: v.id("users"),
    stateHash: v.string(),
    expiresAt: v.string(),
    createdAt: v.string(),
  })
    .index("by_stateHash", ["stateHash"])
    .index("by_expiresAt", ["expiresAt"]),

  meta_intelligence_cache: defineTable({
    cacheKey: v.string(),
    reportKey: v.string(),
    payload: v.any(),
    generatedAt: v.string(),
    expiresAt: v.string(),
    staleUntil: v.string(),
    refreshingUntil: v.optional(v.string()),
    updatedAt: v.string(),
  })
    .index("by_cacheKey", ["cacheKey"])
    .index("by_expiresAt", ["expiresAt"]),

  calendar_meeting_invitations: defineTable({
    calendarEventId: v.id("crm_calendar_events"),
    recipientEmail: v.string(),
    kind: v.union(v.literal("invitation"), v.literal("cancellation")),
    status: v.union(v.literal("accepted"), v.literal("failed")),
    providerMessageId: v.optional(v.string()),
    attemptCount: v.number(),
    lastError: v.string(),
    updatedAt: v.string(),
  })
    .index("by_event_kind", ["calendarEventId", "kind"])
    .index("by_event_recipient_kind", ["calendarEventId", "recipientEmail", "kind"]),

  crm_products: defineTable({
    sku: v.string(),
    name: v.string(),
    category: v.string(),
    priceZar: v.number(),
    currency: v.string(),
    stockMode: v.union(
      v.literal("Tracked"),
      v.literal("Unlimited"),
      v.literal("On request"),
      v.literal("Out of stock"),
    ),
    stockQuantity: v.number(),
    lowStockThreshold: v.number(),
    status: v.union(v.literal("Active"), v.literal("Draft"), v.literal("Archived")),
    description: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_sku", ["sku"])
    .index("by_name", ["name"])
    .index("by_stockMode", ["stockMode"])
    .index("by_status", ["status"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_quotes: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    lastSentAt: v.optional(v.string()),
    quoteNumber: v.optional(v.string()),
    legacyQuoteNumber: v.optional(v.string()),
    importSource: v.optional(v.literal("legacy_pdf")),
    organizationName: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    convertedInvoiceId: v.optional(v.id("crm_invoices")),
    sourceDealId: v.optional(v.id("crm_deals")),
    reviewStatus: v.optional(
      v.union(
        v.literal("draft"),
        v.literal("pending_review"),
        v.literal("changes_requested"),
        v.literal("approved"),
      ),
    ),
    revision: v.optional(v.number()),
    approvedRevision: v.optional(v.number()),
    reviewSubmittedAt: v.optional(v.string()),
    reviewSubmittedByUserId: v.optional(v.id("users")),
    reviewedAt: v.optional(v.string()),
    reviewedByUserId: v.optional(v.id("users")),
    reviewNote: v.optional(v.string()),
    reviewOutcomeSeenAt: v.optional(v.string()),
    // Salesperson "Convert to invoice" request awaiting (or returned by) a sales manager.
    conversionStatus: v.optional(v.union(v.literal("pending"), v.literal("returned"))),
    conversionRequestedAt: v.optional(v.string()),
    conversionRequestedByUserId: v.optional(v.id("users")),
    conversionReviewedAt: v.optional(v.string()),
    conversionReviewedByUserId: v.optional(v.id("users")),
    conversionNote: v.optional(v.string()),
    conversionOutcomeSeenAt: v.optional(v.string()),
    taxRatePercent: v.optional(v.number()),
    shippingZar: v.optional(v.number()),
    adjustments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          label: v.string(),
          kind: v.union(v.literal("fee"), v.literal("discount")),
          amountZar: v.number(),
          percent: v.optional(v.number()),
        }),
      ),
    ),
    status: v.union(
      v.literal("Draft"),
      v.literal("Sent"),
      v.literal("Accepted"),
      v.literal("Declined"),
    ),
    quoteDate: v.string(),
    ownerName: v.string(),
    // Set when a manager/admin allocates the quote to the Web Shop (ownerName "Web Shop").
    salesChannel: v.optional(v.literal("webshop")),
    totalZar: v.number(),
    lineCount: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_quoteNumber", ["quoteNumber"])
    .index("by_status", ["status"])
    .index("by_organizationName", ["organizationName"])
    .index("by_organizationId", ["organizationId"])
    .index("by_quoteDate", ["quoteDate"])
    .index("by_convertedInvoiceId", ["convertedInvoiceId"])
    .index("by_sourceDealId", ["sourceDealId"])
    .index("by_creator_createdAt", ["createdByUserId", "createdAt"])
    .index("by_creator_reviewedAt", ["createdByUserId", "reviewedAt"])
    .index("by_updatedAt", ["updatedAt"]),

  document_number_sequences: defineTable({
    kind: v.union(
      v.literal("quote"),
      v.literal("invoice"),
      v.literal("delivery_note"),
      v.literal("statement"),
    ),
    nextNumber: v.number(),
    updatedAt: v.string(),
  }).index("by_kind", ["kind"]),

  // Customer statements issued from Invoices (downloaded or emailed); numbered ST0001, ST0002...
  crm_customer_statements: defineTable({
    statementNumber: v.string(),
    organizationName: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    invoiceId: v.id("crm_invoices"),
    fromDate: v.string(),
    toDate: v.string(),
    closingBalanceZar: v.number(),
    issuedByUserId: v.id("users"),
    issuedAt: v.string(),
    emailedTo: v.optional(v.string()),
  })
    .index("by_statementNumber", ["statementNumber"])
    .index("by_organizationName", ["organizationName"]),

  crm_quote_items: defineTable({
    quoteId: v.id("crm_quotes"),
    productId: v.id("crm_products"),
    productName: v.string(),
    unitPriceZar: v.number(),
    quantity: v.number(),
    lineTotalZar: v.number(),
    createdAt: v.string(),
  })
    .index("by_quote", ["quoteId"])
    .index("by_product", ["productId"]),

  crm_invoices: defineTable({
    invoiceNumber: v.string(),
    organizationName: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    sourceQuoteId: v.optional(v.id("crm_quotes")),
    deliveryNoteId: v.optional(v.id("crm_delivery_notes")),
    taxRatePercent: v.optional(v.number()),
    shippingZar: v.optional(v.number()),
    adjustments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          label: v.string(),
          kind: v.union(v.literal("fee"), v.literal("discount")),
          amountZar: v.number(),
          percent: v.optional(v.number()),
        }),
      ),
    ),
    status: v.union(
      v.literal("Draft"),
      v.literal("Approved"),
      v.literal("Sent"),
      v.literal("Partially Paid"),
      v.literal("Paid"),
      v.literal("Cancelled"),
    ),
    invoiceDate: v.string(),
    paidAt: v.optional(v.string()),
    // Sum of crm_invoice_payments (kept in step with them, for lists).
    amountPaidZar: v.optional(v.number()),
    // Shipping (Partially Paid / Paid): YYYY-MM-DD.
    shipDate: v.optional(v.string()),
    // Paid invoices only, edited by a Sales Manager; shown at the top of the invoice.
    shipVia: v.optional(v.string()),
    trackingNumber: v.optional(v.string()),
    // Set when a Sales Manager reverted a paid invoice back to proforma.
    revertedAt: v.optional(v.string()),
    ownerName: v.string(),
    salesChannel: v.optional(v.literal("webshop")),
    totalZar: v.number(),
    lineCount: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_status", ["status"])
    .index("by_invoiceNumber", ["invoiceNumber"])
    .index("by_organizationName", ["organizationName"])
    .index("by_organizationId", ["organizationId"])
    .index("by_sourceQuoteId", ["sourceQuoteId"])
    .index("by_deliveryNoteId", ["deliveryNoteId"])
    .index("by_updatedAt", ["updatedAt"]),

  // Payments recorded against an invoice (partial or full). Paid in full -> status Paid.
  crm_invoice_payments: defineTable({
    invoiceId: v.id("crm_invoices"),
    amountZar: v.number(),
    paymentDate: v.string(),
    note: v.optional(v.string()),
    recordedByUserId: v.id("users"),
    createdAt: v.string(),
  }).index("by_invoiceId", ["invoiceId"]),

  crm_invoice_items: defineTable({
    invoiceId: v.id("crm_invoices"),
    productId: v.id("crm_products"),
    productName: v.string(),
    unitPriceZar: v.number(),
    quantity: v.number(),
    lineTotalZar: v.number(),
    createdAt: v.string(),
  })
    .index("by_invoice", ["invoiceId"])
    .index("by_product", ["productId"]),

  crm_delivery_notes: defineTable({
    deliveryNoteNumber: v.string(),
    invoiceId: v.id("crm_invoices"),
    sourceQuoteId: v.optional(v.id("crm_quotes")),
    invoiceNumber: v.string(),
    organizationName: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    deliveryDate: v.string(),
    ownerName: v.string(),
    salesChannel: v.optional(v.literal("webshop")),
    lineCount: v.number(),
    stockDeductedAt: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_invoiceId", ["invoiceId"])
    .index("by_deliveryNoteNumber", ["deliveryNoteNumber"])
    .index("by_deliveryDate", ["deliveryDate"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_delivery_note_items: defineTable({
    deliveryNoteId: v.id("crm_delivery_notes"),
    invoiceItemId: v.id("crm_invoice_items"),
    productId: v.id("crm_products"),
    productName: v.string(),
    quantity: v.number(),
    createdAt: v.string(),
  })
    .index("by_deliveryNoteId", ["deliveryNoteId"])
    .index("by_productId", ["productId"]),

  crm_deals: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    lastActivityAt: v.optional(v.string()),
    sourceQuoteId: v.optional(v.id("crm_quotes")),
    quoteProducts: v.optional(
      v.array(
        v.object({
          productId: v.string(),
          name: v.string(),
          quantity: v.number(),
          lineTotalZar: v.number(),
        }),
      ),
    ),
    name: v.string(),
    account: v.string(),
    organizationId: v.optional(v.id("crm_organizations")),
    contactName: v.string(),
    contactEmail: v.string(),
    stage: v.union(
      v.literal("Uncontacted"),
      v.literal("Contacted"),
      v.literal("Demo Given"),
      v.literal("Quote Pending Approval"),
      v.literal("Quote Sent"),
      v.literal("Approved"),
      // Legacy values remain accepted during the staged data migration.
      v.literal("Qualification"),
      v.literal("Proposal"),
      v.literal("Negotiation"),
      v.literal("Closing"),
      v.literal("Closed Won"),
    ),
    status: v.union(
      v.literal("On Track"),
      v.literal("At Risk"),
      v.literal("Blocked"),
      v.literal("Closed Won"),
      v.literal("Closed Lost"),
    ),
    value: v.number(),
    probability: v.union(
      v.literal(0), v.literal(10), v.literal(20), v.literal(40), v.literal(50), v.literal(80), v.literal(100),
    ),
    closeDate: v.string(),
    ownerName: v.string(),
    description: v.optional(v.string()),
    leadSource: v.optional(v.string()),
    lossReason: v.optional(v.string()),
    tag: v.optional(v.string()),
    productId: v.string(),
    quantity: v.number(),
    sourceLeadId: v.optional(v.id("crm_leads")),
    sourceContactId: v.optional(v.id("crm_contacts")),
    lastContactedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_account", ["account"])
    .index("by_organizationId", ["organizationId"])
    .index("by_stage", ["stage"])
    .index("by_status", ["status"])
    .index("by_sourceLeadId", ["sourceLeadId"])
    .index("by_sourceContactId", ["sourceContactId"])
    .index("by_probability", ["probability"])
    .index("by_creator_createdAt", ["createdByUserId", "createdAt"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_forecast_notes: defineTable({
    dealId: v.id("crm_deals"),
    body: v.string(),
    authorUserId: v.id("users"),
    authorName: v.string(),
    createdAt: v.string(),
  })
    .index("by_deal", ["dealId"])
    .index("by_deal_createdAt", ["dealId", "createdAt"]),

  crm_forecast_email_templates: defineTable({
    productId: v.id("crm_products"),
    probability: v.optional(
      v.union(
      v.literal(0), v.literal(10), v.literal(20), v.literal(40), v.literal(50), v.literal(80), v.literal(100),
    ),
    ),
    name: v.string(),
    subject: v.string(),
    body: v.string(),
    bodyDocument: v.optional(v.string()),
    active: v.boolean(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_product", ["productId"])
    .index("by_product_probability", ["productId", "probability"])
    .index("by_active", ["active"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_forecast_email_campaigns: defineTable({
    requestKey: v.string(),
    contentPreparedAt: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("partially_queued"),
      v.literal("sent"),
      v.literal("partially_sent"),
      v.literal("failed"),
    ),
    requestedCount: v.number(),
    queuedCount: v.number(),
    excludedCount: v.number(),
    sentCount: v.optional(v.number()),
    failedCount: v.optional(v.number()),
    initiatedByUserId: v.id("users"),
    initiatedByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.optional(v.string()),
  })
    .index("by_requestKey", ["requestKey"])
    .index("by_initiatedBy", ["initiatedByUserId"])
    .index("by_createdAt", ["createdAt"]),

  // One bounded personalized content snapshot per prepared campaign recipient.
  crm_forecast_email_recipient_snapshots: defineTable({
    campaignId: v.id("crm_forecast_email_campaigns"),
    dealId: v.id("crm_deals"),
    templateId: v.id("crm_forecast_email_templates"),
    productId: v.id("crm_products"),
    recipientEmail: v.string(),
    subject: v.string(),
    body: v.string(),
    bodyDocument: v.optional(v.string()),
  }).index("by_campaign", ["campaignId"]),

  crm_forecast_email_activities: defineTable({
    acceptedAt: v.optional(v.string()),
    dealId: v.id("crm_deals"),
    campaignId: v.id("crm_forecast_email_campaigns"),
    templateId: v.id("crm_forecast_email_templates"),
    productId: v.id("crm_products"),
    recipientEmail: v.string(),
    subjectSnapshot: v.string(),
    bodySnapshot: v.string(),
    bodyDocumentSnapshot: v.optional(v.string()),
    senderEmail: v.optional(v.string()),
    replyToEmail: v.optional(v.string()),
    unsubscribeToken: v.optional(v.string()),
    providerEmailId: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("delivery_delayed"),
      v.literal("bounced"),
      v.literal("complained"),
      v.literal("failed"),
      v.literal("opened"),
      v.literal("clicked"),
    ),
    errorMessage: v.optional(v.string()),
    sentByUserId: v.id("users"),
    sentByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    providerEventAt: v.optional(v.string()),
  })
    .index("by_deal", ["dealId"])
    .index("by_deal_createdAt", ["dealId", "createdAt"])
    .index("by_campaign", ["campaignId"])
    .index("by_recipientEmail", ["recipientEmail"])
    .index("by_providerEmailId", ["providerEmailId"])
    .index("by_unsubscribeToken", ["unsubscribeToken"])
    .index("by_status", ["status"]),

  crm_forecast_email_suppressions: defineTable({
    recipientEmail: v.string(),
    reason: v.union(v.literal("bounced"), v.literal("complained"), v.literal("unsubscribed")),
    sourceActivityId: v.optional(v.id("crm_forecast_email_activities")),
    providerEmailId: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_recipientEmail", ["recipientEmail"])
    .index("by_reason", ["reason"])
    .index("by_updatedAt", ["updatedAt"]),

  crm_forecast_dashboard_preferences: defineTable({
    userId: v.id("users"),
    version: v.number(),
    widgets: v.array(
      v.object({
        key: v.string(),
        visualization: v.string(),
        size: v.union(v.literal("small"), v.literal("medium"), v.literal("full")),
      }),
    ),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  // Owner Portal (convex/ownerPortal.ts): nightly balances that can't be rebuilt from records later.
  owner_metric_snapshots: defineTable({
    dayKey: v.string(),
    openPipelineValue: v.number(),
    openDealCount: v.number(),
    outstandingZar: v.number(),
    overdueZar: v.number(),
    stockValueZar: v.number(),
    createdAt: v.string(),
  }).index("by_dayKey", ["dayKey"]),

  // Owner Portal monthly targets ("YYYY-MM").
  owner_targets: defineTable({
    monthKey: v.string(),
    revenueZar: v.optional(v.number()),
    newLeads: v.optional(v.number()),
    dealsWon: v.optional(v.number()),
    updatedAt: v.string(),
    updatedByUserId: v.id("users"),
  }).index("by_monthKey", ["monthKey"]),

  // Owner Portal AI summary, cached per period ("preset:YYYY-MM-DD").
  owner_ai_summaries: defineTable({
    periodKey: v.string(),
    text: v.string(),
    modelId: v.string(),
    generatedAt: v.string(),
  }).index("by_periodKey", ["periodKey"]),

  crm_reports_dashboard_preferences: defineTable({
    userId: v.id("users"),
    version: v.number(),
    datePreset: v.string(),
    widgets: v.array(
      v.object({
        key: v.string(),
        visualization: v.string(),
        size: v.union(v.literal("small"), v.literal("medium"), v.literal("full")),
      }),
    ),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  crm_deal_bootstrap_state: defineTable({
    key: v.string(),
    seededAt: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  }).index("by_key", ["key"]),

  crm_deal_sales: defineTable({
    transactionDate: v.string(),
    transactionType: v.string(),
    invoiceReceiptNo: v.string(),
    customer: v.string(),
    productDescription: v.string(),
    qtySold: v.number(),
    productCategory: v.string(),
    source: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_transactionDate", ["transactionDate"])
    .index("by_customer", ["customer"])
    .index("by_invoiceReceiptNo", ["invoiceReceiptNo"])
    .index("by_updatedAt", ["updatedAt"]),

  // User-managed dropdown options (dropdownOptions.ts), one row per option of a field from
  // DROPDOWN_FIELDS. nameKey = lowercased, spacing-collapsed name; position = display order.
  crm_dropdown_options: defineTable({
    field: v.string(),
    name: v.string(),
    nameKey: v.string(),
    position: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.optional(v.id("users")),
  })
    .index("by_field_position", ["field", "position"])
    .index("by_field_nameKey", ["field", "nameKey"]),

  crm_saved_views: defineTable({
    userId: v.id("users"),
    module: v.union(
      v.literal("tasks"),
      v.literal("organizations"),
      v.literal("contacts"),
      v.literal("demos"),
    ),
    name: v.string(),
    filters: v.array(v.object({ column: v.string(), value: v.string() })),
    searchText: v.string(),
    displayMode: v.string(),
    visibleColumns: v.array(v.string()),
    pageSize: v.number(),
    options: v.record(v.string(), v.string()),
    isOpen: v.boolean(),
    position: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_user_module", ["userId", "module"]),
  crm_lead_views: defineTable({
    userId: v.id("users"),
    name: v.string(),
    filters: v.array(
      v.object({
        column: v.string(),
        value: v.string(),
        operator: v.optional(v.literal("isBlank")),
      }),
    ),
    searchText: v.string(),
    displayMode: v.union(v.literal("table"), v.literal("kanban")),
    visibleColumns: v.array(v.string()),
    pageSize: v.union(v.literal(30), v.literal(50), v.literal(100)),
    sort: v.optional(v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) })),
    // "Date added" period (addedPeriod.lib.ts); absent means Any time.
    addedPeriod: v.optional(v.string()),
    isOpen: v.boolean(),
    position: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  crm_deal_views: defineTable({
    userId: v.id("users"),
    name: v.string(),
    filters: v.array(
      v.object({
        column: v.string(),
        value: v.string(),
      }),
    ),
    searchText: v.string(),
    displayMode: v.union(v.literal("table"), v.literal("kanban")),
    visibleColumns: v.array(v.string()),
    sort: v.optional(v.object({ key: v.string(), dir: v.union(v.literal("asc"), v.literal("desc")) })),
    // "Date added" period (addedPeriod.lib.ts); absent means Any time.
    addedPeriod: v.optional(v.string()),
    isOpen: v.boolean(),
    position: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
  }).index("by_userId", ["userId"]),

  crm_leads: defineTable({
    archivedAt: v.optional(v.string()),
    archivedByUserId: v.optional(v.id("users")),
    lastActivityAt: v.optional(v.string()),
    name: v.string(),
    ownerUserId: v.optional(v.id("users")),
    leadOwner: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    contactName: v.optional(v.string()),
    company: v.string(),
    title: v.optional(v.string()),
    organizationId: v.optional(v.id("crm_organizations")),
    email: v.string(),
    phone: v.string(),
    mobile: v.optional(v.string()),
    source: v.string(),
    leadSource: v.optional(v.string()),
    score: v.number(),
    status: v.union(
      v.literal("New"),
      v.literal("Working"),
      v.literal("Qualified"),
      v.literal("Disqualified"),
      v.literal("Converted"),
    ),
    leadStatus: v.optional(v.string()),
    ownerName: v.string(),
    value: v.number(),
    industry: v.optional(v.string()),
    annualRevenue: v.optional(v.number()),
    rating: v.optional(v.string()),
    description: v.optional(v.string()),
    firstContactDate: v.optional(v.string()),
    lastContactDate: v.optional(v.string()),
    numberOfTimesContacted: v.optional(v.number()),
    organizationType: v.optional(v.string()),
    streetAddress: v.optional(v.string()),
    state: v.optional(v.string()),
    dataSource: v.optional(v.string()),
    leadConversionTime: v.optional(v.number()),
    overallSalesDuration: v.optional(v.number()),
    lossReason: v.optional(v.string()),
    tag: v.optional(v.string()),
    // "Product Interested" (leadProductInterest.lib.ts): auto-filled from the description/tag when
    // blank; salespeople can change it. Options: Settings > Dropdown fields.
    productInterested: v.optional(v.string()),
    // Every product the lead is interested in (Products catalogue + the managed list). Source of
    // truth when set; `productInterested` is kept as its first entry. Read via leadProductInterests.
    productsInterested: v.optional(v.array(v.string())),
    notes: v.array(
      v.object({
        date: v.string(),
        text: v.string(),
        authorUserId: v.optional(v.id("users")),
        authorName: v.optional(v.string()),
        createdAt: v.optional(v.string()),
      }),
    ),
    convertedDealId: v.optional(v.id("crm_deals")),
    primaryOpportunityId: v.optional(v.id("crm_deals")),
    // When the lead came in: the Meta / Google Ads form submission time (leadFormIngest.ts).
    // Unset for other leads, which show createdAt instead.
    receivedAt: v.optional(v.string()),
    // The Contact this lead was converted from (Contacts → Convert to lead).
    sourceContactId: v.optional(v.id("crm_contacts")),
    createdAt: v.string(),
    updatedAt: v.string(),
    createdByUserId: v.id("users"),
    updatedByUserId: v.id("users"),
  })
    .index("by_company", ["company"])
    .index("by_organizationId", ["organizationId"])
    .index("by_sourceContactId", ["sourceContactId"])
    .index("by_status", ["status"])
    .index("by_ownerName", ["ownerName"])
    .index("by_ownerUserId", ["ownerUserId"])
    .index("by_convertedDealId", ["convertedDealId"])
    .index("by_primaryOpportunityId", ["primaryOpportunityId"])
    .index("by_updatedAt", ["updatedAt"])
    .index("by_email", ["email"]),

  // Lead Hunter: one row per B2B Lead Finder search (an Apify actor run).
  lead_hunter_searches: defineTable({
    tool: v.literal("b2b_lead_finder"),
    input: b2bFiltersValidator,
    status: leadHunterSearchStatusValidator,
    apifyRunId: v.optional(v.string()),
    datasetId: v.optional(v.string()),
    resultCount: v.number(),
    estimatedCostUsd: v.number(),
    errorMessage: v.optional(v.string()),
    pollAttempts: v.number(),
    createdByUserId: v.id("users"),
    createdByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    finishedAt: v.optional(v.string()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_createdByUserId", ["createdByUserId"])
    .index("by_apifyRunId", ["apifyRunId"]),

  // Lead Hunter: decision makers returned by a search; "Add to Leads" sets importedLeadId.
  lead_hunter_prospects: defineTable({
    searchId: v.id("lead_hunter_searches"),
    ...b2bProspectFields,
    importedLeadId: v.optional(v.id("crm_leads")),
    createdAt: v.string(),
  })
    .index("by_searchId", ["searchId"])
    .index("by_searchId_and_getprospectId", ["searchId", "getprospectId"])
    .index("by_email", ["email"]),

  // Lead Hunter: one row per Google Maps Scraper search (an Apify actor run).
  lead_hunter_place_searches: defineTable({
    input: mapsSearchInputValidator,
    status: leadHunterSearchStatusValidator,
    apifyRunId: v.optional(v.string()),
    datasetId: v.optional(v.string()),
    resultCount: v.number(),
    estimatedCostUsd: v.number(),
    errorMessage: v.optional(v.string()),
    pollAttempts: v.number(),
    createdByUserId: v.id("users"),
    createdByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    finishedAt: v.optional(v.string()),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_createdByUserId", ["createdByUserId"]),

  // Lead Hunter: businesses returned by a Google Maps search; "Add to Leads" sets importedLeadId.
  lead_hunter_places: defineTable({
    searchId: v.id("lead_hunter_place_searches"),
    ...mapsPlaceFields,
    importedLeadId: v.optional(v.id("crm_leads")),
    createdAt: v.string(),
  })
    .index("by_searchId", ["searchId"])
    .index("by_searchId_and_placeId", ["searchId", "placeId"]),

  // Conversations: one row per recorded meeting or call, with its AI summary and playbook scorecard.
  // The transcript itself lives in crm_conversation_transcripts so lists stay light.
  crm_conversations: defineTable({
    kind: conversationKindValidator,
    source: conversationSourceValidator,
    externalId: v.string(),
    ownerUserId: v.id("users"),
    ownerName: v.string(),
    title: v.string(),
    startedAt: v.number(),
    durationSec: v.optional(v.number()),
    meetingUrl: v.optional(v.string()),
    shareUrl: v.optional(v.string()),
    participants: v.array(participantValidator),
    leadId: v.optional(v.id("crm_leads")),
    contactId: v.optional(v.id("crm_contacts")),
    linkedLabel: v.optional(v.string()),
    status: conversationStatusValidator,
    providerSummary: v.optional(v.string()),
    summary: v.optional(v.string()),
    keyPoints: v.optional(v.array(v.string())),
    actionItems: v.optional(v.array(actionItemValidator)),
    sentiment: v.optional(sentimentValidator),
    nextSteps: v.optional(v.string()),
    scorecard: v.optional(scorecardValidator),
    aiModelId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    // When the summary was written to the linked lead/contact's activity history.
    loggedToRecordAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
    processedAt: v.optional(v.string()),
  })
    .index("by_source_and_externalId", ["source", "externalId"])
    .index("by_startedAt", ["startedAt"])
    .index("by_ownerUserId_and_startedAt", ["ownerUserId", "startedAt"])
    .index("by_leadId_and_startedAt", ["leadId", "startedAt"])
    .index("by_contactId_and_startedAt", ["contactId", "startedAt"]),

  crm_conversation_transcripts: defineTable({
    conversationId: v.id("crm_conversations"),
    segments: v.array(transcriptSegmentValidator),
    truncated: v.boolean(),
  }).index("by_conversationId", ["conversationId"]),

  // The sales playbook calls are scored against. One row is active; saving bumps its version.
  crm_sales_playbooks: defineTable({
    name: v.string(),
    instructions: v.string(),
    criteria: v.array(playbookCriterionValidator),
    isActive: v.boolean(),
    version: v.number(),
    createdAt: v.string(),
    updatedAt: v.string(),
    updatedByUserId: v.id("users"),
  }).index("by_isActive", ["isActive"]),

  // A user's Fathom connection: the webhook we registered in their Fathom account. The API key is
  // stored AES-GCM encrypted (only to remove the webhook later); the webhook secret verifies deliveries.
  // Neither is ever returned to the browser.
  fathom_connections: defineTable({
    userId: v.id("users"),
    status: v.union(v.literal("active"), v.literal("disconnected")),
    routeToken: v.string(),
    webhookId: v.string(),
    webhookSecret: v.string(),
    encryptedApiKey: v.string(),
    connectedAt: v.string(),
    disconnectedAt: v.optional(v.string()),
    lastEventAt: v.optional(v.string()),
    eventsReceived: v.number(),
  })
    .index("by_userId", ["userId"])
    .index("by_routeToken", ["routeToken"]),

  // Google Meet transcripts connector: one row per ended CRM-booked Google Meet, tracking the look-ups
  // for its transcript (meetTranscripts.ts). "waiting" rows are checked again at nextCheckAt.
  meet_transcript_checks: defineTable({
    calendarEventId: v.id("crm_calendar_events"),
    ownerUserId: v.id("users"),
    meetingCode: v.string(),
    status: v.union(
      v.literal("waiting"),
      v.literal("imported"),
      v.literal("no_transcript"),
      v.literal("unavailable"),
    ),
    attempts: v.number(),
    nextCheckAt: v.number(),
    giveUpAt: v.number(),
    lastMessage: v.optional(v.string()),
    conversationIds: v.optional(v.array(v.id("crm_conversations"))),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_calendarEventId", ["calendarEventId"])
    .index("by_status_and_nextCheckAt", ["status", "nextCheckAt"])
    .index("by_ownerUserId_and_createdAt", ["ownerUserId", "createdAt"]),

  // Social Media CMS (Zernio v2). One row: the Zernio profile social accounts live in, and the v2
  // webhook that reports publishing results (its secret is never sent to the browser).
  social_settings: defineTable({
    profileId: v.string(),
    webhookId: v.optional(v.string()),
    webhookSecret: v.optional(v.string()),
    updatedAt: v.string(),
  }),

  // Social accounts connected in Zernio (refreshed from Zernio by socialActions.syncAccounts).
  social_accounts: defineTable({
    zernioAccountId: v.string(),
    platform: v.string(),
    username: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    profileUrl: v.optional(v.string()),
    status: v.union(v.literal("connected"), v.literal("disconnected")),
    restricted: v.boolean(),
    lastSyncedAt: v.string(),
  }).index("by_zernioAccountId", ["zernioAccountId"]),

  // Posts composed in the CMS. Drafts stay in the CRM; scheduled/now posts are sent to Zernio.
  social_posts: defineTable({
    content: v.string(),
    media: v.array(socialMediaItemValidator),
    destinations: v.array(socialDestinationValidator),
    mode: v.union(v.literal("draft"), v.literal("now"), v.literal("scheduled")),
    scheduledFor: v.optional(v.number()),
    timezone: v.optional(v.string()),
    status: socialPostStatusValidator,
    zernioPostId: v.optional(v.string()),
    results: v.array(socialResultValidator),
    lastError: v.optional(v.string()),
    submitVersion: v.number(),
    // When it was (or will be) published, for ordering the list and calendar.
    sortAt: v.number(),
    createdByUserId: v.id("users"),
    createdByName: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_sortAt", ["sortAt"])
    .index("by_status_and_sortAt", ["status", "sortAt"])
    .index("by_zernioPostId", ["zernioPostId"]),

  // Automations built in the CRM and run by Zernio (comment automations and workflows). Salespeople
  // build drafts; an admin or sales manager activates them. captureSecret is server-only.
  crm_automations: defineTable({
    name: v.string(),
    template: automationTemplateValidator,
    platform: v.string(),
    zernioAccountId: v.string(),
    accountLabel: v.string(),
    config: automationConfigValidator,
    status: automationStatusValidator,
    zernioKind: v.union(v.literal("workflow"), v.literal("comment")),
    zernioId: v.optional(v.string()),
    routeToken: v.optional(v.string()),
    captureSecret: v.optional(v.string()),
    leadsCaptured: v.number(),
    lastError: v.optional(v.string()),
    reviewNote: v.optional(v.string()),
    ownerUserId: v.id("users"),
    ownerName: v.string(),
    approvedByName: v.optional(v.string()),
    approvedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_ownerUserId", ["ownerUserId"])
    .index("by_status", ["status"])
    .index("by_routeToken", ["routeToken"]),

  // Leads created by a lead-capture automation, one per chat contact, so a repeat goes to the same lead.
  crm_automation_leads: defineTable({
    automationId: v.id("crm_automations"),
    contactKey: v.string(),
    leadId: v.id("crm_leads"),
    createdAt: v.string(),
  }).index("by_automationId_and_contactKey", ["automationId", "contactKey"]),
  // Team Messages (Slack-style chat). Rules in chat.lib.ts, functions in chat.ts.
  chat_channels: defineTable({
    kind: v.union(v.literal("public"), v.literal("private"), v.literal("dm")),
    name: v.optional(v.string()),
    topic: v.optional(v.string()),
    description: v.optional(v.string()),
    createdByUserId: v.id("users"),
    dmKey: v.optional(v.string()),
    archivedAt: v.optional(v.number()),
    lastMessageAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_name", ["name"])
    .index("by_dmKey", ["dmKey"])
    .index("by_kind", ["kind"]),

  chat_members: defineTable({
    channelId: v.id("chat_channels"),
    userId: v.id("users"),
    role: v.union(v.literal("owner"), v.literal("member")),
    lastReadAt: v.number(),
    muted: v.optional(v.boolean()),
    joinedAt: v.number(),
  })
    .index("by_channel", ["channelId"])
    .index("by_user", ["userId"])
    .index("by_channel_user", ["channelId", "userId"]),

  chat_messages: defineTable({
    channelId: v.id("chat_channels"),
    authorUserId: v.id("users"),
    body: v.string(),
    parentMessageId: v.optional(v.id("chat_messages")),
    replyCount: v.number(),
    lastReplyAt: v.optional(v.number()),
    replyUserIds: v.array(v.id("users")),
    mentionUserIds: v.array(v.id("users")),
    mentionsChannel: v.optional(v.boolean()),
    attachments: v.array(
      v.object({
        storageId: v.id("_storage"),
        name: v.string(),
        contentType: v.optional(v.string()),
        size: v.number(),
      }),
    ),
    recordRefs: v.array(
      v.object({
        type: v.union(v.literal("lead"), v.literal("contact"), v.literal("task")),
        id: v.string(),
      }),
    ),
    editedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
  })
    .index("by_channel", ["channelId"])
    .index("by_channel_parent", ["channelId", "parentMessageId"])
    .index("by_parent", ["parentMessageId"]),

  chat_reactions: defineTable({
    messageId: v.id("chat_messages"),
    userId: v.id("users"),
    emoji: v.string(),
  })
    .index("by_message", ["messageId"])
    .index("by_message_user_emoji", ["messageId", "userId", "emoji"]),

  user_presence: defineTable({
    userId: v.id("users"),
    lastSeenAt: v.number(),
  }).index("by_userId", ["userId"]),
});
