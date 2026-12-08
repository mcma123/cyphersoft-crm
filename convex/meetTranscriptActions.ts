"use node";

// Google Meet transcripts connector: the look-up for one ended meeting. Finds the meeting's conference
// records by Meet code, waits until Google has finished the transcript, then reads every transcript
// entry and participant name and hands them to meetTranscripts.importMeetTranscript.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, type ActionCtx } from "./_generated/server";
import { accessTokenForConnection } from "./calendarIntegrations";
import { canOpenMeetAccess } from "./calendarIntegration.lib";
import {
  MAX_TRANSCRIPT_ENTRIES,
  buildMeetSegments,
  transcriptReadiness,
  type MeetConferenceRecord,
  type MeetParticipant,
  type MeetTranscript,
  type MeetTranscriptEntry,
} from "./meetTranscripts.lib";

const MEET_API = "https://meet.googleapis.com/v2";

class MeetAccessError extends Error {}

async function meetGet<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`${MEET_API}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401 || response.status === 403) {
    throw new MeetAccessError(
      "Google didn't allow the CRM to read this meeting. Reconnect Google in Settings, and book meetings from the CRM.",
    );
  }
  if (!response.ok) throw new Error(`Google Meet returned HTTP ${response.status}.`);
  return (await response.json()) as T;
}

/** Follows nextPageToken until done or `limit` items. */
async function listAll<T>(token: string, path: string, key: string, pageSize: number, limit: number): Promise<T[]> {
  const items: T[] = [];
  let pageToken = "";
  do {
    const page = await meetGet<Record<string, unknown>>(token, path, {
      pageSize: String(pageSize),
      ...(pageToken ? { pageToken } : {}),
    });
    const batch = Array.isArray(page[key]) ? (page[key] as T[]) : [];
    items.push(...batch);
    pageToken = typeof page.nextPageToken === "string" ? page.nextPageToken : "";
  } while (pageToken && items.length < limit);
  return items.slice(0, limit);
}

async function save(ctx: ActionCtx, checkId: string, outcome: "wait" | "none" | "unavailable", message: string) {
  await ctx.runMutation(internal.meetTranscripts.saveCheckOutcome, {
    checkId: checkId as never,
    outcome,
    message,
  });
}

export const checkMeetTranscript = internalAction({
  args: { checkId: v.id("meet_transcript_checks") },
  handler: async (ctx, { checkId }): Promise<null> => {
    const context = await ctx.runQuery(internal.meetTranscripts.getCheckContext, { checkId });
    if (!context) return null;
    const { check, event, connection } = context;
    if (!event) {
      await save(ctx, checkId, "unavailable", "The meeting was cancelled or deleted.");
      return null;
    }
    if (!connection || connection.status !== "connected") {
      await save(ctx, checkId, "unavailable", "The organizer's Google account isn't connected to the CRM.");
      return null;
    }
    if (!canOpenMeetAccess(connection)) {
      await save(ctx, checkId, "unavailable", "Reconnect Google in Settings to let the CRM read Meet transcripts.");
      return null;
    }

    try {
      const token = await accessTokenForConnection(ctx, connection);
      const { conferenceRecords = [] } = await meetGet<{ conferenceRecords?: MeetConferenceRecord[] }>(
        token,
        "conferenceRecords",
        { filter: `space.meeting_code = "${check.meetingCode}"`, pageSize: "25" },
      );
      const scheduledEnd = Date.parse(event.endAt);
      if (conferenceRecords.length === 0) {
        // Nobody may have joined yet (meetings often start late); give up after a few hours.
        const outcome = Date.now() - scheduledEnd > 6 * 60 * 60 * 1000 ? "none" : "wait";
        await save(ctx, checkId, outcome, outcome === "none" ? "Nobody joined this Google Meet." : "No one has joined yet.");
        return null;
      }

      const now = Date.now();
      const ready: Array<{ record: MeetConferenceRecord; transcripts: MeetTranscript[] }> = [];
      let waitReason: string | null = null;
      for (const record of conferenceRecords) {
        const transcripts = await listAll<MeetTranscript>(token, `${record.name}/transcripts`, "transcripts", 100, 100);
        const readiness = transcriptReadiness(record, transcripts, now);
        if (readiness.kind === "wait") waitReason = readiness.reason;
        if (readiness.kind === "ready") ready.push({ record, transcripts: readiness.transcripts });
      }
      if (waitReason) {
        await save(ctx, checkId, "wait", waitReason);
        return null;
      }
      if (ready.length === 0) {
        await save(ctx, checkId, "none", "The meeting wasn't transcribed. Turn on transcripts in Meet next time.");
        return null;
      }

      // Oldest session first, so the transcript reads in order.
      ready.sort((a, b) => Date.parse(a.record.startTime ?? "") - Date.parse(b.record.startTime ?? ""));
      const segments = [];
      let durationSec = 0;
      for (const { record, transcripts } of ready) {
        const participants = await listAll<MeetParticipant>(token, `${record.name}/participants`, "participants", 250, 1000);
        for (const transcript of transcripts) {
          const entries = await listAll<MeetTranscriptEntry>(
            token,
            `${transcript.name}/entries`,
            "transcriptEntries",
            100,
            MAX_TRANSCRIPT_ENTRIES,
          );
          segments.push(...buildMeetSegments(entries, participants, record.startTime));
        }
        const start = Date.parse(record.startTime ?? "");
        const end = Date.parse(record.endTime ?? "");
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) durationSec += Math.round((end - start) / 1000);
      }
      if (segments.length === 0) {
        await save(ctx, checkId, "none", "The transcript was empty.");
        return null;
      }
      const firstStart = Date.parse(ready[0].record.startTime ?? "");
      await ctx.runMutation(internal.meetTranscripts.importMeetTranscript, {
        checkId,
        startedAt: Number.isFinite(firstStart) ? firstStart : scheduledEnd,
        durationSec: durationSec || undefined,
        segments,
      });
    } catch (error) {
      if (error instanceof MeetAccessError) {
        await save(ctx, checkId, "unavailable", error.message);
      } else {
        console.error("Meet transcript look-up failed", { error: String(error) });
        // Try again later (saveCheckOutcome stops once the look-up window is over).
        await save(ctx, checkId, "wait", error instanceof Error ? error.message : "The look-up failed.");
      }
    }
    return null;
  },
});
