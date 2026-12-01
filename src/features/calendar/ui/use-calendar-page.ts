import { useEffect, useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useSession } from "@/lib/use-session";
import { useMeetingScheduler } from "./use-meeting-scheduler";
import {
  dateKey,
  parseDateKey,
  shiftFocus,
  viewRange,
  weekDays,
  type CalendarView,
} from "../application/month-range";
export type { CreateMeetingValues, MeetingLocation, RecordPastMeetingValues } from "./use-meeting-scheduler";

export type CalendarPageEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt: string | null;
  ownerUserId: string | null;
  ownerName: string;
  attendeeLabel: string | null;
  sourceType: string;
  sourceId: string | null;
  locationMode: string;
  notes: string | null;
  conferenceProvider: "google_meet" | "zoom" | null;
  attendeeEmails: string[];
  attendeeUserIds: string[];
  durationMinutes: number | null;
  joinUrl: string | null;
  providerManageUrl: string | null;
  linkStatus: "none" | "provisioning" | "ready" | "failed";
  eventStatus: "scheduled" | "cancelled";
  invitationStatus:
    | "not_applicable"
    | "provider_managed"
    | "pending"
    | "sent"
    | "partial"
    | "failed";
  sendInvitations: boolean;
  canJoin: boolean;
  canManageInvitations: boolean;
  /** Busy blocks and team meetings: "personal" blocks the owner, "team" blocks everyone. */
  blockScope?: "personal" | "team" | null;
  /** Meeting entered after it happened (Record past meeting); no invitations were sent. */
  recorded?: boolean;
  relatedRecordType?: "lead" | "deal" | "contact" | null;
  /** On Google Calendar (a Meet meeting, or a meeting without a video link copied there). */
  onGoogleCalendar?: boolean;
  /** Organizer only: why the meeting could not be added to Google Calendar. */
  googleSyncError?: string | null;
};

export type CalendarProvider = "google_meet" | "zoom";

type CalendarResult = {
  events: CalendarPageEvent[];
  summary: {
    totalEvents: number;
    meetings: number;
    demos: number;
    reminders: number;
  };
  filters: {
    owners: string[];
    sourceTypes: string[];
  };
};

function toDateKey(value: string) {
  return value.slice(0, 10);
}

