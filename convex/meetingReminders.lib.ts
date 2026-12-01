// Which meetings may pop up as 30/15-minute reminders (calendar.listMyUpcomingMeetings). Import-free
// so node tests can use it. A demo's calendar meeting only counts while the demo still uses it:
// cancelling, completing, deleting, or rescheduling a demo hides its meeting immediately, even when
// the provider cancellation runs later or fails.

export type ReminderEvent = {
  id: string;
  title: string;
  /** Absolute start instant (ms), already converted from the stored value. */
  start: number;
  joinUrl?: string | null;
  cancelled: boolean;
  createdByUserId?: string;
  ownerUserId?: string;
  attendeeUserIds?: readonly string[];
  /** The demo id when the event was created for a demo (sourceType "demo"). */
  demoId?: string;
  /** Meeting length, for the reminder email's invite.ics. */
  durationMinutes?: number;
  /** The meeting's calendar UID (bookingSlots.lib meetingInviteUid), shared by every invite.ics. */
  inviteUid?: string;
};

export type ReminderDemo = {
  id: string;
  title: string;
  status: string;
  scheduledAt?: string;
  salespersonUserId?: string;
  calendarEventId?: string;
  /** Team members added to a demo that has no online meeting. */
  attendeeUserIds?: readonly string[];
};

export type UpcomingMeeting = {
  id: string;
  title: string;
  startAt: string;
  joinUrl: string | null;
  /** Set for calendar meetings: the end and calendar UID for the reminder email's invite.ics. */
  endAt?: string;
  inviteUid?: string;
};

const ACTIVE_DEMO_STATUSES = new Set(["Scheduled", "Rescheduled"]);

export function isActiveReminderDemo(demo: Pick<ReminderDemo, "status">) {
  return ACTIVE_DEMO_STATUSES.has(demo.status);
}

/**
 * The user's reminders with a start in [now, until]:
 * - plain events they organise, own, or attend (cancelled events never);
 * - a demo's meeting only while that demo is Scheduled/Rescheduled and still links this event,
 *   shown to the demo's current salesperson and invited attendees;
 * - their active demos (as salesperson or added attendee) that have no active meeting, as
 *   `demo:<id>` (no join link).
 */
export function selectUpcomingMeetings(input: {
  userId: string;
  now: number;
  until: number;
  events: readonly ReminderEvent[];
  /** The user's own demos plus every demo an event points to. */
  demos: readonly ReminderDemo[];
}): UpcomingMeeting[] {
  const { userId, now, until } = input;
  const inWindow = (start: number) => Number.isFinite(start) && start >= now && start <= until;
  const demosById = new Map(input.demos.map((demo) => [demo.id, demo]));
  const demoByEventId = new Map(
    input.demos.filter((demo) => demo.calendarEventId).map((demo) => [String(demo.calendarEventId), demo]),
  );
  const activeEventIds = new Set(input.events.filter((event) => !event.cancelled).map((event) => event.id));
  const meetings: UpcomingMeeting[] = [];

  for (const event of input.events) {
    if (event.cancelled || !inWindow(event.start)) continue;
    const attending = (event.attendeeUserIds ?? []).includes(userId);
    const linkedDemo = demoByEventId.get(event.id);
    const isDemoMeeting = Boolean(event.demoId) || Boolean(linkedDemo);
    let visible: boolean;
    if (isDemoMeeting) {
      // The demo must still exist, be upcoming, and point at this very event.
      const demo = linkedDemo ?? (event.demoId ? demosById.get(event.demoId) : undefined);
      if (!demo || !isActiveReminderDemo(demo) || String(demo.calendarEventId ?? "") !== event.id) continue;
      visible = demo.salespersonUserId === userId || attending;
    } else {
      visible = event.createdByUserId === userId || event.ownerUserId === userId || attending;
    }
    if (!visible) continue;
    meetings.push({
      id: event.id,
      title: event.title,
      startAt: new Date(event.start).toISOString(),
      joinUrl: event.joinUrl ?? null,
      ...(event.durationMinutes
        ? { endAt: new Date(event.start + event.durationMinutes * 60_000).toISOString() }
        : {}),
      ...(event.inviteUid ? { inviteUid: event.inviteUid } : {}),
    });
  }

  for (const demo of input.demos) {
    const ownsOrAttends = demo.salespersonUserId === userId || (demo.attendeeUserIds ?? []).includes(userId);
    if (!ownsOrAttends || !isActiveReminderDemo(demo) || !demo.scheduledAt) continue;
    if (demo.calendarEventId && activeEventIds.has(String(demo.calendarEventId))) continue;
    const start = Date.parse(demo.scheduledAt);
    if (!inWindow(start)) continue;
    meetings.push({ id: `demo:${demo.id}`, title: demo.title, startAt: new Date(start).toISOString(), joinUrl: null });
  }

  return meetings.sort((left, right) => left.startAt.localeCompare(right.startAt));
}

/** Browser "already shown" key: a changed start time is a new reminder. */
export function meetingReminderShownKey(meeting: Pick<UpcomingMeeting, "id" | "startAt">, stage: number) {
  return `${meeting.id}:${meeting.startAt}:${stage}`;
}
