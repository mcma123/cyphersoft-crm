import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  candidateEmails,
  compactTranscript,
  formatDuration,
  MAX_STORED_SEGMENTS,
  normalizePlaybookCriteria,
  parseFathomMeeting,
  scorePlaybook,
  transcriptForPrompt,
  verifyStandardWebhook,
} from "../convex/conversations.lib.ts";

const fathomPayload = {
  title: "Acme intro",
  meeting_title: "Acme x Cyphersoft — discovery",
  recording_id: 123456789,
  url: "https://fathom.video/calls/123",
  share_url: "https://fathom.video/share/abc",
  created_at: "2026-12-08T10:31:00Z",
  scheduled_start_time: "2026-12-08T10:00:00Z",
  recording_start_time: "2026-12-08T10:01:00Z",
  recording_end_time: "2026-12-08T10:31:00Z",
  recorded_by: { name: "Thandi Rep", email: "Thandi@Cyphersoft.co.za" },
  calendar_invitees: [
    { name: "Thandi Rep", email: "thandi@cyphersoft.co.za", is_external: false },
    { name: "Jane Buyer", email: "JANE@acme.com", is_external: true },
    { name: null, email: "not-an-email", is_external: true },
  ],
  transcript: [
    { speaker: { display_name: "Thandi Rep", matched_calendar_invitee_email: "thandi@cyphersoft.co.za" }, text: "Hi Jane.", timestamp: "00:00:01" },
    { speaker: { display_name: "Thandi Rep" }, text: "Thanks for joining.", timestamp: "00:00:03" },
    { speaker: { display_name: "Jane Buyer", matched_calendar_invitee_email: "jane@acme.com" }, text: "Happy to.", timestamp: "00:00:05" },
    { speaker: { display_name: "Jane Buyer" }, text: "   " },
  ],
  default_summary: { template_name: "General", markdown_formatted: "## Summary\nGood call." },
  action_items: [
    { description: "Send proposal", assignee: { name: "Thandi Rep", email: "thandi@cyphersoft.co.za" } },
    { description: "" },
  ],
};

test("parseFathomMeeting reads the meeting, guests, transcript and action items", () => {
  const meeting = parseFathomMeeting(fathomPayload);
  assert.ok(meeting);
  assert.equal(meeting.externalId, "123456789");
  assert.equal(meeting.title, "Acme x Cyphersoft — discovery");
  assert.equal(meeting.startedAt, Date.parse("2026-12-08T10:01:00Z"));
  assert.equal(meeting.durationSec, 1800);
  assert.equal(meeting.recordedByEmail, "thandi@cyphersoft.co.za");
  assert.deepEqual(
    meeting.participants.map((p) => p.email),
    // The third guest has no name and no valid email, so is left out.
    ["thandi@cyphersoft.co.za", "jane@acme.com"],
  );
  assert.equal(meeting.segments.length, 3);
  assert.equal(meeting.segments[2].email, "jane@acme.com");
  assert.equal(meeting.providerSummary, "## Summary\nGood call.");
  assert.deepEqual(meeting.providerActionItems, [{ text: "Send proposal", assignee: "Thandi Rep" }]);
});

test("parseFathomMeeting ignores bodies without a recording id", () => {
  assert.equal(parseFathomMeeting({ title: "Test" }), null);
  assert.equal(parseFathomMeeting(null), null);
  assert.equal(parseFathomMeeting([]), null);
  assert.equal(parseFathomMeeting({ recording_id: "abc" })?.title, "Untitled meeting");
});

test("candidateEmails puts external guests first and skips the recorder", () => {
  const meeting = parseFathomMeeting(fathomPayload)!;
  assert.deepEqual(candidateEmails(meeting.participants, meeting.recordedByEmail), ["jane@acme.com"]);
  assert.deepEqual(
    candidateEmails([{ email: "a@x.com" }, { email: "b@y.com", isExternal: true }, { email: "a@x.com" }], undefined),
    ["b@y.com", "a@x.com"],
  );
});

