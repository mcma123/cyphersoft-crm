// Google Meet transcripts connector: pure helpers (no Convex imports, testable with node --test).
// After a CRM-booked Google Meet ends, the CRM looks up the meeting's conference records and reads the
// transcript entries through the Meet REST API (meetings.space.created scope: spaces the CRM made).

import type { TranscriptSegment } from "./conversations.lib.ts";

/** Google deletes transcript entries 30 days after a meeting; we stop looking well before that. */
export const STOP_LOOKING_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** Wait this long after a meeting's scheduled end before the first look. */
export const FIRST_CHECK_AFTER_END_MS = 10 * 60 * 1000;
/** A transcript still not ready this long after the conference ended is read as it is. */
export const MAX_WAIT_FOR_FILE_MS = 2 * 60 * 60 * 1000;
/** Most transcript entries read for one meeting (100 per page). */
export const MAX_TRANSCRIPT_ENTRIES = 5000;

/** "https://meet.google.com/abc-mnop-xyz?authuser=0" -> "abc-mnop-xyz". */
export function meetingCodeFromJoinUrl(joinUrl: string | null | undefined): string | null {
  if (!joinUrl) return null;
  try {
    const url = new URL(joinUrl);
    if (url.hostname !== "meet.google.com") return null;
    const code = url.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
    return /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Minutes to wait before the next look, growing with each attempt (10 min up to 2 h). */
export function nextCheckDelayMs(attempts: number) {
  const minutes = Math.min(120, 10 * 2 ** Math.max(0, attempts));
  return minutes * 60 * 1000;
}

export type MeetConferenceRecord = { name: string; startTime?: string; endTime?: string };
export type MeetTranscript = { name: string; state?: string; startTime?: string; endTime?: string };
export type MeetParticipant = {
  name: string;
  signedinUser?: { displayName?: string };
  anonymousUser?: { displayName?: string };
  phoneUser?: { displayName?: string };
};
export type MeetTranscriptEntry = { participant?: string; text?: string; startTime?: string };

export type TranscriptReadiness =
  | { kind: "ready"; transcripts: MeetTranscript[] }
  | { kind: "wait"; reason: string }
  | { kind: "none"; reason: string };

/**
 * Decides what to do with one conference record's transcripts: read them, wait (meeting or transcript
 * still running / file being generated) or give up (the meeting wasn't transcribed).
 */
export function transcriptReadiness(
  record: MeetConferenceRecord,
  transcripts: MeetTranscript[],
  now: number,
): TranscriptReadiness {
  if (!record.endTime) return { kind: "wait", reason: "The meeting is still running." };
  const endedAgo = now - Date.parse(record.endTime);
  if (transcripts.length === 0) {
    // Transcripts appear while the meeting runs, so none soon after the end means none at all.
    return endedAgo > 30 * 60 * 1000
      ? { kind: "none", reason: "The meeting wasn't transcribed. Turn on transcripts in Meet next time." }
      : { kind: "wait", reason: "Waiting for Google to publish the transcript." };
  }
  const pending = transcripts.some((t) => t.state === "STARTED" || (t.state === "ENDED" && endedAgo < MAX_WAIT_FOR_FILE_MS));
  if (pending) return { kind: "wait", reason: "Google is still preparing the transcript." };
  return { kind: "ready", transcripts };
}

/** The name to show for a participant (phone users only have a partly hidden number). */
export function participantDisplayName(participant: MeetParticipant) {
  return (
    participant.signedinUser?.displayName?.trim() ||
    participant.anonymousUser?.displayName?.trim() ||
    (participant.phoneUser?.displayName ? `Phone ${participant.phoneUser.displayName.trim()}` : "") ||
    "Participant"
  );
}

/** Time since the meeting started, as "HH:MM:SS" (the format Fathom uses too). */
export function relativeTimestamp(at: string | undefined, start: string | undefined) {
  if (!at || !start) return undefined;
  const seconds = Math.max(0, Math.floor((Date.parse(at) - Date.parse(start)) / 1000));
  if (!Number.isFinite(seconds)) return undefined;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}

/** Turns Meet transcript entries into Conversations transcript segments. */
export function buildMeetSegments(
  entries: MeetTranscriptEntry[],
  participants: MeetParticipant[],
  conferenceStart: string | undefined,
): TranscriptSegment[] {
  const names = new Map(participants.map((participant) => [participant.name, participantDisplayName(participant)]));
  const segments: TranscriptSegment[] = [];
  for (const entry of entries) {
    const text = entry.text?.trim();
    if (!text) continue;
    segments.push({
      speaker: (entry.participant && names.get(entry.participant)) || "Participant",
      timestamp: relativeTimestamp(entry.startTime, conferenceStart),
      text: text.slice(0, 20_000),
    });
  }
  return segments;
}
