import { useEffect, useState } from "react";
import { ScheduleConflictNotice, useScheduleConflicts } from "./schedule-conflicts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import {
  DEMO_DIRECT_STATUSES,
  DEMO_EDITABLE_STATUSES,
  DEMO_OUTCOMES,
} from "@/features/demos/domain/demo";
import { todayDateKey } from "./demo-workflow";
import { DEMO_NOTES_MAX_LENGTH } from "../../../../convex/demoDetails.lib";

type EditableDemo = {
  id: string;
  status: string;
  outcome: string | null;
  notes: string | null;
  scheduledDate: string;
  scheduledTime: string;
};

type DemoDetailActions = {
  updateDemoStatus: (demoId: string, status: string) => Promise<void>;
  completeDemo: (
    demoId: string,
    values: { outcome: string; nextAction?: string; followUpDate?: string; completedDate?: string },
  ) => Promise<void>;
  rescheduleDemo: (demoId: string, scheduledDate: string, scheduledTime: string) => Promise<void>;
  updateDemoNotes: (demoId: string, notes: string) => Promise<void>;
};

// Status and notes editing for the demo details sheet. The sheet reads the demo from the
// same reactive list as the board, so saved changes show on both without extra syncing.
export function DemoDetailEditor({
  demo,
  canEdit,
  actions,
}: {
  demo: EditableDemo;
  canEdit: boolean;
  actions: DemoDetailActions;
}) {
  return (
    <div className="space-y-4">
      {canEdit ? <DemoStatusEditor demo={demo} actions={actions} /> : null}
      <DemoNotesEditor demo={demo} canEdit={canEdit} onSave={actions.updateDemoNotes} />
    </div>
  );
}

