import { useEffect, useState, type FormEvent } from "react";
import { ClipboardPlus, Loader2 } from "lucide-react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { buildLeadTaskDefaults, type LeadTaskSource } from "@/features/tasks/application";
import { TASK_PRIORITIES, TASK_TYPES } from "@/features/tasks/domain/task";
import {
  emptyTaskSchedule,
  TaskScheduleFields,
  taskScheduleArgs,
  type TaskScheduleValue,
} from "@/features/tasks/ui/task-schedule-fields";

export function LeadTaskAction({ lead }: { lead: LeadTaskSource }) {
  const createTask = useMutation(api.tasks.createTask);
  const defaults = buildLeadTaskDefaults(lead);
  const noun = lead.linkedEntityType ?? "lead";
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaults.title);
  const [type, setType] = useState(defaults.type);
  const [priority, setPriority] = useState(defaults.priority);
  const [schedule, setSchedule] = useState<TaskScheduleValue>(() => emptyTaskSchedule(defaults.dueDate));
  const [description, setDescription] = useState(defaults.description);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const next = buildLeadTaskDefaults(lead);
    setTitle(next.title);
    setType(next.type);
    setPriority(next.priority);
    setSchedule(emptyTaskSchedule(next.dueDate));
    setDescription(next.description);
    setIsSaving(false);
    // Keyed on the lead's identity, not the object: live refreshes rebuild it and must not wipe typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id, open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      toast.error("Task title is required.");
      return;
    }

    setIsSaving(true);
    try {
      await createTask({
        title: title.trim(),
        description: description.trim() || undefined,
        type,
        status: defaults.status,
        priority,
        ...(() => {
          const args = taskScheduleArgs(schedule);
          return {
            dueDate: args.dueDate || undefined,
            dueTime: args.dueTime,
            reminderMinutesBefore: args.reminderMinutesBefore ?? undefined,
          };
        })(),
        contactName: defaults.contactName,
        linkedEntityType: defaults.linkedEntityType,
        linkedEntityId: defaults.linkedEntityId,
        linkedEntityLabel: defaults.linkedEntityLabel,
        isRecurring: false,
      });
      toast.success("Task created", {
        description: `The ${noun} follow-up is assigned to you and available in Tasks.`,
      });
      setOpen(false);
    } catch (error) {
      toast.error("Task not created", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="gap-2">
          <ClipboardPlus className="h-4 w-4" /> Create Task
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create task from {noun}</DialogTitle>
            <DialogDescription>
              The task is linked to {lead.company || lead.name} and will be assigned to you.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-5 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="lead-task-title">Title</Label>
              <Input
                id="lead-task-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={300}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-task-type">Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id="lead-task-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_TYPES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-task-priority">Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger id="lead-task-priority">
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
            <TaskScheduleFields idPrefix="lead-task" value={schedule} onChange={setSchedule} />
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="lead-task-description">Description</Label>
              <Textarea
                id="lead-task-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={4}
                maxLength={10_000}
                placeholder="Add any follow-up context."
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || !title.trim()}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSaving ? "Creating..." : "Create task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
