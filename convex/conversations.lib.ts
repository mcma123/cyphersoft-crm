// Pure helpers for the Conversations module (meeting and call transcripts, AI summaries and playbook
// scoring). No Convex imports, so `node --test` can exercise them directly.

export type ConversationParticipant = { name?: string; email?: string; isExternal?: boolean };
export type TranscriptSegment = { speaker: string; email?: string; timestamp?: string; text: string };
export type ProviderActionItem = { text: string; assignee?: string };

export type ParsedMeeting = {
  externalId: string;
  title: string;
  startedAt: number;
  durationSec?: number;
  meetingUrl?: string;
  shareUrl?: string;
  recordedByEmail?: string;
  participants: ConversationParticipant[];
  segments: TranscriptSegment[];
  providerSummary?: string;
  providerActionItems: ProviderActionItem[];
};

export type PlaybookCriterion = { id: string; name: string; description: string; weight: number };
export type CriterionResult = { criterionId: string; score: number; evidence: string; comment: string };

/** Each criterion is marked out of this many points. */
export const CRITERION_MAX_SCORE = 5;
export const MAX_PLAYBOOK_CRITERIA = 25;
/** Stored transcript limits (Convex arrays hold at most 8192 values and documents at most 1 MiB). */
export const MAX_STORED_SEGMENTS = 4000;
export const MAX_STORED_TRANSCRIPT_CHARS = 600_000;
/** Transcript characters sent to the model (≈ 40k tokens, roughly a 3-hour meeting). */
export const MAX_PROMPT_TRANSCRIPT_CHARS = 160_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown, max = 500): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function time(value: unknown): number | undefined {
  if (typeof value !== "string" || !value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

export function normalizeEmailAddress(value: unknown): string | undefined {
  const email = text(value, 320)?.toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined;
}

/**
 * Reads Fathom's "new meeting content ready" webhook body (the Meeting object). Returns null when it
 * has no recording id, so test pings and malformed bodies are ignored.
 */
export function parseFathomMeeting(payload: unknown): ParsedMeeting | null {
  const body = asRecord(payload);
  if (!body) return null;
  const recordingId = body.recording_id;
  const externalId =
    typeof recordingId === "number" && Number.isFinite(recordingId)
      ? String(recordingId)
      : typeof recordingId === "string" && recordingId.trim()
        ? recordingId.trim()
        : null;
  if (!externalId) return null;

  const start = time(body.recording_start_time) ?? time(body.scheduled_start_time) ?? time(body.created_at);
  const end = time(body.recording_end_time);
  const durationSec = start !== undefined && end !== undefined && end > start ? Math.round((end - start) / 1000) : undefined;

  const participants: ConversationParticipant[] = [];
  if (Array.isArray(body.calendar_invitees)) {
    for (const raw of body.calendar_invitees.slice(0, 100)) {
      const invitee = asRecord(raw);
      if (!invitee) continue;
      const participant: ConversationParticipant = {
        name: text(invitee.name, 200),
        email: normalizeEmailAddress(invitee.email),
        isExternal: typeof invitee.is_external === "boolean" ? invitee.is_external : undefined,
      };
      if (participant.name || participant.email) participants.push(participant);
    }
  }

  const segments: TranscriptSegment[] = [];
  if (Array.isArray(body.transcript)) {
    for (const raw of body.transcript) {
      const item = asRecord(raw);
      const line = item ? text(item.text, 20_000) : undefined;
      if (!item || !line) continue;
      const speaker = asRecord(item.speaker);
      segments.push({
        speaker: text(speaker?.display_name, 200) ?? "Speaker",
        email: normalizeEmailAddress(speaker?.matched_calendar_invitee_email),
        timestamp: text(item.timestamp, 20),
        text: line,
      });
    }
  }

  const providerActionItems: ProviderActionItem[] = [];
  if (Array.isArray(body.action_items)) {
    for (const raw of body.action_items.slice(0, 50)) {
      const item = asRecord(raw);
      const description = item ? text(item.description, 1000) : undefined;
      if (!item || !description) continue;
      providerActionItems.push({ text: description, assignee: text(asRecord(item.assignee)?.name, 200) });
    }
  }

  const recordedBy = asRecord(body.recorded_by);
  return {
    externalId,
    title: text(body.meeting_title, 300) ?? text(body.title, 300) ?? "Untitled meeting",
    startedAt: start ?? Date.now(),
    durationSec,
    meetingUrl: text(body.url, 1000),
    shareUrl: text(body.share_url, 1000),
    recordedByEmail: normalizeEmailAddress(recordedBy?.email),
    participants,
    segments,
    providerSummary: text(asRecord(body.default_summary)?.markdown_formatted, 20_000),
    providerActionItems,
  };
}

/**
 * Joins back-to-back lines by the same speaker and trims the transcript to what one document can
 * hold. `truncated` is true when the end of the meeting was cut off.
 */
export function compactTranscript(segments: TranscriptSegment[]): { segments: TranscriptSegment[]; truncated: boolean } {
  const merged: TranscriptSegment[] = [];
  for (const segment of segments) {
    const last = merged[merged.length - 1];
    if (last && last.speaker === segment.speaker && last.text.length + segment.text.length < 4000) {
      last.text = `${last.text} ${segment.text}`;
    } else {
      merged.push({ ...segment });
    }
  }
  const kept: TranscriptSegment[] = [];
  let chars = 0;
  for (const segment of merged) {
    if (kept.length >= MAX_STORED_SEGMENTS || chars + segment.text.length > MAX_STORED_TRANSCRIPT_CHARS) {
      return { segments: kept, truncated: true };
    }
    kept.push(segment);
    chars += segment.text.length + segment.speaker.length;
  }
  return { segments: kept, truncated: false };
}

/** Plain-text transcript for the model, cut at a size limit. */
export function transcriptForPrompt(segments: TranscriptSegment[], maxChars = MAX_PROMPT_TRANSCRIPT_CHARS) {
  const lines: string[] = [];
  let chars = 0;
  for (const segment of segments) {
    const line = `${segment.timestamp ? `[${segment.timestamp}] ` : ""}${segment.speaker}: ${segment.text}`;
    if (chars + line.length > maxChars) {
      lines.push("[Transcript cut short here because it is very long.]");
      break;
    }
    lines.push(line);
    chars += line.length + 1;
  }
  return lines.join("\n");
}

/**
 * Email addresses to look up as the lead or contact this meeting was with: external guests first,
 * then everyone else, never the person who recorded it.
 */
export function candidateEmails(participants: ConversationParticipant[], recorderEmail?: string): string[] {
  const own = recorderEmail?.toLowerCase();
  const ordered = [
    ...participants.filter((participant) => participant.isExternal === true),
    ...participants.filter((participant) => participant.isExternal !== true),
  ];
  const emails: string[] = [];
  for (const participant of ordered) {
    const email = participant.email?.toLowerCase();
    if (email && email !== own && !emails.includes(email)) emails.push(email);
  }
  return emails.slice(0, 20);
}

function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Cleans criteria typed in Settings: trims text, clamps weights to 1–5 and gives each a stable id. */
export function normalizePlaybookCriteria(
  input: Array<{ id?: string; name: string; description: string; weight: number }>,
): PlaybookCriterion[] {
  const criteria: PlaybookCriterion[] = [];
  const used = new Set<string>();
  for (const raw of input) {
    const name = raw.name.trim().slice(0, 120);
    if (!name) continue;
    let id = (raw.id?.trim() || slug(name) || "criterion").slice(0, 60);
    let n = 2;
    while (used.has(id)) id = `${id.replace(/-\d+$/, "")}-${n++}`;
    used.add(id);
    const weight = Number.isFinite(raw.weight) ? Math.min(5, Math.max(1, Math.round(raw.weight))) : 1;
    criteria.push({ id, name, description: raw.description.trim().slice(0, 1000), weight });
    if (criteria.length >= MAX_PLAYBOOK_CRITERIA) break;
  }
  return criteria;
}

/**
 * Keeps one result per playbook criterion (in playbook order, scores clamped to 0–5) and works out
 * the weighted total as a percentage. Criteria the model skipped score 0.
 */
export function scorePlaybook(criteria: PlaybookCriterion[], results: CriterionResult[]) {
  const byId = new Map(results.map((result) => [result.criterionId, result]));
  let weighted = 0;
  let totalWeight = 0;
  const scored = criteria.map((criterion) => {
    const result = byId.get(criterion.id);
    const score = result ? Math.min(CRITERION_MAX_SCORE, Math.max(0, Math.round(result.score))) : 0;
    weighted += (score / CRITERION_MAX_SCORE) * criterion.weight;
    totalWeight += criterion.weight;
    return {
      criterionId: criterion.id,
      name: criterion.name,
      weight: criterion.weight,
      score,
      maxScore: CRITERION_MAX_SCORE,
      evidence: (result?.evidence ?? "").slice(0, 1000),
      comment: (result?.comment ?? (result ? "" : "Not assessed.")).slice(0, 1000),
    };
  });
  const totalScore = totalWeight > 0 ? Math.round((weighted / totalWeight) * 100) : 0;
  return { criteria: scored, totalScore };
}

export function formatDuration(seconds?: number) {
  if (!seconds || seconds <= 0) return "";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Fathom rejects nothing older than this; we do the same against replays. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Verifies a Standard Webhooks signature, as Fathom sends it: HMAC-SHA256 over
 * "<webhook-id>.<webhook-timestamp>.<raw body>" keyed with the base64 part of the "whsec_" secret,
 * compared against each "v1,<base64>" entry of the webhook-signature header.
 */
export async function verifyStandardWebhook(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(nowSeconds - sentAt) > WEBHOOK_TOLERANCE_SECONDS) return false;
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = base64ToBytes(secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  const expected = bytesToBase64(digest);
  return signature
    .split(" ")
    .map((entry) => entry.slice(entry.indexOf(",") + 1))
    .some((candidate) => constantTimeEqual(candidate, expected));
}
