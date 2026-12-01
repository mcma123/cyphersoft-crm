"use node";

// Reminder emails to people who booked through a booking link (/book or /meet): 24 hours and
// 30 minutes before the meeting, to the booker only. Run every 5 minutes by crons.ts; which
// reminders are due is decided in bookingLinks.listDueReminders (rules: bookingReminders.lib.ts).
import { Resend } from "resend";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { sendBookingEmail } from "./bookingLinkActions";
import { calendarLinks, withCalendarLinks } from "./addToCalendar.lib";
import { reminderEmail } from "./bookingReminders.lib";
import { meetingInviteAttachment } from "./bookingSlots.lib";
import { DEFAULT_COMPANY_PROFILE } from "./brand.lib";

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date(iso));
}

export const sendDueBookingReminders = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number; failed: number; skipped: number }> => {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) return { sent: 0, failed: 0, skipped: 0 };
    const due = await ctx.runQuery(internal.bookingLinks.listDueReminders, { now: Date.now() });
    const resend = new Resend(apiKey);
    const result = { sent: 0, failed: 0, skipped: 0 };
    for (const item of due) {
      // Without a sender the salesperson can't email; try again once they set one up.
      if (!item.sender) {
        result.skipped += 1;
        continue;
      }
      try {
        const email = reminderEmail({
          stage: item.stage,
          recipientName: item.recipientName,
          salespersonName: item.sender.senderName,
          when: formatWhen(item.startAt, item.timeZone),
          zone: item.timeZone.replace(/_/g, " "),
          joinUrl: item.joinUrl,
        });
        const title = `Meeting: ${item.recipientName || item.company || "Organization"} – ${DEFAULT_COMPANY_PROFILE.companyName}`;
        const links = calendarLinks({
          title,
          startAt: item.startAt,
          endAt: item.endAt,
          location: item.joinUrl,
        });
        // STANDARD: a meeting email carries an invite.ics (same UID as the booking confirmation).
        const invite = meetingInviteAttachment({
          uid: item.inviteUid,
          startAt: item.startAt,
          endAt: item.endAt,
          title,
          description: `Your meeting with ${item.sender.senderName}.`,
          joinUrl: item.joinUrl,
          organizerName: item.sender.senderName,
          organizerEmail: item.sender.senderEmail,
          attendeeName: item.recipientName,
          attendeeEmail: item.recipientEmail,
        });
        const accepted = await sendBookingEmail(ctx, resend, {
          ...withCalendarLinks(email, links, { inviteAttached: true }),
          attachments: [{ ...invite, content: Buffer.from(invite.content, "utf8") }],
          to: item.recipientEmail,
          toName: item.recipientName,
          sender: item.sender,
          salesUserId: item.salesUserId,
          sourceRef: `booking_reminder:${String(item.linkId)}:${item.stage}:${Date.parse(item.startAt)}`,
          target: {
            type: item.leadId ? "lead" : item.dealId ? "deal" : "booking",
            id: String(item.leadId ?? item.dealId ?? item.linkId),
            label: item.company || item.recipientName || undefined,
          },
        });
        // Marked either way so a failing address isn't retried every 5 minutes; failures are in the email log.
        await ctx.runMutation(internal.bookingLinks.markReminderSent, {
          linkId: item.linkId,
          stage: item.stage,
          startAt: item.startAt,
        });
        if (accepted) result.sent += 1;
        else result.failed += 1;
      } catch (error) {
        result.failed += 1;
        console.error(`Booking reminder failed for ${String(item.linkId)}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (due.length) console.log(`Booking reminders: ${JSON.stringify(result)}`);
    return result;
  },
});
