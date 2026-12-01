import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_TASK_REMINDER_MINUTES,
  TASK_REMINDER_PRESETS,
} from "../../../../convex/taskSchedule.lib";

export const NO_TASK_REMINDER = "none";

/** Due date, optional due time and reminder preset ("none" or minutes before, as a string). */
export type TaskScheduleValue = { dueDate: string; dueTime: string; reminder: string };

export function emptyTaskSchedule(dueDate = ""): TaskScheduleValue {
  return { dueDate, dueTime: "", reminder: NO_TASK_REMINDER };
}

/** createTask / updateTaskSchedule arguments; a reminder only applies with a due date and time. */
export function taskScheduleArgs(value: TaskScheduleValue) {
  const dueTime = value.dueDate ? value.dueTime : "";
  const reminderMinutesBefore =
    dueTime && value.reminder !== NO_TASK_REMINDER ? Number(value.reminder) : null;
  return { dueDate: value.dueDate, dueTime: dueTime || undefined, reminderMinutesBefore };
}

export function TaskScheduleFields({
  idPrefix,
  value,
  onChange,
  disabled,
}: {
  idPrefix: string;
  value: TaskScheduleValue;
  onChange: (next: TaskScheduleValue) => void;
  disabled?: boolean;
}) {
  const hasTime = Boolean(value.dueDate && value.dueTime);
  const setDueTime = (dueTime: string) =>
    onChange({
      ...value,
      dueTime,
      // A time gets the usual 5-minute reminder; clearing it clears the reminder.
      reminder: !dueTime
        ? NO_TASK_REMINDER
        : !value.dueTime && value.reminder === NO_TASK_REMINDER
          ? String(DEFAULT_TASK_REMINDER_MINUTES)
          : value.reminder,
    });

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-due-date`}>Due date</Label>
        <Input
          id={`${idPrefix}-due-date`}
          type="date"
          value={value.dueDate}
          disabled={disabled}
          onChange={(event) =>
            onChange(
              event.target.value
                ? { ...value, dueDate: event.target.value }
                : { dueDate: "", dueTime: "", reminder: NO_TASK_REMINDER },
            )
          }
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-due-time`}>Due time</Label>
        <Input
          id={`${idPrefix}-due-time`}
          type="time"
          value={value.dueTime}
          disabled={disabled || !value.dueDate}
          onChange={(event) => setDueTime(event.target.value)}
        />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${idPrefix}-reminder`}>Reminder</Label>
        <Select
          value={hasTime ? value.reminder : NO_TASK_REMINDER}
          onValueChange={(reminder) => onChange({ ...value, reminder })}
          disabled={disabled || !hasTime}
        >
          <SelectTrigger id={`${idPrefix}-reminder`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_TASK_REMINDER}>No reminder</SelectItem>
            {TASK_REMINDER_PRESETS.map((preset) => (
              <SelectItem key={preset.minutes} value={String(preset.minutes)}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!hasTime ? (
          <p className="text-xs text-muted-foreground">Add a due date and time to set a reminder.</p>
        ) : (
          <p className="text-xs text-muted-foreground">You get a pop-up in the CRM and an email.</p>
        )}
      </div>
    </>
  );
}