function DemoStatusEditor({ demo, actions }: { demo: EditableDemo; actions: DemoDetailActions }) {
  const [status, setStatus] = useState("");
  const [outcome, setOutcome] = useState("");
  const [nextAction, setNextAction] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [completedDate, setCompletedDate] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const today = todayDateKey();

  // Reset the draft whenever another demo is opened or its saved status changes.
  useEffect(() => {
    setStatus("");
    setOutcome(demo.outcome ?? "");
    setNextAction("");
    setFollowUpDate("");
    setScheduledDate(demo.scheduledDate);
    setScheduledTime(demo.scheduledTime);
    setCompletedDate(demo.scheduledDate && demo.scheduledDate <= todayDateKey() ? demo.scheduledDate : todayDateKey());
  }, [demo.id, demo.status, demo.outcome, demo.scheduledDate, demo.scheduledTime]);

  const isDirect = (DEMO_DIRECT_STATUSES as readonly string[]).includes(status);
  // Moving the demo: warn when the salesperson is already booked at the new time.
  const moving =
    status === "Rescheduled" &&
    (scheduledDate !== demo.scheduledDate || scheduledTime !== demo.scheduledTime);
  const { conflicts, checking } = useScheduleConflicts(demo.id, scheduledDate, scheduledTime, moving);
  const canSave =
    !isSaving &&
    Boolean(status) &&
    (isDirect ||
      (status === "Completed" && Boolean(outcome) && Boolean(completedDate) && completedDate <= today) ||
      (status === "Rescheduled" && Boolean(scheduledDate && scheduledTime) && !checking));

  async function handleSave() {
    if (!canSave) return;
    setIsSaving(true);
    try {
      if (status === "Completed") {
        await actions.completeDemo(demo.id, { outcome, nextAction, followUpDate, completedDate });
      } else if (status === "Rescheduled") {
        await actions.rescheduleDemo(demo.id, scheduledDate, scheduledTime);
      } else {
        await actions.updateDemoStatus(demo.id, status);
      }
      toast.success("Demo status updated", { description: `Status set to ${status}.` });
    } catch (error) {
      toast.error("Status update failed", {
        description: readableErrorMessage(error, "Failed to update the demo status."),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Change status</h3>
        <span className="text-xs text-muted-foreground">Current: {demo.status}</span>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="demo-status">New status</Label>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger id="demo-status" className="h-9">
            <SelectValue placeholder="Choose a status" />
          </SelectTrigger>
          <SelectContent>
            {DEMO_EDITABLE_STATUSES.filter(
              // Rescheduling an already rescheduled demo moves it again, so keep that option.
              (value) =>
                (value !== demo.status || value === "Rescheduled") &&
                (value !== "Completed" || demo.status !== "Cancelled"),
            ).map((value) => (
              <SelectItem key={value} value={value}>
                {value === "Rescheduled" ? "Change date (rescheduled)" : value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {status === "Completed" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="demo-completed-date">Date the demo took place</Label>
            <Input
              id="demo-completed-date"
              type="date"
              max={today}
              value={completedDate}
              onChange={(event) => setCompletedDate(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Counts in Demos completed on this date. Pick an earlier date to backdate it.
            </p>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="demo-outcome">Outcome</Label>
            <Select value={outcome} onValueChange={setOutcome}>
              <SelectTrigger id="demo-outcome" className="h-9">
                <SelectValue placeholder="Choose an outcome" />
              </SelectTrigger>
              <SelectContent>
                {DEMO_OUTCOMES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="demo-next-action">Next action (creates a follow-up task)</Label>
            <Input
              id="demo-next-action"
              value={nextAction}
              onChange={(event) => setNextAction(event.target.value)}
              placeholder="Optional"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="demo-follow-up">Follow-up date</Label>
            <Input
              id="demo-follow-up"
              type="date"
              value={followUpDate}
              onChange={(event) => setFollowUpDate(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      {status === "Rescheduled" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="demo-new-date">New date</Label>
            <Input
              id="demo-new-date"
              type="date"
              value={scheduledDate}
              onChange={(event) => setScheduledDate(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="demo-new-time">New time</Label>
            <Input
              id="demo-new-time"
              type="time"
              value={scheduledTime}
              onChange={(event) => setScheduledTime(event.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">The new time must be in the future.</p>
          <div className="sm:col-span-2">
            <ScheduleConflictNotice conflicts={moving ? conflicts : []} />
          </div>
        </div>
      ) : null}

      <div className="flex justify-end">
        <Button
          size="sm"
          variant={moving && conflicts.length ? "destructive" : "default"}
          disabled={!canSave}
          onClick={() => void handleSave()}
        >
          {isSaving ? "Saving..." : moving && conflicts.length ? "Move anyway" : "Save status"}
        </Button>
      </div>
    </section>
  );
}

function DemoNotesEditor({
  demo,
  canEdit,
  onSave,
}: {
  demo: EditableDemo;
  canEdit: boolean;
  onSave: (demoId: string, notes: string) => Promise<void>;
}) {
  const savedNotes = demo.notes ?? "";
  const [draft, setDraft] = useState(savedNotes);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDraft(savedNotes);
  }, [demo.id, savedNotes]);

  const isDirty = draft.trim() !== savedNotes.trim();
  const tooLong = draft.trim().length > DEMO_NOTES_MAX_LENGTH;

  async function handleSave() {
    setIsSaving(true);
    try {
      await onSave(demo.id, draft);
      toast.success("Notes saved");
    } catch (error) {
      toast.error("Notes not saved", {
        description: readableErrorMessage(error, "Failed to save the demo notes."),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="space-y-2 rounded-lg border border-border/70 p-3">
      <h3 className="text-sm font-semibold">Demo notes</h3>
      {canEdit ? (
        <>
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="What happened in the demo, questions raised, next steps..."
            rows={6}
            aria-label="Demo notes"
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>
              {draft.trim().length}/{DEMO_NOTES_MAX_LENGTH}
            </span>
            <div className="flex gap-2">
              {isDirty ? (
                <Button variant="ghost" size="sm" disabled={isSaving} onClick={() => setDraft(savedNotes)}>
                  Discard
                </Button>
              ) : null}
              <Button size="sm" disabled={!isDirty || tooLong || isSaving} onClick={() => void handleSave()}>
                {isSaving ? "Saving..." : "Save notes"}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-sm">{savedNotes || "No notes"}</p>
      )}
    </section>
  );
}
