// Meetings recorded after they happened (calendar.recordPastMeeting). Import-free so tests can load it.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

/**
 * Workspace wall-time start and end (YYYY-MM-DDTHH:mm, no zone) for a recorded meeting, the same
 * shape the local "No video link" meetings use. The end may roll into the next day.
 */
export function recordedMeetingWallTimes(date: string, time: string, durationMinutes: number) {
  if (!DATE_PATTERN.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
  if (!TIME_PATTERN.test(time)) throw new Error("Start time must use HH:mm format.");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const end = new Date(Date.UTC(year, month - 1, day, hour, minute) + durationMinutes * 60_000);
  return {
    startAt: `${date}T${time}`,
    endAt: `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}T${pad(end.getUTCHours())}:${pad(end.getUTCMinutes())}`,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WHERE_LABELS: Record<string, string> = {
  Onsite: "In person",
  Phone: "Phone call",
  Video: "Online",
};

/**
 * Activity note left on the linked lead / deal / contact, e.g.
 * "Meeting held 23 Nov 2026 10:00 (In person): Intro with the operations manager" plus the meeting notes.
 */
export function recordedMeetingNote(input: {
  date: string;
  time: string;
  locationMode: string;
  title: string;
  notes?: string;
}) {
  const [year, month, day] = input.date.split("-").map(Number);
  const when = `${day} ${MONTHS[month - 1] ?? ""} ${year} ${input.time}`;
  const where = WHERE_LABELS[input.locationMode];
  const heading = `Meeting held ${when}${where ? ` (${where})` : ""}: ${input.title.trim()}`;
  const notes = (input.notes ?? "").trim();
  return notes ? `${heading}\n${notes}` : heading;
}
