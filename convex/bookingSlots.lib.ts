// Pure availability rules for public booking links (bookingLinks.ts). Its only import is the
// constant-only brand.lib.ts (explicit extension), so node tests and the browser can load it directly.
import { PRODUCT_NAME } from "./brand.lib.ts";

export type DayHours = {
  // 0 = Sunday … 6 = Saturday, in the workspace time zone.
  day: number;
  startMinutes: number;
  endMinutes: number;
};

export type BookingRules = {
  // Days without an entry are closed. Meetings must end by endMinutes.
  weekHours: DayHours[];
  meetingMinutes: number;
  minNoticeMinutes: number;
  horizonDays: number;
  // Free time kept before and after every busy period (other meetings, demos, bookings).
  bufferMinutes: number;
  // Booking-link bookings allowed per salesperson per day.
  maxPerDay: number;
};

const hours = (day: number, start: string, end: string): DayHours => {
  const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  return { day, startMinutes: toMinutes(start), endMinutes: toMinutes(end) };
};

export const DEFAULT_BOOKING_RULES: BookingRules = {
  weekHours: [
    hours(1, "13:00", "15:30"),
    hours(2, "08:30", "15:30"),
    hours(3, "08:30", "15:30"),
    hours(4, "08:30", "15:30"),
    hours(5, "09:00", "12:00"),
  ],
  meetingMinutes: 30,
  minNoticeMinutes: 12 * 60,
  horizonDays: 30,
  bufferMinutes: 60,
  maxPerDay: 4,
};

export const DEFAULT_BOOKING_CONFIRMATION_MESSAGE = [
  "Good day",
  "Thank you for booking!",
  "Please call/whatsapp me on (Nthabiseng) 063 970 6706 / Mike (+27 71 864 5925) if you experience any technical difficulty joining the meeting.",
  "In person meetings can be set in the call if preferred.",
].join("\n");
export const MAX_BOOKING_CONFIRMATION_LENGTH = 1000;

/** Stored settings (old single-window rows included) → rules. Missing values use the defaults. */
export function bookingRulesFromSettings(settings: {
  weekHours?: DayHours[];
  workDays?: number[];
  dayStartMinutes?: number;
  dayEndMinutes?: number;
  meetingMinutes?: number;
  minNoticeMinutes?: number;
  horizonDays?: number;
  bufferMinutes?: number;
  maxPerDay?: number;
} | null | undefined): BookingRules {
  if (!settings) return DEFAULT_BOOKING_RULES;
  const weekHours = settings.weekHours ?? DEFAULT_BOOKING_RULES.weekHours;
  return {
    weekHours,
    meetingMinutes: settings.meetingMinutes ?? DEFAULT_BOOKING_RULES.meetingMinutes,
    minNoticeMinutes: settings.weekHours ? settings.minNoticeMinutes ?? DEFAULT_BOOKING_RULES.minNoticeMinutes : DEFAULT_BOOKING_RULES.minNoticeMinutes,
    horizonDays: settings.weekHours ? settings.horizonDays ?? DEFAULT_BOOKING_RULES.horizonDays : DEFAULT_BOOKING_RULES.horizonDays,
    bufferMinutes: settings.bufferMinutes ?? DEFAULT_BOOKING_RULES.bufferMinutes,
    maxPerDay: settings.maxPerDay ?? DEFAULT_BOOKING_RULES.maxPerDay,
  };
}

export const BOOKING_MEETING_DURATIONS = [15, 30, 45, 60] as const;
export const BOOKING_LINK_TTL_DAYS = 30;

export type Interval = { start: number; end: number };
export type BookingSlot = { startAt: string; endAt: string; date: string; time: string };

/** Validates admin-edited rules; returns an error message or null. */
export function bookingRulesError(rules: BookingRules) {
  if (!rules.weekHours.length) return "Open at least one day for bookings.";
  const days = new Set<number>();
  for (const entry of rules.weekHours) {
    if (!Number.isInteger(entry.day) || entry.day < 0 || entry.day > 6 || days.has(entry.day)) return "Each day can only be listed once.";
    days.add(entry.day);
    if (entry.startMinutes < 0 || entry.endMinutes > 24 * 60 || entry.startMinutes >= entry.endMinutes)
      return "Each day must start before it ends.";
    if (entry.endMinutes - entry.startMinutes < rules.meetingMinutes) return "A day's hours are shorter than one meeting.";
  }
  if (!(BOOKING_MEETING_DURATIONS as readonly number[]).includes(rules.meetingMinutes))
    return "Meeting length must be 15, 30, 45 or 60 minutes.";
  if (rules.minNoticeMinutes < 0 || rules.minNoticeMinutes > 7 * 24 * 60) return "Notice must be between 0 minutes and 7 days.";
  if (!Number.isInteger(rules.horizonDays) || rules.horizonDays < 1 || rules.horizonDays > 60)
    return "Booking window must be between 1 and 60 days.";
  if (!Number.isInteger(rules.bufferMinutes) || rules.bufferMinutes < 0 || rules.bufferMinutes > 240)
    return "Time between appointments must be between 0 and 240 minutes.";
  if (!Number.isInteger(rules.maxPerDay) || rules.maxPerDay < 1 || rules.maxPerDay > 20)
    return "Max bookings per day must be between 1 and 20.";
  return null;
}

