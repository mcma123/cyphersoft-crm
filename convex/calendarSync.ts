"use node";

// Google Calendar -> CRM sync, every 5 minutes (crons.ts). For each organizer with upcoming CRM
// Google Meet meetings, reads the events changed on their Google Calendar since the last run and
// applies changes to CRM meetings only (people added or removed, a moved time, a cancellation).
// Events created directly in Google are ignored. Writes happen in calendar.applyGoogleEventUpdate.
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { accessTokenForConnection, type StoredConnection } from "./calendarIntegrations";
import { googleInstant, type GoogleEventAttendee } from "./meetingAttendees.lib";

const FIRST_SYNC_LOOKBACK_MS = 24 * 60 * 60_000;
const MAX_PAGES = 10;

type GoogleEvent = {
  id?: string;
  status?: string;
  updated?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: GoogleEventAttendee[];
};

export const syncGoogle = internalAction({
  args: {},
  handler: async (ctx): Promise<{ organizers: number; updated: number; failed: number }> => {
    const startedAt = Date.now();
    const targets = await ctx.runQuery(internal.calendar.listGoogleSyncTargets, { now: startedAt });
    const result = { organizers: targets.length, updated: 0, failed: 0 };
    for (const target of targets) {
      const connection = target.connection as StoredConnection & {
        _id: Id<"calendar_provider_connections">;
        eventsSyncedAt?: string;
      };
      const byProviderId = new Map(target.events.map((item) => [item.providerEventId, item.eventId]));
      // Overlap a minute so a change saved while the previous run was reading is not missed.
      const updatedMin = new Date(
        connection.eventsSyncedAt
          ? Date.parse(connection.eventsSyncedAt) - 60_000
          : startedAt - FIRST_SYNC_LOOKBACK_MS,
      ).toISOString();
      try {
        const token = await accessTokenForConnection(ctx, connection);
        let pageToken: string | undefined;
        for (let page = 0; page < MAX_PAGES; page += 1) {
          const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
          url.searchParams.set("updatedMin", updatedMin);
          url.searchParams.set("showDeleted", "true");
          url.searchParams.set("singleEvents", "true");
          url.searchParams.set("maxResults", "250");
          if (pageToken) url.searchParams.set("pageToken", pageToken);
          const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
          if (!response.ok) {
            throw new Error(`Google Calendar returned HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
          }
          const body = (await response.json()) as { items?: GoogleEvent[]; nextPageToken?: string };
          for (const item of body.items ?? []) {
            const calendarEventId = item.id ? byProviderId.get(item.id) : undefined;
            if (!calendarEventId || !item.updated) continue;
            const applied = await ctx.runMutation(internal.calendar.applyGoogleEventUpdate, {
              calendarEventId,
              googleUpdated: item.updated,
              cancelled: item.status === "cancelled",
              attendees: (item.attendees ?? []).map((attendee) => ({
                email: attendee.email,
                self: attendee.self,
                organizer: attendee.organizer,
                resource: attendee.resource,
              })),
              startAt: googleInstant(item.start),
              endAt: googleInstant(item.end),
              organizerEmail: connection.providerEmail,
            });
            if (applied.changed) result.updated += 1;
          }
          pageToken = body.nextPageToken;
          if (!pageToken) break;
        }
        await ctx.runMutation(internal.calendar.setEventsSyncedAt, {
          connectionId: connection._id,
          syncedAt: new Date(startedAt).toISOString(),
        });
      } catch (error) {
        result.failed += 1;
        console.error(`Google Calendar sync failed for ${connection.providerEmail}.`, error);
      }
    }
    if (result.updated || result.failed) console.log(`Google Calendar sync: ${JSON.stringify(result)}`);
    return result;
  },
});
