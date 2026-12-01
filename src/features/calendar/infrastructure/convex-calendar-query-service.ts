import type { CalendarEventListFilters, CalendarQueryService } from "@/features/calendar/ports";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { OrganizationManagementReadonlyDatabase } from "@/features/organizations/infrastructure/convex-organization-management-database";
import { mapCalendarEventDoc } from "@/features/organizations/infrastructure/convex-organization-mappers";

function toCalendarEventId(value: string) {
  return value as Id<"crm_calendar_events">;
}

export class ConvexCalendarQueryService implements CalendarQueryService {
  constructor(private readonly database: OrganizationManagementReadonlyDatabase) {}

  async list(filters: CalendarEventListFilters = {}) {
    let documents = await this.database.query("crm_calendar_events").collect();
    if (filters.ownerName) {
      documents = documents.filter((document) => document.ownerName === filters.ownerName);
    }
    if (filters.sourceType) {
      documents = documents.filter((document) => document.sourceType === filters.sourceType);
    }
    if (filters.dateFrom) {
      documents = documents.filter((document) => document.startAt >= filters.dateFrom!);
    }
    if (filters.dateTo) {
      documents = documents.filter((document) => document.startAt <= filters.dateTo!);
    }
    return documents
      .filter((document) => document.eventStatus !== "cancelled")
      .map(mapCalendarEventDoc);
  }

  async listUpcoming(limit = 10) {
    const documents = await this.database
      .query("crm_calendar_events")
      .withIndex("by_startAt")
      .take(limit);
    return documents
      .filter((document) => document.eventStatus !== "cancelled")
      .map(mapCalendarEventDoc);
  }

  async getById(calendarEventId: string) {
    const document = await this.database.get(toCalendarEventId(calendarEventId));
    return document ? mapCalendarEventDoc(document) : null;
  }
}
