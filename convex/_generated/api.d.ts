/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as activity from "../activity.js";
import type * as activityCounters from "../activityCounters.js";
import type * as addedPeriod from "../addedPeriod.js";
import type * as adminAudit from "../adminAudit.js";
import type * as adminAuth from "../adminAuth.js";
import type * as adminDashboard from "../adminDashboard.js";
import type * as adminOps from "../adminOps.js";
import type * as adminSettings from "../adminSettings.js";
import type * as adminUsers from "../adminUsers.js";
import type * as ai_agent from "../ai/agent.js";
import type * as ai_automationTools from "../ai/automationTools.js";
import type * as ai_charts from "../ai/charts.js";
import type * as ai_chat from "../ai/chat.js";
import type * as ai_chatTools from "../ai/chatTools.js";
import type * as ai_conversationTools from "../ai/conversationTools.js";
import type * as ai_crmEdits from "../ai/crmEdits.js";
import type * as ai_crmTools from "../ai/crmTools.js";
import type * as ai_help from "../ai/help.js";
import type * as ai_leadHunterTools from "../ai/leadHunterTools.js";
import type * as ai_meetingActions from "../ai/meetingActions.js";
import type * as ai_models from "../ai/models.js";
import type * as ai_moduleAccess from "../ai/moduleAccess.js";
import type * as ai_moduleToolDefs from "../ai/moduleToolDefs.js";
import type * as ai_rateLimits from "../ai/rateLimits.js";
import type * as ai_readTools from "../ai/readTools.js";
import type * as ai_settings from "../ai/settings.js";
import type * as ai_socialTools from "../ai/socialTools.js";
import type * as ai_threads from "../ai/threads.js";
import type * as ai_toolAccess from "../ai/toolAccess.js";
import type * as ai_toolDefs from "../ai/toolDefs.js";
import type * as ai_tools from "../ai/tools.js";
import type * as ai_voice from "../ai/voice.js";
import type * as appUrl from "../appUrl.js";
import type * as approvalEmailActions from "../approvalEmailActions.js";
import type * as approvalEmails from "../approvalEmails.js";
import type * as auth from "../auth.js";
import type * as automationActions from "../automationActions.js";
import type * as automationValidators from "../automationValidators.js";
import type * as automations from "../automations.js";
import type * as bookingLinkActions from "../bookingLinkActions.js";
import type * as bookingLinks from "../bookingLinks.js";
import type * as bookingReminderActions from "../bookingReminderActions.js";
import type * as bucketAlertActions from "../bucketAlertActions.js";
import type * as bucketAlerts from "../bucketAlerts.js";
import type * as bulkEmailActions from "../bulkEmailActions.js";
import type * as bulkEmails from "../bulkEmails.js";
import type * as bulkUpdateValidators from "../bulkUpdateValidators.js";
import type * as calendar from "../calendar.js";
import type * as calendarBusy from "../calendarBusy.js";
import type * as calendarIntegrations from "../calendarIntegrations.js";
import type * as calendarSync from "../calendarSync.js";
import type * as chat from "../chat.js";
import type * as companyProfile from "../companyProfile.js";
import type * as companyProfileActions from "../companyProfileActions.js";
import type * as contactEmails from "../contactEmails.js";
import type * as contacts from "../contacts.js";
import type * as conversationActions from "../conversationActions.js";
import type * as conversationPool from "../conversationPool.js";
import type * as conversationValidators from "../conversationValidators.js";
import type * as conversations from "../conversations.js";
import type * as crmActivityBackfill from "../crmActivityBackfill.js";
import type * as crons from "../crons.js";
import type * as customerStatementEmails from "../customerStatementEmails.js";
import type * as customerStatementPdf from "../customerStatementPdf.js";
import type * as dashboard from "../dashboard.js";
import type * as dealEmails from "../dealEmails.js";
import type * as dealLeadDetails from "../dealLeadDetails.js";
import type * as dealViews from "../dealViews.js";
import type * as deals from "../deals.js";
import type * as demoConfirmationEmails from "../demoConfirmationEmails.js";
import type * as demoConfirmations from "../demoConfirmations.js";
import type * as demoMeetingActions from "../demoMeetingActions.js";
import type * as demoMeetings from "../demoMeetings.js";
import type * as demoRescheduleEmails from "../demoRescheduleEmails.js";
import type * as demoScheduling from "../demoScheduling.js";
import type * as demos from "../demos.js";
import type * as devWork from "../devWork.js";
import type * as dropdownOptions from "../dropdownOptions.js";
import type * as emailAttachments from "../emailAttachments.js";
import type * as emailCc from "../emailCc.js";
import type * as emailDocumentValidation from "../emailDocumentValidation.js";
import type * as emailLog from "../emailLog.js";
import type * as emailLogRecord from "../emailLogRecord.js";
import type * as emailRecipients from "../emailRecipients.js";
import type * as emailReports from "../emailReports.js";
import type * as emailSenderSettings from "../emailSenderSettings.js";
import type * as emailSenderSettingsData from "../emailSenderSettingsData.js";
import type * as emailSignatureData from "../emailSignatureData.js";
import type * as emailSignatureSend from "../emailSignatureSend.js";
import type * as emailSignatures from "../emailSignatures.js";
import type * as emailTemplates from "../emailTemplates.js";
import type * as fathomActions from "../fathomActions.js";
import type * as forecast from "../forecast.js";
import type * as forecastAccess from "../forecastAccess.js";
import type * as forecastDashboard from "../forecastDashboard.js";
import type * as forecastEmailActions from "../forecastEmailActions.js";
import type * as forecastEmailSuppression from "../forecastEmailSuppression.js";
import type * as forecastEmails from "../forecastEmails.js";
import type * as forecastOpportunityCleanup from "../forecastOpportunityCleanup.js";
import type * as forecastReclassify from "../forecastReclassify.js";
import type * as forecastShared from "../forecastShared.js";
import type * as globalSearch from "../globalSearch.js";
import type * as googleIntelligence from "../googleIntelligence.js";
import type * as googleIntelligenceActions from "../googleIntelligenceActions.js";
import type * as googleLeadForms from "../googleLeadForms.js";
import type * as http from "../http.js";
import type * as leadEmails from "../leadEmails.js";
import type * as leadFormIngest from "../leadFormIngest.js";
import type * as leadHunter from "../leadHunter.js";
import type * as leadHunterAccess from "../leadHunterAccess.js";
import type * as leadHunterActions from "../leadHunterActions.js";
import type * as leadHunterApify from "../leadHunterApify.js";
import type * as leadHunterMaps from "../leadHunterMaps.js";
import type * as leadHunterMapsActions from "../leadHunterMapsActions.js";
import type * as leadHunterValidators from "../leadHunterValidators.js";
import type * as leadLastContactBackfill from "../leadLastContactBackfill.js";
import type * as leadReceivedBackfill from "../leadReceivedBackfill.js";
import type * as leadSourceCleanup from "../leadSourceCleanup.js";
import type * as leadViews from "../leadViews.js";
import type * as leads from "../leads.js";
import type * as meetTranscriptActions from "../meetTranscriptActions.js";
import type * as meetTranscripts from "../meetTranscripts.js";
import type * as meetingAttendeeEmails from "../meetingAttendeeEmails.js";
import type * as meetingReminderEmailActions from "../meetingReminderEmailActions.js";
import type * as meetingReminderEmails from "../meetingReminderEmails.js";
import type * as metaIntelligence from "../metaIntelligence.js";
import type * as metaIntelligenceActions from "../metaIntelligenceActions.js";
import type * as metaLeadForms from "../metaLeadForms.js";
import type * as notificationEmailActions from "../notificationEmailActions.js";
import type * as notificationEmails from "../notificationEmails.js";
import type * as notificationValidators from "../notificationValidators.js";
import type * as organizationEmails from "../organizationEmails.js";
import type * as organizationManagementAccess from "../organizationManagementAccess.js";
import type * as organizationManagementOps from "../organizationManagementOps.js";
import type * as organizationManagementSeed from "../organizationManagementSeed.js";
import type * as organizationManagementValidators from "../organizationManagementValidators.js";
import type * as organizationRegions from "../organizationRegions.js";
import type * as organizations from "../organizations.js";
import type * as ownerConsolidation from "../ownerConsolidation.js";
import type * as ownerPortal from "../ownerPortal.js";
import type * as ownerPortalActions from "../ownerPortalActions.js";
import type * as products from "../products.js";
import type * as proformaRule from "../proformaRule.js";
import type * as quickbooksInvoiceImport from "../quickbooksInvoiceImport.js";
import type * as quoteDocumentPdf from "../quoteDocumentPdf.js";
import type * as quoteEmails from "../quoteEmails.js";
import type * as quoteOpportunitySync from "../quoteOpportunitySync.js";
import type * as quotes from "../quotes.js";
import type * as recordArchives from "../recordArchives.js";
import type * as recordEmailContent from "../recordEmailContent.js";
import type * as recordedMeetings from "../recordedMeetings.js";
import type * as reports from "../reports.js";
import type * as salespeople from "../salespeople.js";
import type * as savedViews from "../savedViews.js";
import type * as social from "../social.js";
import type * as socialActions from "../socialActions.js";
import type * as socialValidators from "../socialValidators.js";
import type * as taskRegions from "../taskRegions.js";
import type * as taskReminderEmailActions from "../taskReminderEmailActions.js";
import type * as taskReminderEmails from "../taskReminderEmails.js";
import type * as tasks from "../tasks.js";
import type * as teamBlockEmails from "../teamBlockEmails.js";
import type * as tracker from "../tracker.js";
import type * as users from "../users.js";
import type * as whatsapp from "../whatsapp.js";
import type * as whatsappActions from "../whatsappActions.js";
import type * as whatsappInbox from "../whatsappInbox.js";
import type * as whatsappSends from "../whatsappSends.js";
import type * as zernio from "../zernio.js";
import type * as zernioV2 from "../zernioV2.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  activity: typeof activity;
  activityCounters: typeof activityCounters;
  addedPeriod: typeof addedPeriod;
  adminAudit: typeof adminAudit;
  adminAuth: typeof adminAuth;
  adminDashboard: typeof adminDashboard;
  adminOps: typeof adminOps;
  adminSettings: typeof adminSettings;
  adminUsers: typeof adminUsers;
  "ai/agent": typeof ai_agent;
  "ai/automationTools": typeof ai_automationTools;
  "ai/charts": typeof ai_charts;
  "ai/chat": typeof ai_chat;
  "ai/chatTools": typeof ai_chatTools;
  "ai/conversationTools": typeof ai_conversationTools;
  "ai/crmEdits": typeof ai_crmEdits;
  "ai/crmTools": typeof ai_crmTools;
  "ai/help": typeof ai_help;
  "ai/leadHunterTools": typeof ai_leadHunterTools;
  "ai/meetingActions": typeof ai_meetingActions;
  "ai/models": typeof ai_models;
  "ai/moduleAccess": typeof ai_moduleAccess;
  "ai/moduleToolDefs": typeof ai_moduleToolDefs;
  "ai/rateLimits": typeof ai_rateLimits;
  "ai/readTools": typeof ai_readTools;
  "ai/settings": typeof ai_settings;
  "ai/socialTools": typeof ai_socialTools;
  "ai/threads": typeof ai_threads;
  "ai/toolAccess": typeof ai_toolAccess;
  "ai/toolDefs": typeof ai_toolDefs;
  "ai/tools": typeof ai_tools;
  "ai/voice": typeof ai_voice;
  appUrl: typeof appUrl;
  approvalEmailActions: typeof approvalEmailActions;
  approvalEmails: typeof approvalEmails;
  auth: typeof auth;
  automationActions: typeof automationActions;
  automationValidators: typeof automationValidators;
  automations: typeof automations;
  bookingLinkActions: typeof bookingLinkActions;
  bookingLinks: typeof bookingLinks;
  bookingReminderActions: typeof bookingReminderActions;
  bucketAlertActions: typeof bucketAlertActions;
  bucketAlerts: typeof bucketAlerts;
  bulkEmailActions: typeof bulkEmailActions;
  bulkEmails: typeof bulkEmails;
  bulkUpdateValidators: typeof bulkUpdateValidators;
  calendar: typeof calendar;
  calendarBusy: typeof calendarBusy;
  calendarIntegrations: typeof calendarIntegrations;
  calendarSync: typeof calendarSync;
  chat: typeof chat;
  companyProfile: typeof companyProfile;
  companyProfileActions: typeof companyProfileActions;
  contactEmails: typeof contactEmails;
  contacts: typeof contacts;
  conversationActions: typeof conversationActions;
  conversationPool: typeof conversationPool;
  conversationValidators: typeof conversationValidators;
  conversations: typeof conversations;
  crmActivityBackfill: typeof crmActivityBackfill;
  crons: typeof crons;
  customerStatementEmails: typeof customerStatementEmails;
  customerStatementPdf: typeof customerStatementPdf;
  dashboard: typeof dashboard;
  dealEmails: typeof dealEmails;
  dealLeadDetails: typeof dealLeadDetails;
  dealViews: typeof dealViews;
  deals: typeof deals;
  demoConfirmationEmails: typeof demoConfirmationEmails;
  demoConfirmations: typeof demoConfirmations;
  demoMeetingActions: typeof demoMeetingActions;
  demoMeetings: typeof demoMeetings;
  demoRescheduleEmails: typeof demoRescheduleEmails;
  demoScheduling: typeof demoScheduling;
  demos: typeof demos;
  devWork: typeof devWork;
  dropdownOptions: typeof dropdownOptions;
  emailAttachments: typeof emailAttachments;
  emailCc: typeof emailCc;
  emailDocumentValidation: typeof emailDocumentValidation;
  emailLog: typeof emailLog;
  emailLogRecord: typeof emailLogRecord;
  emailRecipients: typeof emailRecipients;
  emailReports: typeof emailReports;
  emailSenderSettings: typeof emailSenderSettings;
  emailSenderSettingsData: typeof emailSenderSettingsData;
  emailSignatureData: typeof emailSignatureData;
  emailSignatureSend: typeof emailSignatureSend;
  emailSignatures: typeof emailSignatures;
  emailTemplates: typeof emailTemplates;
  fathomActions: typeof fathomActions;
  forecast: typeof forecast;
  forecastAccess: typeof forecastAccess;
  forecastDashboard: typeof forecastDashboard;
  forecastEmailActions: typeof forecastEmailActions;
  forecastEmailSuppression: typeof forecastEmailSuppression;
  forecastEmails: typeof forecastEmails;
  forecastOpportunityCleanup: typeof forecastOpportunityCleanup;
  forecastReclassify: typeof forecastReclassify;
  forecastShared: typeof forecastShared;
  globalSearch: typeof globalSearch;
  googleIntelligence: typeof googleIntelligence;
  googleIntelligenceActions: typeof googleIntelligenceActions;
  googleLeadForms: typeof googleLeadForms;
  http: typeof http;
  leadEmails: typeof leadEmails;
  leadFormIngest: typeof leadFormIngest;
  leadHunter: typeof leadHunter;
  leadHunterAccess: typeof leadHunterAccess;
  leadHunterActions: typeof leadHunterActions;
  leadHunterApify: typeof leadHunterApify;
  leadHunterMaps: typeof leadHunterMaps;
  leadHunterMapsActions: typeof leadHunterMapsActions;
  leadHunterValidators: typeof leadHunterValidators;
  leadLastContactBackfill: typeof leadLastContactBackfill;
  leadReceivedBackfill: typeof leadReceivedBackfill;
  leadSourceCleanup: typeof leadSourceCleanup;
  leadViews: typeof leadViews;
  leads: typeof leads;
  meetTranscriptActions: typeof meetTranscriptActions;
  meetTranscripts: typeof meetTranscripts;
  meetingAttendeeEmails: typeof meetingAttendeeEmails;
  meetingReminderEmailActions: typeof meetingReminderEmailActions;
  meetingReminderEmails: typeof meetingReminderEmails;
  metaIntelligence: typeof metaIntelligence;
  metaIntelligenceActions: typeof metaIntelligenceActions;
  metaLeadForms: typeof metaLeadForms;
  notificationEmailActions: typeof notificationEmailActions;
  notificationEmails: typeof notificationEmails;
  notificationValidators: typeof notificationValidators;
  organizationEmails: typeof organizationEmails;
  organizationManagementAccess: typeof organizationManagementAccess;
  organizationManagementOps: typeof organizationManagementOps;
  organizationManagementSeed: typeof organizationManagementSeed;
  organizationManagementValidators: typeof organizationManagementValidators;
  organizationRegions: typeof organizationRegions;
  organizations: typeof organizations;
  ownerConsolidation: typeof ownerConsolidation;
  ownerPortal: typeof ownerPortal;
  ownerPortalActions: typeof ownerPortalActions;
  products: typeof products;
  proformaRule: typeof proformaRule;
  quickbooksInvoiceImport: typeof quickbooksInvoiceImport;
  quoteDocumentPdf: typeof quoteDocumentPdf;
  quoteEmails: typeof quoteEmails;
  quoteOpportunitySync: typeof quoteOpportunitySync;
  quotes: typeof quotes;
  recordArchives: typeof recordArchives;
  recordEmailContent: typeof recordEmailContent;
  recordedMeetings: typeof recordedMeetings;
  reports: typeof reports;
  salespeople: typeof salespeople;
  savedViews: typeof savedViews;
  social: typeof social;
  socialActions: typeof socialActions;
  socialValidators: typeof socialValidators;
  taskRegions: typeof taskRegions;
  taskReminderEmailActions: typeof taskReminderEmailActions;
  taskReminderEmails: typeof taskReminderEmails;
  tasks: typeof tasks;
  teamBlockEmails: typeof teamBlockEmails;
  tracker: typeof tracker;
  users: typeof users;
  whatsapp: typeof whatsapp;
  whatsappActions: typeof whatsappActions;
  whatsappInbox: typeof whatsappInbox;
  whatsappSends: typeof whatsappSends;
  zernio: typeof zernio;
  zernioV2: typeof zernioV2;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  agent: import("@convex-dev/agent/_generated/component.js").ComponentApi<"agent">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  conversationWorkpool: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"conversationWorkpool">;
};