export function useCalendarPage() {
  const { can, session, isLoading: isSessionLoading } = useSession();
  const canView = can("calendar", "view");
  const canEdit = can("calendar", "edit");
  const canDelete = can("calendar", "delete");
  // Month / Week / Day view around a focus day (local YYYY-MM-DD); the month grid uses its month.
  const [view, setView] = useState<CalendarView>("month");
  const [focusDate, setFocusDate] = useState(() => dateKey(new Date()));
  const monthCursor = useMemo(() => {
    const focus = parseDateKey(focusDate);
    return new Date(focus.getFullYear(), focus.getMonth(), 1);
  }, [focusDate]);
  const [ownerName, setOwnerName] = useState("all");
  const [sourceType, setSourceType] = useState("all");
  const ensureSeedData = useMutation(api.organizations.ensureSeedData);
  const meetingScheduler = useMeetingScheduler(canEdit);

  // Local dates, not toISOString(): UTC conversion dropped the month's last day in SA time.
  const { start: rangeStart, end: rangeEnd } = viewRange(view, focusDate);

  // "me" = My calendar: the signed-in person's own events and the ones they were added to.
  const selectedOwner = ownerName === "all" ? undefined : ownerName === "me" ? session?.name : ownerName;
  const result = useQuery(
    api.calendar.listCalendarEvents,
    canView
      ? {
          ownerName: selectedOwner,
          sourceType: sourceType === "all" ? undefined : sourceType,
          dateFrom: rangeStart,
          dateTo: rangeEnd,
        }
      : "skip",
  ) as CalendarResult | undefined;

  // Every meeting and demo still to come (not just this month), narrowed by the same person filter.
  const upcoming = useQuery(
    api.calendar.listUpcomingMeetings,
    canView ? { ownerName: selectedOwner } : "skip",
  ) as
    | CalendarPageEvent[]
    | undefined;

  const cancelMeetingAction = useAction(api.calendarIntegrations.cancelMeeting);
  const rescheduleMeetingAction = useAction(api.calendarIntegrations.rescheduleMeeting);
  const beginOAuth = useAction(api.calendarIntegrations.beginOAuth);
  const disconnectProviderAction = useAction(api.calendarIntegrations.disconnectProvider);
  const retryFailedInvitationsAction = useAction(api.calendarIntegrations.retryFailedInvitations);
  const resendMeetingInvitationsAction = useAction(
    api.calendarIntegrations.resendMeetingInvitations,
  );

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  async function cancelMeeting(calendarEventId: string) {
    return cancelMeetingAction({ calendarEventId: calendarEventId as never });
  }

  /** Change date & time: Google / Zoom move first and tell the guests, then the CRM. */
  async function rescheduleMeeting(input: {
    calendarEventId: string;
    date: string;
    time: string;
    durationMinutes: number;
  }) {
    return rescheduleMeetingAction({ ...input, calendarEventId: input.calendarEventId as never });
  }

  async function connectProvider(provider: CalendarProvider) {
    const result = await beginOAuth({ provider });
    window.location.assign(result.authorizationUrl);
  }

  async function disconnectProvider(provider: CalendarProvider) {
    return disconnectProviderAction({ provider });
  }

  async function retryFailedInvitations(calendarEventId: string) {
    return retryFailedInvitationsAction({ calendarEventId: calendarEventId as never });
  }

  async function resendMeetingInvitations(calendarEventId: string) {
    return resendMeetingInvitationsAction({ calendarEventId: calendarEventId as never });
  }

  const events = useMemo(() => result?.events ?? [], [result?.events]);

  const grouped = useMemo(() => {
    return events.reduce<Record<string, CalendarResult["events"]>>((acc, event) => {
      const key = toDateKey(event.startAt);
      (acc[key] ??= []).push(event);
      return acc;
    }, {});
  }, [events]);

  const days = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const firstWeekday = (firstDay.getDay() + 6) % 7;
    const totalCells = Math.ceil((firstWeekday + lastDay.getDate()) / 7) * 7;

    return Array.from({ length: totalCells }).map((_, index) => {
      const day = index - firstWeekday + 1;
      if (day < 1 || day > lastDay.getDate()) {
        return null;
      }

      const date = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      return {
        day,
        date,
        events: grouped[date] ?? [],
      };
    });
  }, [grouped, monthCursor]);

  // Week view: every day of the focus week with all of its events.
  const week = useMemo(
    () =>
      weekDays(parseDateKey(focusDate)).map((date) => ({
        date,
        day: Number(date.slice(8, 10)),
        events: grouped[date] ?? [],
      })),
    [grouped, focusDate],
  );

  return {
    canView,
    canEdit,
    canDelete,
    isSessionLoading,
    monthCursor,
    view,
    setView,
    focusDate,
    setFocusDate,
    /** Arrows: one month, week or day back (-1) or forward (1). */
    shift: (step: -1 | 1) => setFocusDate((current) => shiftFocus(view, current, step)),
    goToToday: () => setFocusDate(dateKey(new Date())),
    /** Opens the Day view for a date (month grid day click, "+N more", week column heading). */
    openDay: (date: string) => {
      setFocusDate(date);
      setView("day");
    },
    week,
    dayEvents: grouped[focusDate] ?? [],
    ownerName,
    setOwnerName,
    sourceType,
    setSourceType,
    events,
    upcoming: upcoming ?? [],
    isUpcomingLoading: canView && upcoming === undefined,
    summary: result?.summary ?? {
      totalEvents: 0,
      meetings: 0,
      demos: 0,
      reminders: 0,
    },
    filters: result?.filters ?? {
      owners: [],
      sourceTypes: [],
    },
    days,
    integrations: meetingScheduler.integrations,
    attendeeSearch: meetingScheduler.attendeeSearch,
    setAttendeeSearch: meetingScheduler.setAttendeeSearch,
    attendeeResults: meetingScheduler.attendeeResults,
    handleCreateMeeting: meetingScheduler.createMeeting,
    recordPastMeeting: meetingScheduler.recordPastMeeting,
    cancelMeeting,
    rescheduleMeeting,
    connectProvider,
    disconnectProvider,
    retryFailedInvitations,
    resendMeetingInvitations,
  };
}
