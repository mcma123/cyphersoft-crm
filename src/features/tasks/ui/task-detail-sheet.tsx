import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { Loader2, MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/features/tasks/domain/task";
import { RecordTagSelect } from "@/features/dropdown-options/ui/record-tag-select";
import { api } from "../../../../convex/_generated/api";
import { formatTaskDue, formatTaskReminder } from "../../../../convex/taskSchedule.lib";
import {
  NO_TASK_REMINDER,
  TaskScheduleFields,
  taskScheduleArgs,
  type TaskScheduleValue,
} from "./task-schedule-fields";
import { useTaskNotes, type TaskListItem } from "./use-tasks-page";
import { LeadTaskAction } from "./lead-task-action";
import { LeadMeetingAction } from "@/features/calendar/ui";
import { LeadCallStrip, LinkedLeadPanel } from "@/features/leads/ui/linked-lead-panel";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useSession } from "@/lib/use-session";

type Props = {
  task: TaskListItem;
  open: boolean;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveState: (taskId: string, status: string, priority: string) => Promise<void>;
  onAddNote: (taskId: string, body: string) => Promise<unknown>;
};

export function TaskDetailSheet({
  task,
  open,
  canEdit,
  onOpenChange,
  onSaveState,
  onAddNote,
}: Props) {
  const notes = useTaskNotes(task.id, open);
  const { can } = useSession();
  // The lead this task is about (its linked Lead, or a linked Deal's Lead): its action buttons go above Task
  // information and its Lead information below, as in the Lead pop-up.
  const taskLead = useQuery(
    api.tasks.getTaskLead,
    open && (task.linkedEntityType === "lead" || task.linkedEntityType === "deal")
      ? { taskId: task.id }
      : "skip",
  );
  const leadId = taskLead?.leadId ? String(taskLead.leadId) : null;
  const [leadHasUnsavedChanges, setLeadHasUnsavedChanges] = useState(false);
  const [status, setStatus] = useState(task.status);
  const [priority, setPriority] = useState(task.priority);
  const [note, setNote] = useState("");
  const [isSavingState, setIsSavingState] = useState(false);
  const [isAddingNote, setIsAddingNote] = useState(false);
  const setTaskTag = useMutation(api.tasks.setTaskTag);
  const [isSavingTag, setIsSavingTag] = useState(false);
  const updateTaskSchedule = useMutation(api.tasks.updateTaskSchedule);
  const savedSchedule = scheduleOf(task);
  const [schedule, setSchedule] = useState<TaskScheduleValue>(savedSchedule);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const scheduleChanged =
    schedule.dueDate !== savedSchedule.dueDate ||
    schedule.dueTime !== savedSchedule.dueTime ||
    schedule.reminder !== savedSchedule.reminder;
  // An imported reminder without a preset is kept until the schedule is changed and saved.
  const legacyReminder =
    task.reminderAt && task.reminderMinutesBefore === null ? task.reminderAt : null;

  async function handleSaveSchedule() {
    setIsSavingSchedule(true);
    try {
      const args = taskScheduleArgs(schedule);
      await updateTaskSchedule({ taskId: task.id as never, ...args });
      toast.success("Schedule saved", {
        description:
          args.reminderMinutesBefore !== null
            ? "You will get a pop-up and an email at the reminder time."
            : undefined,
      });
    } catch (error) {
      toast.error("Schedule not saved", { description: errorMessage(error) });
    } finally {
      setIsSavingSchedule(false);
    }
  }

  // Tags save as soon as they are picked (or typed and added), like the Lead/Deal tag field.
  async function handleTagChange(next: string) {
    if (next === (task.tag ?? "")) return;
    setIsSavingTag(true);
    try {
      await setTaskTag({ taskId: task.id as never, tag: next });
      toast.success(next ? `Tagged "${next}"` : "Tag removed");
    } catch (error) {
      toast.error("Tag not saved", { description: errorMessage(error) });
    } finally {
      setIsSavingTag(false);
    }
  }

  useEffect(() => {
    setStatus(task.status);
    setPriority(task.priority);
    setNote("");
    setIsSavingState(false);
    setIsAddingNote(false);
  }, [task.id, task.priority, task.status, open]);

  useEffect(() => {
    setSchedule(scheduleOf(task));
    setIsSavingSchedule(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id, task.dueDate, task.dueTime, task.reminderMinutesBefore, open]);

  async function handleSaveState() {
    setIsSavingState(true);
    try {
      await onSaveState(task.id, status, priority);
      toast.success("Task updated", { description: "Status and priority were saved." });
    } catch (error) {
      toast.error("Task not updated", { description: errorMessage(error) });
    } finally {
      setIsSavingState(false);
    }
  }

  async function handleAddNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = note.trim();
    if (!body) {
      toast.error("Enter a note before saving.");
      return;
    }

    setIsAddingNote(true);
    try {
      await onAddNote(task.id, body);
      setNote("");
      toast.success("Note added");
    } catch (error) {
      toast.error("Note not added", { description: errorMessage(error) });
    } finally {
      setIsAddingNote(false);
    }
  }

  // Typed but not saved: closing with X asks first (outside clicks and Escape never close it).
  const hasUnsavedChanges =
    (canEdit &&
      (Boolean(note.trim()) ||
        status !== task.status ||
        priority !== task.priority ||
        scheduleChanged)) ||
    (Boolean(leadId) && leadHasUnsavedChanges);
  useDiscardGuard(open && hasUnsavedChanges, "Discard unsaved changes to this task?");

  function handleOpenChange(next: boolean) {
    if (next || !hasUnsavedChanges || window.confirm("Discard unsaved changes to this task?")) {
      onOpenChange(next);
    }
  }

  const details = [
    ["Type", task.type],
    ["Owner", task.ownerName],
    ["Contact", task.contactName],
    ["Related record", `${task.linkedEntityType} - ${task.linkedEntityLabel}`],
    ...(canEdit
      ? []
      : ([
          ["Due", formatTaskDue(task.dueDate ?? "", task.dueTime)],
          [
            "Reminder",
            task.reminderAt
              ? formatTaskReminder(
                  { ...task, reminderAt: task.reminderAt, dueDate: task.dueDate ?? "" },
                  localTimeZone(),
                )
              : "",
          ],
        ] as const)),
    ["Recurring", task.isRecurring ? task.recurrenceRule || "Yes" : "No"],
    ["Completed", task.completedAt],
  ] as const;

  const taskInformation = (
    <section aria-label="Task information" className="mt-6">
      <h3 className="border-b pb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Task information
      </h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="task-detail-status">Status</Label>
          <Select value={status} onValueChange={setStatus} disabled={!canEdit}>
            <SelectTrigger id="task-detail-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_STATUSES.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="task-detail-priority">Priority</Label>
          <Select value={priority} onValueChange={setPriority} disabled={!canEdit}>
            <SelectTrigger id="task-detail-priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_PRIORITIES.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="task-detail-tag">Tag</Label>
          {canEdit ? (
            <RecordTagSelect
              id="task-detail-tag"
              value={task.tag ?? ""}
              current={task.tag ?? undefined}
              onChange={(next) => void handleTagChange(next)}
              disabled={isSavingTag || Boolean(task.archivedAt)}
            />
          ) : (
            <Input id="task-detail-tag" value={task.tag || "-"} readOnly />
          )}
        </div>
        {canEdit ? (
          <div className="flex justify-end sm:col-span-2">
            <Button
              type="button"
              disabled={isSavingState || (status === task.status && priority === task.priority)}
              onClick={() => void handleSaveState()}
            >
              {isSavingState ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSavingState ? "Saving..." : "Save changes"}
            </Button>
          </div>
        ) : null}
      </div>

      {canEdit ? (
        <section
          className="mt-6 grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
          aria-label="Task schedule"
        >
          <TaskScheduleFields
            idPrefix="task-detail"
            value={schedule}
            onChange={setSchedule}
            disabled={isSavingSchedule || Boolean(task.archivedAt)}
          />
          {legacyReminder && schedule.reminder === NO_TASK_REMINDER ? (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Current reminder:{" "}
              {formatTaskReminder({ reminderAt: legacyReminder }, localTimeZone())}
            </p>
          ) : null}
          <div className="flex justify-end sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSavingSchedule || !scheduleChanged || Boolean(task.archivedAt)}
              onClick={() => void handleSaveSchedule()}
            >
              {isSavingSchedule ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSavingSchedule ? "Saving..." : "Save schedule"}
            </Button>
          </div>
        </section>
      ) : null}

      <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Task details">
        {details.map(([label, value]) => (
          <div key={label} className="space-y-2">
            <Label>{label}</Label>
            <Input value={value || "-"} readOnly />
          </div>
        ))}
        <div className="space-y-2 sm:col-span-2">
          <Label>Description</Label>
          <Textarea value={task.description || "-"} readOnly className="min-h-24 resize-y" />
        </div>
      </section>

      {canEdit ? (
        <form className="mt-8 space-y-3 rounded-lg border bg-muted/20 p-4" onSubmit={handleAddNote}>
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquarePlus className="h-4 w-4" /> Add note
            </h3>
            <p className="text-xs text-muted-foreground">
              Notes are saved with your name and the current time.
            </p>
          </div>
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={10_000}
            rows={4}
            placeholder="Add progress, context, or follow-up details."
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {note.length.toLocaleString()} / 10,000
            </span>
            <Button type="submit" disabled={isAddingNote || !note.trim()}>
              {isAddingNote ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isAddingNote ? "Adding..." : "Add note"}
            </Button>
          </div>
        </form>
      ) : null}

      <section className="mt-8 space-y-3" aria-labelledby="task-note-history-title">
        <div className="flex items-center justify-between gap-3">
          <h3 id="task-note-history-title" className="text-sm font-semibold">
            Note history
          </h3>
          {notes?.hasMore ? <Badge variant="secondary">Latest 100</Badge> : null}
        </div>
        {notes === undefined ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Loading notes...
          </p>
        ) : notes.entries.length ? (
          <div className="max-h-80 space-y-3 overflow-y-auto rounded-lg border p-3">
            {notes.entries.map((entry) => (
              <article key={entry.id} className="border-b pb-3 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{entry.authorName}</span>
                  <time dateTime={entry.createdAt}>{formatTimestamp(entry.createdAt)}</time>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm">{entry.body}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No notes have been added to this task.
          </p>
        )}
      </section>
    </section>
  );

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-[720px]">
        <SheetHeader>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
            Task <Badge variant="secondary">{task.type}</Badge>
          </div>
          <SheetTitle className="text-xl font-semibold">{task.title}</SheetTitle>
        </SheetHeader>

        {leadId ? <LeadCallStrip leadId={leadId} active={open} /> : null}

        {leadId ? (
          <LinkedLeadPanel
            leadId={leadId}
            active={open}
            onUnsavedChange={setLeadHasUnsavedChanges}
            afterActions={taskInformation}
            meetingAction={
              can("calendar", "edit")
                ? (lead) => (
                    <LeadMeetingAction
                      key={lead.id}
                      leadId={lead.id}
                      company={lead.company}
                      firstName={lead.firstName}
                      lastName={lead.lastName}
                      email={lead.email}
                    />
                  )
                : undefined
            }
            taskAction={
              can("tasks", "create") ? (lead) => <LeadTaskAction lead={lead} /> : undefined
            }
          />
        ) : (
          taskInformation
        )}
      </SheetContent>
    </Sheet>
  );
}

function scheduleOf(task: TaskListItem): TaskScheduleValue {
  return {
    dueDate: task.dueDate ?? "",
    dueTime: task.dueTime ?? "",
    reminder:
      task.reminderMinutesBefore === null ? NO_TASK_REMINDER : String(task.reminderMinutesBefore),
  };
}

function localTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Johannesburg";
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "Please try again.";
}

function formatTimestamp(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