test("compactTranscript merges back-to-back lines by the same speaker and caps the size", () => {
  const meeting = parseFathomMeeting(fathomPayload)!;
  const compact = compactTranscript(meeting.segments);
  assert.equal(compact.truncated, false);
  assert.deepEqual(
    compact.segments.map((s) => [s.speaker, s.text]),
    [
      ["Thandi Rep", "Hi Jane. Thanks for joining."],
      ["Jane Buyer", "Happy to."],
    ],
  );
  const many = Array.from({ length: MAX_STORED_SEGMENTS + 10 }, (_, i) => ({
    speaker: i % 2 ? "A" : "B",
    text: "word",
  }));
  const capped = compactTranscript(many);
  assert.equal(capped.truncated, true);
  assert.equal(capped.segments.length, MAX_STORED_SEGMENTS);
  // The input is not modified.
  assert.equal(meeting.segments[0].text, "Hi Jane.");
});

test("transcriptForPrompt stops at the character limit", () => {
  const segments = [
    { speaker: "A", text: "x".repeat(50), timestamp: "00:00:01" },
    { speaker: "B", text: "y".repeat(50) },
  ];
  assert.equal(transcriptForPrompt(segments, 1000), `[00:00:01] A: ${"x".repeat(50)}\nB: ${"y".repeat(50)}`);
  assert.match(transcriptForPrompt(segments, 80), /cut short/);
});

test("normalizePlaybookCriteria trims, clamps weights and makes unique ids", () => {
  const criteria = normalizePlaybookCriteria([
    { name: "  Asked about budget ", description: " Budget range ", weight: 9 },
    { name: "Asked about budget", description: "", weight: 0 },
    { name: "   ", description: "skipped", weight: 3 },
    { id: "next", name: "Booked next step", description: "", weight: 2.6 },
  ]);
  assert.deepEqual(criteria, [
    { id: "asked-about-budget", name: "Asked about budget", description: "Budget range", weight: 5 },
    { id: "asked-about-budget-2", name: "Asked about budget", description: "", weight: 1 },
    { id: "next", name: "Booked next step", description: "", weight: 3 },
  ]);
});

test("scorePlaybook weights scores, clamps them and fills in missing criteria", () => {
  const criteria = [
    { id: "a", name: "A", description: "", weight: 3 },
    { id: "b", name: "B", description: "", weight: 1 },
    { id: "c", name: "C", description: "", weight: 1 },
  ];
  const result = scorePlaybook(criteria, [
    { criterionId: "a", score: 5, evidence: "quote", comment: "great" },
    { criterionId: "b", score: 9, evidence: "", comment: "" },
    { criterionId: "zzz", score: 5, evidence: "", comment: "" },
  ]);
  // (3*1 + 1*1 + 1*0) / 5 = 80%
  assert.equal(result.totalScore, 80);
  assert.deepEqual(
    result.criteria.map((c) => [c.criterionId, c.score, c.maxScore]),
    [
      ["a", 5, 5],
      ["b", 5, 5],
      ["c", 0, 5],
    ],
  );
  assert.equal(result.criteria[2].comment, "Not assessed.");
  assert.equal(scorePlaybook([], []).totalScore, 0);
});

test("formatDuration", () => {
  assert.equal(formatDuration(undefined), "");
  assert.equal(formatDuration(1800), "30 min");
  assert.equal(formatDuration(3600), "1 h");
  assert.equal(formatDuration(5400), "1 h 30 min");
});

function sign(secret: string, id: string, timestamp: string, body: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

test("verifyStandardWebhook accepts Fathom's signature and rejects tampering or old timestamps", async () => {
  const secret = `whsec_${Buffer.from("super-secret-signing-key-123456").toString("base64")}`;
  const body = JSON.stringify({ recording_id: 1 });
  const now = 1_800_000_000;
  const timestamp = String(now);
  const signature = `v1,${sign(secret, "msg_1", timestamp, body)}`;
  const headers = { id: "msg_1", timestamp, signature: `v1,bogus ${signature}` };
  assert.equal(await verifyStandardWebhook(secret, headers, body, now), true);
  assert.equal(await verifyStandardWebhook(secret, headers, `${body} `, now), false);
  assert.equal(await verifyStandardWebhook(secret, { ...headers, id: "msg_2" }, body, now), false);
  assert.equal(await verifyStandardWebhook(secret, headers, body, now + 301), false);
  assert.equal(await verifyStandardWebhook("", headers, body, now), false);
  assert.equal(await verifyStandardWebhook(secret, { ...headers, signature: null }, body, now), false);
});
