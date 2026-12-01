import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  buildFollowUpTaskTitle,
  defaultFollowUpDueDate,
} from "@/features/tasks/application/follow-up-task-defaults";
import {
  emptyTaskSchedule,
  TaskScheduleFields,
  taskScheduleArgs,
  type TaskScheduleValue,
} from "@/features/tasks/ui/task-schedule-fields";

export type FollowUpSourceTask = {
  id: string;
  title: string;
  linkedEntityLabel: string;
};

type Props = {
  sourceTasks: FollowUpSourceTask[];
  onClose: () => void;
  onCreate: (
    sourceTaskIds: string[],
    dueDate: string,
    title?: string,
    schedule?: { dueTime?: string; reminderMinutesBefore?: number | null },
  ) => Promise<{ created: number; skipped: number }>;
};

export function FollowUpTaskDialog({ sourceTasks, onClose, onCreate }: Props) {
  const open = sourceTasks.length > 0;
  const single = sourceTasks.length === 1 ? sourceTasks[0] : null;
  const [title, setTitle] = useState("");
  const [schedule, setSchedule] = useState<TaskScheduleValue>(() => emptyTaskSchedule(defaultFollowUpDueDate()));
  const dueDate = schedule.dueDate;
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(single ? buildFollowUpTaskTitle(single.title) : "");
    setSchedule(emptyTaskSchedule(defaultFollowUpDueDate()));
    setIsCreating(false);
    // Reset only when a new set of completed tasks is offered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTasks]);

  async function handleCreate() {
    if (!dueDate) {
      toast.error("Choose a due date for the follow-up.");
      return;
    }
    if (single && !title.trim()) {
      toast.error("Enter a title for the follow-up task.");
      return;
    }

    setIsCreating(true);
    try {
      const args = taskScheduleArgs(schedule);
      const result = await onCreate(
        sourceTasks.map((task) => task.id),
        args.dueDate,
        single ? title.trim() : undefined,
        { dueTime: args.dueTime, reminderMinutesBefore: args.reminderMinutesBefore },
      );
      toast.success(
        `${result.created} follow-up task${result.created === 1 ? "" : "s"} created`,
        result.skipped
          ? {
              description: `${result.skipped} skipped because an open follow-up already exists.`,
            }
          : undefined,
      );
      onClose();
    } catch (error) {
      toast.error("Follow-up not created", {
        description: error instanceof Error ? error.message : "Failed to create follow-up tasks.",
      });
      setIsCreating(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isCreating) onClose();
      }}
    >
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Would you like to add a follow-up task?</DialogTitle>
          <DialogDescription>
            {single
              ? `The task is done and archived. Schedule the next step for ${single.linkedEntityLabel}.`
              : `Create one follow-up for each of the ${sourceTasks.length} completed tasks, linked to the same records and owners.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {single ? (
            <div className="space-y-2">
              <Label htmlFor="follow-up-title">Title</Label>
              <Input
                id="follow-up-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <TaskScheduleFields idPrefix="follow-up" value={schedule} onChange={setSchedule} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={isCreating} onClick={onClose}>
            No, thanks
          </Button>
          <Button disabled={isCreating} onClick={() => void handleCreate()}>
            {isCreating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {single ? "Create follow-up" : `Create ${sourceTasks.length} follow-ups`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
