export const CALENDAR_EVENT_SOURCE_TYPES = [
  "meeting",
  "demo",
  "task_reminder",
  "follow_up",
  "blocked_time",
] as const;

export const CALENDAR_EVENT_LOCATION_MODES = ["Video", "Onsite", "Phone", "Unspecified"] as const;

export type CalendarEventSourceType = (typeof CALENDAR_EVENT_SOURCE_TYPES)[number];
export type CalendarEventLocationMode = (typeof CALENDAR_EVENT_LOCATION_MODES)[number];
export type CalendarConferenceProvider = "google_meet" | "zoom";

export type CalendarEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt: string | null;
  ownerUserId: string | null;
  ownerName: string;
  attendeeLabel: string | null;
  sourceType: CalendarEventSourceType;
  sourceId: string | null;
  locationMode: CalendarEventLocationMode;
  notes: string | null;
  conferenceProvider: CalendarConferenceProvider | null;
  attendeeEmails: string[];
  attendeeUserIds?: string[];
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
  sendInvitations?: boolean;
  canJoin?: boolean;
  canManageInvitations?: boolean;
};

export type UpsertCalendarEventCommand = {
  title: string;
  startAt: string;
  endAt?: string;
  ownerName?: string;
  attendeeLabel?: string;
  sourceType?: string;
  sourceId?: string;
  locationMode?: string;
  notes?: string;
};

export function isCalendarEventSourceType(value: string): value is CalendarEventSourceType {
  return CALENDAR_EVENT_SOURCE_TYPES.includes(value as CalendarEventSourceType);
}
