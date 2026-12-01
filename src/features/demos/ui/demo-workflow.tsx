import { useEffect, useState } from "react";
import { RecordLink } from "@/components/record-link";
import { ScheduleConflictNotice, useScheduleConflicts } from "./schedule-conflicts";
import { CalendarClock, CheckCircle2, Loader2, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEMO_OUTCOMES } from "@/features/demos/domain/demo";

export type UpcomingDemo = {
  id: string;
  organizationName: string;
  scheduledDate: string;
  scheduledTime: string;
  type: string;
  productLabel: string;
  salespersonName: string;
  attendeeLabels: string[];
  status: string;
};

/** Local YYYY-MM-DD for date inputs (the server enforces the workspace-time-zone rule). */
export function todayDateKey() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isUpcomingDemo(demo: Pick<UpcomingDemo, "status">) {
  return demo.status === "Scheduled" || demo.status === "Rescheduled";
}

// Upcoming tab: booked demos in date order, each with Change date and Demo completed.
export function UpcomingDemosList({
  demos,
  canEdit,
  selectionMode,
  selectedIds,
  onToggle,
  onOpen,
  onChangeDate,
  onComplete,
  onAddPeople,
}: {
  demos: UpcomingDemo[];
  canEdit: boolean;
  selectionMode: boolean;
  selectedIds: Set<string>;
  onToggle: (demoId: string) => void;
  onOpen: (demoId: string) => void;
  onChangeDate: (demo: UpcomingDemo) => void;
  onComplete: (demo: UpcomingDemo) => void;
  /** Opens the demo's Add people (same dialog as the details sheet). */
  onAddPeople?: (demoId: string) => void;
}) {
  const upcoming = demos
    .filter(isUpcomingDemo)
    .sort(
      (left, right) =>
        left.scheduledDate.localeCompare(right.scheduledDate) ||
        left.scheduledTime.localeCompare(right.scheduledTime),
    );
  const today = todayDateKey();
  return (
    <Card className="divide-y divide-border">
      {upcoming.length ? (
        upcoming.map((demo) => {
          const overdue = demo.scheduledDate < today;
          return (
            <div key={demo.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {selectionMode ? (
                <Checkbox
                  checked={selectedIds.has(demo.id)}
                  onCheckedChange={() => onToggle(demo.id)}
                  aria-label={`Select ${demo.organizationName}`}
                />
              ) : null}
              <RecordLink
                kind="demo"
                id={demo.id}
                className="flex min-w-0 flex-1 items-center gap-3 text-left hover:no-underline focus-visible:no-underline"
                onOpen={() => (selectionMode ? onToggle(demo.id) : onOpen(demo.id))}
              >
                <div
                  className={`flex h-11 w-12 shrink-0 flex-col items-center justify-center rounded text-primary ${overdue ? "bg-amber-100 text-amber-800" : "bg-primary/10"}`}
                >
                  <span className="text-sm font-semibold leading-none">{demo.scheduledDate.slice(8, 10)}</span>
                  <span className="text-[10px] uppercase">
                    {new Date(`${demo.scheduledDate}T00:00:00`).toLocaleString("en-ZA", { month: "short" })}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium hover:underline">{demo.organizationName}</div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {demo.scheduledTime} · {demo.type} · {demo.productLabel} · {demo.salespersonName}
                  </div>
                </div>
                {overdue ? (
                  <Badge variant="outline" className="border-amber-300 text-[10px] text-amber-800">
                    Date passed
                  </Badge>
                ) : null}
                {demo.status === "Rescheduled" ? (
                  <Badge variant="secondary" className="text-[10px]">
                    Moved
                  </Badge>
                ) : null}
              </RecordLink>
              {canEdit && !selectionMode ? (
                <div className="flex flex-wrap gap-2">
                  {onAddPeople ? (
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onAddPeople(demo.id)}>
                      <UserPlus className="h-3.5 w-3.5" /> Add people
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onChangeDate(demo)}>
                    <CalendarClock className="h-3.5 w-3.5" /> Change date
                  </Button>
                  <Button size="sm" className="gap-1.5" onClick={() => onComplete(demo)}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Demo completed
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })
      ) : (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">
          No upcoming demos. Schedule one, or log a completed demo that already happened.
        </div>
      )}
    </Card>
  );
}

// "Demo completed" for one or many demos: outcome plus the day it happened (backdating allowed).
export function DemoCompleteDialog({
  open,
  count,
  defaultDate,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  count: number;
  defaultDate: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: { outcome: string; completedDate: string }) => Promise<void>;
}) {
  const today = todayDateKey();
  const [outcome, setOutcome] = useState("");
  const [completedDate, setCompletedDate] = useState(defaultDate);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setOutcome("");
    setCompletedDate(defaultDate > today ? today : defaultDate);
  }, [open, defaultDate, today]);

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{count === 1 ? "Demo completed" : `Mark ${count} demos completed`}</DialogTitle>
          <DialogDescription>
            Counts in Demos completed on the date the demo took place and moves the deal to 20%. Pick
            an earlier date to backdate it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="demo-complete-date">Date the demo took place</Label>
            <Input
              id="demo-complete-date"
              type="date"
              max={today}
              value={completedDate}
              onChange={(event) => setCompletedDate(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Outcome</Label>
            <Select value={outcome} onValueChange={setOutcome}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="How did the demo go?" />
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
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={saving || !outcome || !completedDate || completedDate > today}
            onClick={() => {
              setSaving(true);
              void onSubmit({ outcome, completedDate }).finally(() => setSaving(false));
            }}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Mark completed
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// "Change date" when the organization moves a booked demo (the server re-books its online meeting). Warns
// when the salesperson already has a demo or meeting at the new time.
export function DemoChangeDateDialog({
  demo,
  onOpenChange,
  onSubmit,
}: {
  demo: UpcomingDemo | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (demoId: string, scheduledDate: string, scheduledTime: string) => Promise<void>;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!demo) return;
    setDate(demo.scheduledDate);
    setTime(demo.scheduledTime);
  }, [demo]);
  const moved = Boolean(demo && (date !== demo.scheduledDate || time !== demo.scheduledTime));
  const { conflicts, checking } = useScheduleConflicts(demo?.id, date, time, moved);

  return (
    <Dialog open={!!demo} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change demo date · {demo?.organizationName}</DialogTitle>
          <DialogDescription>
            Move the demo to the new date and time. The calendar updates, an online meeting is
            booked for the new time, and the lead and everyone on the demo are emailed.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="demo-new-date">New date</Label>
            <Input id="demo-new-date" type="date" min={todayDateKey()} value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="demo-new-time">New time</Label>
            <Input id="demo-new-time" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </div>
        </div>
        <ScheduleConflictNotice conflicts={conflicts} />
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={conflicts.length ? "destructive" : "default"}
            disabled={saving || checking || !demo || !date || !time}
            onClick={() => {
              if (!demo) return;
              setSaving(true);
              void onSubmit(demo.id, date, time).finally(() => setSaving(false));
            }}
          >
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {conflicts.length ? "Move anyway" : "Save new date"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
