/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accountAccess from "../accountAccess.js";
import type * as accounts from "../accounts.js";
import type * as activity from "../activity.js";
import type * as activityCounters from "../activityCounters.js";
import type * as addedPeriod from "../addedPeriod.js";
import type * as adminAudit from "../adminAudit.js";
import type * as adminAuth from "../adminAuth.js";
import type * as adminDashboard from "../adminDashboard.js";
import type * as adminOps from "../adminOps.js";
import type * as adminSettings from "../adminSettings.js";
import type * as adminUsers from "../adminUsers.js";
import type * as appUrl from "../appUrl.js";
import type * as approvalEmailActions from "../approvalEmailActions.js";
import type * as approvalEmails from "../approvalEmails.js";
import type * as auth from "../auth.js";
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
import type * as contactEmails from "../contactEmails.js";
import type * as contacts from "../contacts.js";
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
import type * as leadLastContactBackfill from "../leadLastContactBackfill.js";
import type * as leadProductInterestBackfill from "../leadProductInterestBackfill.js";
import type * as leadReceivedBackfill from "../leadReceivedBackfill.js";
import type * as leadSourceCleanup from "../leadSourceCleanup.js";
import type * as leadUncontactedReset from "../leadUncontactedReset.js";
import type * as leadViews from "../leadViews.js";
import type * as leads from "../leads.js";
import type * as meetingAttendeeEmails from "../meetingAttendeeEmails.js";
import type * as meetingReminderEmailActions from "../meetingReminderEmailActions.js";
import type * as meetingReminderEmails from "../meetingReminderEmails.js";
import type * as metaIntelligence from "../metaIntelligence.js";
import type * as metaIntelligenceActions from "../metaIntelligenceActions.js";
import type * as metaLeadForms from "../metaLeadForms.js";
import type * as ownerConsolidation from "../ownerConsolidation.js";
import type * as products from "../products.js";
import type * as proformaRule from "../proformaRule.js";
import type * as quickbooksInvoiceImport from "../quickbooksInvoiceImport.js";
import type * as quoteDocumentLogo from "../quoteDocumentLogo.js";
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
import type * as schoolEmails from "../schoolEmails.js";
import type * as schoolManagementAccess from "../schoolManagementAccess.js";
import type * as schoolManagementOps from "../schoolManagementOps.js";
import type * as schoolManagementSeed from "../schoolManagementSeed.js";
import type * as schoolManagementValidators from "../schoolManagementValidators.js";
import type * as schoolRegions from "../schoolRegions.js";
import type * as schools from "../schools.js";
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

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accountAccess: typeof accountAccess;
  accounts: typeof accounts;
  activity: typeof activity;
  activityCounters: typeof activityCounters;
  addedPeriod: typeof addedPeriod;
  adminAudit: typeof adminAudit;
  adminAuth: typeof adminAuth;
  adminDashboard: typeof adminDashboard;
  adminOps: typeof adminOps;
  adminSettings: typeof adminSettings;
  adminUsers: typeof adminUsers;
  appUrl: typeof appUrl;
  approvalEmailActions: typeof approvalEmailActions;
  approvalEmails: typeof approvalEmails;
  auth: typeof auth;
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
  contactEmails: typeof contactEmails;
  contacts: typeof contacts;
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
  leadLastContactBackfill: typeof leadLastContactBackfill;
  leadProductInterestBackfill: typeof leadProductInterestBackfill;
  leadReceivedBackfill: typeof leadReceivedBackfill;
  leadSourceCleanup: typeof leadSourceCleanup;
  leadUncontactedReset: typeof leadUncontactedReset;
  leadViews: typeof leadViews;
  leads: typeof leads;
  meetingAttendeeEmails: typeof meetingAttendeeEmails;
  meetingReminderEmailActions: typeof meetingReminderEmailActions;
  meetingReminderEmails: typeof meetingReminderEmails;
  metaIntelligence: typeof metaIntelligence;
  metaIntelligenceActions: typeof metaIntelligenceActions;
  metaLeadForms: typeof metaLeadForms;
  ownerConsolidation: typeof ownerConsolidation;
  products: typeof products;
  proformaRule: typeof proformaRule;
  quickbooksInvoiceImport: typeof quickbooksInvoiceImport;
  quoteDocumentLogo: typeof quoteDocumentLogo;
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
  schoolEmails: typeof schoolEmails;
  schoolManagementAccess: typeof schoolManagementAccess;
  schoolManagementOps: typeof schoolManagementOps;
  schoolManagementSeed: typeof schoolManagementSeed;
  schoolManagementValidators: typeof schoolManagementValidators;
  schoolRegions: typeof schoolRegions;
  schools: typeof schools;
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
};