function wallParts(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(get("year")), month: Number(get("month")), day: Number(get("day")),
    hour: Number(get("hour")), minute: Number(get("minute")), second: Number(get("second")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
  };
}

/** UTC instant of a wall-clock time in a time zone (DST-safe for whole-minute times). */
export function zonedTimeToUtc(year: number, month: number, day: number, minutes: number, timeZone: string) {
  const wall = Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
  const offset = (utc: number) => {
    const p = wallParts(utc, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utc;
  };
  const first = wall - offset(wall);
  return wall - offset(first);
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end;
}

/** Workspace-local YYYY-MM-DD of an instant. */
export function localDateKey(utcMs: number, timeZone: string) {
  const p = wallParts(utcMs, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/**
 * Open slots between now (+notice) and the horizon: within each day's hours, at least
 * `bufferMinutes` away from every busy interval, on days below the `maxPerDay` booking cap.
 */
export function availableSlots(
  rules: BookingRules,
  busy: readonly Interval[],
  now: number,
  timeZone: string,
  bookedPerDay: Readonly<Record<string, number>> = {},
): BookingSlot[] {
  const earliest = now + rules.minNoticeMinutes * 60_000;
  const latest = now + rules.horizonDays * 24 * 60 * 60_000;
  const buffer = rules.bufferMinutes * 60_000;
  const today = wallParts(now, timeZone);
  const slots: BookingSlot[] = [];
  for (let offset = 0; offset <= rules.horizonDays; offset++) {
    // Calendar arithmetic on the wall date, independent of the zone.
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + offset));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const dateKey = `${year}-${pad(month)}-${pad(day)}`;
    const open = rules.weekHours.find((entry) => entry.day === date.getUTCDay());
    if (!open || (bookedPerDay[dateKey] ?? 0) >= rules.maxPerDay) continue;
    for (let minutes = open.startMinutes; minutes + rules.meetingMinutes <= open.endMinutes; minutes += rules.meetingMinutes) {
      const start = zonedTimeToUtc(year, month, day, minutes, timeZone);
      const end = start + rules.meetingMinutes * 60_000;
      if (start < earliest || start > latest) continue;
      const guarded = { start: start - buffer, end: end + buffer };
      if (busy.some((interval) => overlaps(guarded, interval))) continue;
      slots.push({
        startAt: new Date(start).toISOString(),
        endAt: new Date(end).toISOString(),
        date: dateKey,
        time: `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
      });
    }
  }
  return slots;
}

/** True when `startAt` is exactly one of the slots the rules would offer (before busy filtering). */
export function isOfferedSlot(rules: BookingRules, startAt: string, now: number, timeZone: string) {
  return availableSlots(rules, [], now, timeZone).some((slot) => slot.startAt === startAt);
}

// ---- Booking links for a specific time (Calendar > "Booking link for a time", /meet/<token>) ----

/** A salesperson's offered window on one workspace-local day, e.g. 19 November 15:00–16:00. */
export type TimeWindow = {
  date: string; // YYYY-MM-DD, workspace time zone
  startMinutes: number;
  endMinutes: number;
  meetingMinutes: number;
};

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "15:30" -> 930, or null. */
export function minutesFromTime(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** Group sessions: one shared meeting for the whole window (Google Meet lengths). */
export const GROUP_SESSION_DURATIONS = [15, 30, 45, 60, 90] as const;
export const MAX_GROUP_ATTENDEES = 1000;

/**
 * Problems with a window, or null. `now` rejects windows that have already ended. A group session
 * is one meeting that fills the window exactly (start + length), up to 90 minutes.
 */
export function timeWindowError(window: TimeWindow, now: number, timeZone: string, options: { group?: boolean } = {}) {
  const match = DATE_KEY.exec(window.date);
  if (!match) return "Choose a date.";
  const check = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (check.getUTCMonth() !== Number(match[2]) - 1) return "Choose a valid date.";
  if (options.group) {
    if (!(GROUP_SESSION_DURATIONS as readonly number[]).includes(window.meetingMinutes))
      return "Session length must be 15, 30, 45, 60 or 90 minutes.";
    if (window.endMinutes - window.startMinutes !== window.meetingMinutes) return "The session must end at its start time plus its length.";
  } else if (!(BOOKING_MEETING_DURATIONS as readonly number[]).includes(window.meetingMinutes))
    return "Meeting length must be 15, 30, 45 or 60 minutes.";
  if (
    !Number.isInteger(window.startMinutes) ||
    !Number.isInteger(window.endMinutes) ||
    window.startMinutes < 0 ||
    window.endMinutes > 24 * 60 ||
    window.startMinutes >= window.endMinutes
  )
    return "The start time must be before the end time.";
  if (window.endMinutes - window.startMinutes < window.meetingMinutes) return "The time window is shorter than one meeting.";
  if (timeWindowEndsAt(window, timeZone) <= now) return "That time has already passed.";
  const today = wallParts(now, timeZone);
  const offset = (Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000;
  if (offset > 365) return "Choose a date within the next year.";
  return null;
}

/** When the window starts (UTC ms). */
export function timeWindowStartsAt(window: TimeWindow, timeZone: string) {
  const [year, month, day] = window.date.split("-").map(Number);
  return zonedTimeToUtc(year, month, day, window.startMinutes, timeZone);
}

/** When the window's last meeting must end (UTC ms); the link stops working then. */
export function timeWindowEndsAt(window: TimeWindow, timeZone: string) {
  const [year, month, day] = window.date.split("-").map(Number);
  return zonedTimeToUtc(year, month, day, window.endMinutes, timeZone);
}

/**
 * The team rules narrowed to one window: only that day and those hours, the link's meeting length,
 * and no minimum notice, gap between meetings or daily cap (the salesperson chose the time). Times
 * that overlap something on their calendar are still hidden.
 */
export function timeWindowRules(base: BookingRules, window: TimeWindow, now: number, timeZone: string): BookingRules {
  const [year, month, day] = window.date.split("-").map(Number);
  const today = wallParts(now, timeZone);
  const offset = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000);
  return {
    ...base,
    weekHours: [{ day: new Date(Date.UTC(year, month - 1, day)).getUTCDay(), startMinutes: window.startMinutes, endMinutes: window.endMinutes }],
    meetingMinutes: window.meetingMinutes,
    minNoticeMinutes: 0,
    bufferMinutes: 0,
    // One day past the window's date so `latest` never cuts off the afternoon; slots are then
    // limited to the window's date, so the same weekday in earlier weeks is never offered.
    horizonDays: Math.max(-1, offset + 1),
    maxPerDay: Number.MAX_SAFE_INTEGER,
  };
}

/** Slot start times a window offers, before busy time (for the creator's preview). */
export function timeWindowStartTimes(window: Pick<TimeWindow, "startMinutes" | "endMinutes" | "meetingMinutes">) {
  const times: string[] = [];
  for (let minutes = window.startMinutes; minutes + window.meetingMinutes <= window.endMinutes; minutes += window.meetingMinutes) {
    times.push(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
  }
  return times;
}

/** Round-robin: the first eligible team member from `startIndex`, wrapping once. */
export function nextRoundRobin<T>(team: readonly T[], startIndex: number, eligible: (member: T) => boolean) {
  if (!team.length) return null;
  for (let step = 0; step < team.length; step++) {
    const index = (((startIndex + step) % team.length) + team.length) % team.length;
    if (eligible(team[index])) return { member: team[index], index, nextIndex: (index + 1) % team.length };
  }
  return null;
}

function icsText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function icsTime(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Calendar invitation (.ics, METHOD:REQUEST) attached to booking confirmation emails. */
export function bookingInviteIcs(input: {
  uid: string;
  startAt: string;
  endAt: string;
  title: string;
  description: string;
  joinUrl?: string | null;
  organizerName: string;
  organizerEmail: string;
  attendeeName: string;
  attendeeEmail: string;
  now?: string;
}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${PRODUCT_NAME}//CRM Booking//EN`,
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${input.uid}`,
    `DTSTAMP:${icsTime(input.now ?? new Date().toISOString())}`,
    `DTSTART:${icsTime(input.startAt)}`,
    `DTEND:${icsTime(input.endAt)}`,
    `SUMMARY:${icsText(input.title)}`,
    `DESCRIPTION:${icsText(input.joinUrl ? `${input.description}\n\nGoogle Meet: ${input.joinUrl}` : input.description)}`,
    ...(input.joinUrl ? [`LOCATION:${icsText(input.joinUrl)}`, `URL:${input.joinUrl}`] : []),
    `ORGANIZER;CN=${icsText(input.organizerName)}:mailto:${input.organizerEmail}`,
    `ATTENDEE;CN=${icsText(input.attendeeName || input.attendeeEmail)};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${input.attendeeEmail}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

/**
 * The calendar UID every invite.ics for one meeting shares, so re-sends and reschedules update the
 * same calendar entry. A Google Meet meeting uses Google's own UID (`<eventId>@google.com`), so
 * people who also accept Google's invitation see one entry, not two. `domain` is the live Company
 * Profile's email sender domain.
 */
export function meetingInviteUid(
  input: {
    calendarEventId?: string | null;
    demoId?: string | null;
    bookingLinkId?: string | null;
    conferenceProvider?: string | null;
    providerEventId?: string | null;
  },
  domain: string,
) {
  if (input.conferenceProvider === "google_meet" && input.providerEventId) {
    return `${input.providerEventId}@google.com`;
  }
  const safe = (value: string) => value.replace(/[^a-zA-Z0-9-]/g, "-");
  if (input.calendarEventId) return `crm-${safe(input.calendarEventId)}@${domain}`;
  if (input.demoId) return `crm-demo-${safe(input.demoId)}@${domain}`;
  if (input.bookingLinkId) return `booking-${safe(input.bookingLinkId)}@${domain}`;
  return `crm-${Date.now()}@${domain}`;
}

/**
 * STANDARD: every email that contains a meeting join link attaches this invite.ics (cancellations
 * and booking-page links excepted). `content` is a string; "use node" senders wrap it in a Buffer.
 * The end defaults to start + 60 minutes.
 */
export function meetingInviteAttachment(input: {
  uid: string;
  startAt: string;
  endAt?: string | null;
  title: string;
  description?: string | null;
  joinUrl?: string | null;
  organizerName: string;
  organizerEmail: string;
  attendeeName?: string | null;
  attendeeEmail: string;
  now?: string;
}) {
  const endAt =
    input.endAt && Number.isFinite(Date.parse(input.endAt))
      ? input.endAt
      : new Date(Date.parse(input.startAt) + 60 * 60_000).toISOString();
  return {
    filename: "invite.ics",
    content: bookingInviteIcs({
      uid: input.uid,
      startAt: input.startAt,
      endAt,
      title: input.title,
      description: input.description ?? "",
      joinUrl: input.joinUrl,
      organizerName: input.organizerName,
      organizerEmail: input.organizerEmail,
      attendeeName: input.attendeeName ?? "",
      attendeeEmail: input.attendeeEmail,
      now: input.now,
    }),
    contentType: "text/calendar; method=REQUEST",
  };
}

export const MEETING_REMINDER_LEAD_MS = 30 * 60_000;

/** A meeting's pop-up is due from 30 minutes before it starts until it starts. */
export function meetingReminderDue(startAt: string, now: number) {
  const start = Date.parse(startAt);
  return Number.isFinite(start) && now >= start - MEETING_REMINDER_LEAD_MS && now < start;
}

export const MEETING_REMINDER_FINAL_MS = 15 * 60_000;

/** Which pop-up is due: 30 (from 30 until 15 minutes before), 15 (last 15 minutes), or null otherwise. */
export function meetingReminderStage(startAt: string, now: number): 30 | 15 | null {
  if (!meetingReminderDue(startAt, now)) return null;
  return now >= Date.parse(startAt) - MEETING_REMINDER_FINAL_MS ? 15 : 30;
}

/** A booker's phone is required: digits with optional + ( ) - and spaces, at least 7 digits. */
export function validBookingPhone(value: string | undefined | null) {
  const phone = (value ?? "").trim().replace(/\s+/g, " ");
  if (!phone || phone.length > 40 || !/^[+\d\s()-]+$/.test(phone)) return null;
  return (phone.match(/\d/g) ?? []).length >= 7 ? phone : null;
}

/**
 * Description of the salesperson's Google Calendar event for a booking-link booking: who booked
 * (name, organization, email, phone) first so it is visible at a glance, then the confirmation message.
 * `companyName` is the live Company Profile name.
 */
export function bookingEventDescription(input: {
  companyName: string;
  name?: string | null;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  confirmationMessage?: string | null;
}) {
  const line = (label: string, value?: string | null) => (value?.trim() ? `${label}: ${value.trim()}` : null);
  const details = [
    line("Booked by", input.name),
    line("Organization", input.company),
    line("Email", input.email),
    line("Phone", input.phone),
  ].filter(Boolean);
  const parts = [
    details.join("\n"),
    input.confirmationMessage?.trim() ?? "",
    `Booked through ${input.companyName}'s booking page.`,
  ].filter(Boolean);
  return parts.join("\n\n").slice(0, 5000);
}
