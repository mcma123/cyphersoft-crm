// Lead notes rules shared by Convex, the browser and node tests. Import-free.
// Lead notes are the one place for notes on a Lead; Description is read-only "Lead source details".

export type LeadNoteLike = {
  text: string;
  authorUserId?: string | null;
  authorName?: string | null;
  createdAt?: string | null;
};

// Notes the system writes (lead forms, booking links): nobody edits or deletes them.
export const SYSTEM_LEAD_NOTE_AUTHORS = new Set([
  "Meta lead form",
  "Google Ads lead form",
  "Booking link",
  "Personal booking link",
]);

export const MAX_LEAD_NOTE_LENGTH = 10_000;

/** Imported notes (no author) and notes written by an integration are system notes. */
export function isSystemLeadNote(note: LeadNoteLike) {
  return !note.authorUserId || SYSTEM_LEAD_NOTE_AUTHORS.has((note.authorName ?? "").trim());
}

/** The author edits or deletes their own notes; admins and sales managers any user note. */
export function canEditLeadNote(viewer: { id: string; profileKey: string }, note: LeadNoteLike) {
  if (isSystemLeadNote(note)) return false;
  return (
    viewer.profileKey === "admin" ||
    viewer.profileKey === "sales_manager" ||
    String(note.authorUserId) === viewer.id
  );
}

/**
 * Notes are stored as an array, so an edit names the note by position and its createdAt; a note that
 * moved or changed since the page loaded is refused instead of editing the wrong one.
 */
export function isSameLeadNote(note: LeadNoteLike | undefined, createdAt: string) {
  return Boolean(note) && (note!.createdAt ?? "") === createdAt;
}

export const DESCRIPTION_NOTE_PREFIX = "From the old Description field:";
