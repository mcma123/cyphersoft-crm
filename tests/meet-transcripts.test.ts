import assert from "node:assert/strict";
import test from "node:test";
import { googleAuthorizationUrl, canAutoTranscribeMeet, GOOGLE_MEET_SETTINGS_SCOPE } from "../convex/calendarIntegration.lib.ts";
import {
  buildMeetSegments,
  meetingCodeFromJoinUrl,
  nextCheckDelayMs,
  participantDisplayName,
  relativeTimestamp,
  transcriptReadiness,
} from "../convex/meetTranscripts.lib.ts";

test("meetingCodeFromJoinUrl reads the Meet code from a join link", () => {
  assert.equal(meetingCodeFromJoinUrl("https://meet.google.com/abc-mnop-xyz"), "abc-mnop-xyz");
  assert.equal(meetingCodeFromJoinUrl("https://meet.google.com/ABC-MNOP-XYZ?authuser=0"), "abc-mnop-xyz");
  assert.equal(meetingCodeFromJoinUrl("https://zoom.us/j/123"), null);
  assert.equal(meetingCodeFromJoinUrl("https://meet.google.com/lookup/xyz"), null);
  assert.equal(meetingCodeFromJoinUrl("not a url"), null);
  assert.equal(meetingCodeFromJoinUrl(undefined), null);
});

test("nextCheckDelayMs grows from 10 minutes to a 2 hour cap", () => {
  assert.equal(nextCheckDelayMs(0), 10 * 60_000);
  assert.equal(nextCheckDelayMs(1), 20 * 60_000);
  assert.equal(nextCheckDelayMs(10), 120 * 60_000);
});

test("transcriptReadiness waits, gives up or reads", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const ended = (minutesAgo: number) => ({ name: "conferenceRecords/a", endTime: new Date(now - minutesAgo * 60_000).toISOString() });
  assert.equal(transcriptReadiness({ name: "conferenceRecords/a" }, [], now).kind, "wait");
  assert.equal(transcriptReadiness(ended(10), [], now).kind, "wait");
  assert.equal(transcriptReadiness(ended(45), [], now).kind, "none");
  assert.equal(transcriptReadiness(ended(10), [{ name: "t", state: "ENDED" }], now).kind, "wait");
  assert.equal(transcriptReadiness(ended(10), [{ name: "t", state: "STARTED" }], now).kind, "wait");
  assert.equal(transcriptReadiness(ended(10), [{ name: "t", state: "FILE_GENERATED" }], now).kind, "ready");
  // A transcript stuck in ENDED for over 2 hours is read as it is.
  assert.equal(transcriptReadiness(ended(150), [{ name: "t", state: "ENDED" }], now).kind, "ready");
});

test("participant names, timestamps and segments", () => {
  const participants = [
    { name: "conferenceRecords/a/participants/1", signedinUser: { displayName: "Thandi Rep" } },
    { name: "conferenceRecords/a/participants/2", anonymousUser: { displayName: "Jane" } },
    { name: "conferenceRecords/a/participants/3", phoneUser: { displayName: "+27 82 *** **34" } },
  ];
  assert.equal(participantDisplayName(participants[2]), "Phone +27 82 *** **34");
  assert.equal(participantDisplayName({ name: "x" }), "Participant");
  assert.equal(relativeTimestamp("2026-12-08T10:01:05Z", "2026-12-08T10:00:00Z"), "00:01:05");
  assert.equal(relativeTimestamp("2026-12-08T11:02:03Z", "2026-12-08T10:00:00Z"), "01:02:03");
  assert.equal(relativeTimestamp(undefined, "2026-12-08T10:00:00Z"), undefined);
  const segments = buildMeetSegments(
    [
      { participant: "conferenceRecords/a/participants/1", text: " Hello ", startTime: "2026-12-08T10:00:03Z" },
      { participant: "conferenceRecords/a/participants/2", text: "Hi", startTime: "2026-12-08T10:00:05Z" },
      { participant: "conferenceRecords/a/participants/9", text: "Who am I", startTime: "2026-12-08T10:00:07Z" },
      { participant: "conferenceRecords/a/participants/1", text: "   " },
    ],
    participants,
    "2026-12-08T10:00:00Z",
  );
  assert.deepEqual(segments, [
    { speaker: "Thandi Rep", timestamp: "00:00:03", text: "Hello" },
    { speaker: "Jane", timestamp: "00:00:05", text: "Hi" },
    { speaker: "Participant", timestamp: "00:00:07", text: "Who am I" },
  ]);
});

test("automatic transcripts are only requested and used when enabled", () => {
  const base = { clientId: "id", redirectUri: "https://x/cb", state: "s" };
  assert.ok(!googleAuthorizationUrl(base).includes(encodeURIComponent(GOOGLE_MEET_SETTINGS_SCOPE)));
  assert.ok(new URL(googleAuthorizationUrl({ ...base, meetAutoTranscripts: true })).searchParams.get("scope")!.includes(GOOGLE_MEET_SETTINGS_SCOPE));
  const created = "https://www.googleapis.com/auth/meetings.space.created";
  assert.equal(canAutoTranscribeMeet({ provider: "google_meet", status: "connected", scopes: [created] }), false);
  assert.equal(canAutoTranscribeMeet({ provider: "google_meet", status: "connected", scopes: [created, GOOGLE_MEET_SETTINGS_SCOPE] }), true);
  assert.equal(canAutoTranscribeMeet({ provider: "google_meet", status: "reauthorization_required", scopes: [created, GOOGLE_MEET_SETTINGS_SCOPE] }), false);
});
