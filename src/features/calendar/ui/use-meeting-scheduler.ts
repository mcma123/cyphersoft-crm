import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

export type MeetingLocation = "google_meet" | "zoom" | "Onsite" | "Phone" | "Unspecified";

export type CreateMeetingValues = {
  requestKey: string;
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  location: MeetingLocation;
  attendeeEmails: string[];
  attendeeUserIds: string[];
  attendeeLabel: string;
  notes: string;
  sendInvitations: boolean;
  // Online demo this provider meeting belongs to (it then becomes the demo's calendar entry).
  demoId?: string;
};

/** A meeting that already happened (calendar.recordPastMeeting): calendar only, no invitations. */
export type RecordPastMeetingValues = {
  title: string;
  date: string;
  time: string;
  durationMinutes: number;
  locationMode: string;
  /** The lead, deal or contact the meeting was with (it is logged on that record's activity). */
  related: { kind: "lead" | "deal" | "contact"; id: string };
  /** Who held the meeting (Meetings Booked credits them); empty means the current user. */
  salespersonUserId: string;
  attendeeUserIds: string[];
  notes: string;
};

export function useMeetingScheduler(enabled: boolean) {
  const [attendeeSearch, setAttendeeSearch] = useState("");
  const createCalendarEvent = useMutation(api.calendar.createCalendarEvent);
  const recordPastMeetingMutation = useMutation(api.calendar.recordPastMeeting);
  const createProviderMeeting = useAction(api.calendarIntegrations.createProviderMeeting);
  const integrations = useQuery(api.calendar.getCalendarIntegrationStatus, enabled ? {} : "skip");
  const attendeeResults = useQuery(
    api.calendar.searchMeetingAttendees,
    enabled && attendeeSearch.trim().length >= 2 ? { query: attendeeSearch } : "skip",
  );

  async function createMeeting(values: CreateMeetingValues) {
    if (values.location === "google_meet" || values.location === "zoom") {
      return createProviderMeeting({
        provider: values.location,
        title: values.title,
        date: values.date,
        time: values.time,
        durationMinutes: values.durationMinutes,
        attendeeEmails: values.attendeeEmails,
        attendeeUserIds: values.attendeeUserIds as never[],
        attendeeLabel: values.attendeeLabel || undefined,
        notes: values.notes || undefined,
        requestKey: values.requestKey,
        sendInvitations: values.sendInvitations,
        demoId: values.demoId as never,
      });
    }

    const startAt = `${values.date}T${values.time}`;
    const end = new Date(new Date(startAt).getTime() + values.durationMinutes * 60_000);
    const endAt = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}T${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;

    return createCalendarEvent({
      title: values.title,
      startAt,
      endAt,
      attendeeLabel: values.attendeeLabel || values.attendeeEmails.join(", ") || undefined,
      attendeeEmails: values.attendeeEmails,
      attendeeUserIds: values.attendeeUserIds as never[],
      durationMinutes: values.durationMinutes,
      locationMode: values.location,
      notes: values.notes || undefined,
      // Copied to the organizer's Google Calendar when connected; this emails the guests too.
      sendInvitations: values.sendInvitations,
    });
  }

  async function recordPastMeeting(values: RecordPastMeetingValues) {
    return recordPastMeetingMutation({
      title: values.title,
      date: values.date,
      time: values.time,
      durationMinutes: values.durationMinutes,
      locationMode: values.locationMode,
      related: values.related,
      salespersonUserId: (values.salespersonUserId || undefined) as never,
      attendeeUserIds: values.attendeeUserIds as never[],
      notes: values.notes || undefined,
    });
  }

  return {
    integrations: integrations ?? [],
    attendeeSearch,
    setAttendeeSearch,
    attendeeResults: attendeeResults ?? [],
    createMeeting,
    recordPastMeeting,
  };
}
