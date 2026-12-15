import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// New Google Ads lead-form sign-ups land in the bucket user's Leads (googleLeadForms.ts).
crons.interval("google lead form sync", { minutes: 10 }, internal.googleIntelligenceActions.syncLeadForms, {});
// New Meta lead ad sign-ups land there too, tagged Lead Source "Meta" (metaLeadForms.ts).
crons.interval("meta lead form sync", { minutes: 10 }, internal.metaIntelligenceActions.syncMetaLeadForms, {});
// Reminder emails to people who booked through a booking link: 24 hours and 30 minutes before.
crons.interval("booking link meeting reminders", { minutes: 5 }, internal.bookingReminderActions.sendDueBookingReminders, {});
// Reminder emails to salespeople about their own meetings and demos: 24 hours and 30 minutes before.
crons.interval("salesperson meeting reminders", { minutes: 5 }, internal.meetingReminderEmailActions.sendDue, {});
// Google Calendar -> CRM: guests added/removed, moved times, and cancellations on CRM meetings.
crons.interval("google calendar sync", { minutes: 5 }, internal.calendarSync.syncGoogle, {});
// Task reminder emails to the task owner at the reminder time (e.g. 5 minutes before a call).
crons.interval("task reminders", { minutes: 1 }, internal.taskReminderEmailActions.sendDue, {});
// One summary email of new lead-form leads to the sales team at 08:00 Johannesburg (06:00 UTC).
crons.daily("new lead daily summary", { hourUTC: 6, minuteUTC: 0 }, internal.bucketAlertActions.sendDailyDigest, {});
// WhatsApp > Responses: chats (and webhook receipts) older than 7 days are deleted.
crons.interval("whatsapp chat cleanup", { hours: 1 }, internal.whatsappInbox.purgeOldChats, {});
// Conversations: read Google Meet transcripts of CRM-booked meetings once they end.
crons.interval("google meet transcripts", { minutes: 10 }, internal.meetTranscripts.enrollAndDispatch, {});
// Social Media: catch publishing results a missed webhook didn't report.
crons.interval("social post refresh", { minutes: 15 }, internal.social.dispatchRefresh, {});

// Notification emails: each user's overdue tasks and tasks due today, weekdays 07:00 Johannesburg (05:00 UTC).
crons.cron("daily task digest", "0 5 * * 1-5", internal.notificationEmailActions.sendTaskDigests, {});
// Notification emails: last week's pipeline numbers, Mondays 07:30 Johannesburg (05:30 UTC).
crons.cron("weekly pipeline summary", "30 5 * * 1", internal.notificationEmailActions.sendWeeklyPipeline, {});
// Owner Portal: the weekly owner digest for admins, Mondays 07:45 Johannesburg (05:45 UTC).
crons.cron("weekly owner digest", "45 5 * * 1", internal.notificationEmailActions.sendOwnerDigest, {});
// Owner Portal: the day's closing pipeline and money-owed balances, so trends keep the real history
// (23:30 Johannesburg, 21:30 UTC, so the snapshot is stamped with the day it describes).
crons.daily("owner portal snapshot", { hourUTC: 21, minuteUTC: 30 }, internal.ownerPortal.writeDailySnapshot, {});

export default crons;
