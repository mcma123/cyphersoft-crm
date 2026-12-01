import type { CalendarEvent } from "@/features/calendar/domain/calendar-event";

export type CalendarEventListFilters = {
  ownerName?: string;
  sourceType?: CalendarEvent["sourceType"];
  dateFrom?: string;
  dateTo?: string;
};

export interface CalendarQueryService {
  list(filters?: CalendarEventListFilters): Promise<CalendarEvent[]>;
  listUpcoming(limit?: number): Promise<CalendarEvent[]>;
  getById(calendarEventId: string): Promise<CalendarEvent | null>;
}
