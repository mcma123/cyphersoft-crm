import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { ActivityDailyLog, ActivityLogFormValues } from "@/features/activity/domain/activity";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { dateFromKey } from "./use-activity-page";

type DailyLogResult = {
  activityDate: string;
  today: string;
  timeZone: string;
  log: ActivityDailyLog | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityDate: string;
  onActivityDateChange: (value: string) => void;
  today: string;
  dailyLogResult: DailyLogResult | undefined;
  onSave: (values: ActivityLogFormValues) => Promise<unknown>;
};

const emptyCounts = { callsMade: "0", demosBooked: "0", demosGiven: "0" };

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value: string) {
  return dateFromKey(value).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "The activity log could not be saved.";
}

export function ActivityLogDialog({
  open,
  onOpenChange,
  activityDate,
  onActivityDateChange,
  today,
  dailyLogResult,
  onSave,
}: Props) {
  const [counts, setCounts] = useState(emptyCounts);
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const isLoading = open && dailyLogResult?.activityDate !== activityDate;
  const existingLog = dailyLogResult?.activityDate === activityDate ? dailyLogResult.log : null;

  useEffect(() => {
    if (!open || dailyLogResult?.activityDate !== activityDate) return;
    const log = dailyLogResult.log;
    setCounts(
      log
        ? {
            callsMade: String(log.callsMade),
            demosBooked: String(log.demosBooked),
            demosGiven: String(log.demosGiven),
          }
        : emptyCounts,
    );
    setNotes(log?.notes ?? "");
  }, [activityDate, dailyLogResult, open]);

  function selectDate(date: Date | undefined) {
    if (!date) return;
    setCounts(emptyCounts);
    setNotes("");
    onActivityDateChange(toDateKey(date));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      activityDate,
      callsMade: Number(counts.callsMade),
      demosBooked: Number(counts.demosBooked),
      demosGiven: Number(counts.demosGiven),
      notes,
    };
    const invalidCounter = [values.callsMade, values.demosBooked, values.demosGiven].some(
      (value) => !Number.isSafeInteger(value) || value < 0,
    );
    if (invalidCounter) {
      toast.error("Use non-negative whole numbers for activity counts.");
      return;
    }
    if (!values.callsMade && !notes.trim()) {
      toast.error("Add at least one activity count or a note before saving.");
      return;
    }

    setIsSaving(true);
    try {
      const wasUpdate = !!existingLog;
      await onSave(values);
      toast.success(wasUpdate ? "Activity updated" : "Activity logged", {
        description: `${formatDate(activityDate)} is now reflected on your dashboard.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Activity not saved", { description: friendlyError(error) });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existingLog ? "Update daily activity" : "Log daily activity"}</DialogTitle>
          <DialogDescription>
            Record your own calls and demos for one day. Saving the same date updates the existing
            log.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label>Date</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-start gap-2 font-normal"
                >
                  <CalendarDays className="h-4 w-4" />
                  {formatDate(activityDate)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={dateFromKey(activityDate)}
                  onSelect={selectDate}
                  disabled={{ after: dateFromKey(today) }}
                  defaultMonth={dateFromKey(activityDate)}
                  autoFocus
                />
              </PopoverContent>
            </Popover>
            <p className="text-xs text-muted-foreground">
              Future dates are unavailable. Workspace date: {today}.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <CountField
              id="activity-calls"
              label="Calls made"
              value={counts.callsMade}
              onChange={(value) => setCounts((current) => ({ ...current, callsMade: value }))}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Demos booked and completed are counted automatically when a demo is scheduled or
            marked completed.
          </p>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="activity-notes">Notes</Label>
              <span className="text-xs text-muted-foreground">
                {notes.length.toLocaleString()} / 10,000
              </span>
            </div>
            <Textarea
              id="activity-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={10_000}
              rows={7}
              placeholder="Add free-form notes about leads, follow-ups, blockers, or anything else from the day."
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading || isSaving}>
              {isLoading || isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSaving ? "Saving..." : existingLog ? "Update activity" : "Save activity"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CountField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </div>
  );
}
