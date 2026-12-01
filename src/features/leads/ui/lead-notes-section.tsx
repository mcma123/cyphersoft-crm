import { useEffect, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import {
  canEditLeadNote,
  isSystemLeadNote,
  MAX_LEAD_NOTE_LENGTH,
  type LeadNoteLike,
} from "../../../../convex/leadNotes.lib";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/lib/use-session";

export type LeadNote = LeadNoteLike & { date: string };

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Please try again.";
}

/**
 * Lead notes: the one place for notes on a Lead. Users add notes here; the author (or a sales
 * manager/admin) can edit or delete their own notes; system notes (lead forms, booking links,
 * imports) are read-only.
 */
export function LeadNotesSection({
  leadId,
  notes,
  canEdit,
  onDraftChange,
}: {
  leadId: string;
  notes: LeadNote[];
  canEdit: boolean;
  /** Told whether a typed-but-unposted note or an open note edit exists (the pop-up warns before closing). */
  onDraftChange?: (hasDraft: boolean) => void;
}) {
  const { session, profileKey } = useSession();
  const addLeadNote = useMutation(api.leads.addLeadNote);
  const updateLeadNote = useMutation(api.leads.updateLeadNote);
  const deleteLeadNote = useMutation(api.leads.deleteLeadNote);
  const [draft, setDraft] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const viewer = { id: session?.userId ?? "", profileKey };

  // A half-typed note belongs to the lead it was typed on: clear it when another lead opens.
  useEffect(() => {
    setDraft("");
    setEditing(null);
  }, [leadId]);

  const hasDraft = Boolean(draft.trim()) || editing !== null;
  useEffect(() => {
    onDraftChange?.(hasDraft);
  }, [hasDraft, onDraftChange]);

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setIsAdding(true);
    try {
      await addLeadNote({ leadId: leadId as never, note: text });
      setDraft("");
      toast.success("Note added");
    } catch (error) {
      toast.error("Note not added", { description: errorMessage(error) });
    } finally {
      setIsAdding(false);
    }
  }

  async function handleSaveEdit(index: number, note: LeadNote) {
    if (!editing) return;
    setBusyIndex(index);
    try {
      await updateLeadNote({ leadId: leadId as never, index, createdAt: note.createdAt ?? "", text: editing.text });
      setEditing(null);
      toast.success("Note updated");
    } catch (error) {
      toast.error("Note not updated", { description: errorMessage(error) });
    } finally {
      setBusyIndex(null);
    }
  }

  async function handleDelete(index: number, note: LeadNote) {
    if (!window.confirm("Delete this note? This cannot be undone.")) return;
    setBusyIndex(index);
    try {
      await deleteLeadNote({ leadId: leadId as never, index, createdAt: note.createdAt ?? "" });
      toast.success("Note deleted");
    } catch (error) {
      toast.error("Note not deleted", { description: errorMessage(error) });
    } finally {
      setBusyIndex(null);
    }
  }

  // Newest first, keeping each note's stored position for edits.
  const ordered = notes.map((note, index) => ({ note, index })).reverse();

  return (
    <section className="mt-6 space-y-3" aria-labelledby="lead-note-history-title">
      <div className="flex items-center justify-between gap-3">
        <h3 id="lead-note-history-title" className="text-sm font-semibold">
          Lead notes
        </h3>
        <span className="text-xs text-muted-foreground">{notes.length}</span>
      </div>

      {canEdit ? (
        <form className="space-y-2" onSubmit={handleAdd}>
          <Textarea
            id="lead-note-new"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_LEAD_NOTE_LENGTH}
            rows={3}
            placeholder="Add a note about this lead (calls, what they said, next steps)."
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={isAdding || !draft.trim()}>
              {isAdding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isAdding ? "Adding..." : "Add note"}
            </Button>
          </div>
        </form>
      ) : null}

      {ordered.length ? (
        <div className="max-h-80 space-y-3 overflow-y-auto rounded-lg border p-3">
          {ordered.map(({ note, index }) => {
            const editable = canEdit && canEditLeadNote(viewer, note);
            const isEditing = editing?.index === index;
            return (
              <article key={`${note.createdAt ?? note.date}-${index}`} className="border-b pb-3 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-2">
                    {note.authorName ?? "Previous note"}
                    {isSystemLeadNote(note) ? <Badge variant="secondary" className="text-[10px]">System</Badge> : null}
                  </span>
                  <span className="flex items-center gap-1">
                    <time dateTime={note.createdAt ?? undefined}>{note.date}</time>
                    {editable && !isEditing ? (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          aria-label="Edit note"
                          disabled={busyIndex !== null}
                          onClick={() => setEditing({ index, text: note.text })}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-destructive hover:text-destructive"
                          aria-label="Delete note"
                          disabled={busyIndex !== null}
                          onClick={() => void handleDelete(index, note)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </>
                    ) : null}
                  </span>
                </div>
                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    <Textarea
                      value={editing.text}
                      onChange={(event) => setEditing({ index, text: event.target.value })}
                      maxLength={MAX_LEAD_NOTE_LENGTH}
                      rows={3}
                      aria-label="Edit note"
                    />
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)} disabled={busyIndex === index}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyIndex === index || !editing.text.trim()}
                        onClick={() => void handleSaveEdit(index, note)}
                      >
                        {busyIndex === index ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 whitespace-pre-wrap text-sm">{note.text}</p>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No notes have been added to this lead yet.
        </p>
      )}
    </section>
  );
}
