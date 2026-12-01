// "Block time" on the Calendar: mark yourself, or the whole team, as unavailable. Blocked time shows
// on everyone's calendar and can't be booked (client booking links included). A whole-team block
// emails everyone; with a Google Meet link it is a team meeting that invites everyone.
import { useEffect, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { api } from "../../../../convex/_generated/api";

const TEAM_MEETING_DURATIONS = ["15", "30", "45", "60", "90"] as const;

function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function BlockTimeDialog({
  open,
  onOpenChange,
  initialDate,
  googleConnected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The day clicked in the month grid (YYYY-MM-DD); today when opened from the button. */
  initialDate: string | null;
  googleConnected: boolean;
}) {
  const createBlockedTime = useMutation(api.calendar.createBlockedTime);
  const createProviderMeeting = useAction(api.calendarIntegrations.createProviderMeeting);
  const [date, setDate] = useState(todayKey());
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [duration, setDuration] = useState("60");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState<"personal" | "team">("personal");
  const [teamMeeting, setTeamMeeting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDate(initialDate && initialDate >= todayKey() ? initialDate : todayKey());
    setAllDay(false);
    setStartTime("09:00");
    setEndTime("10:00");
    setDuration("60");
    setTitle("");
    setScope("personal");
    setTeamMeeting(false);
  }, [open, initialDate]);

  const meeting = scope === "team" && teamMeeting;
  const timesValid = allDay || meeting || (Boolean(startTime && endTime) && endTime > startTime);

  async function save() {
    setSaving(true);
    try {
      if (meeting) {
        await createProviderMeeting({
          provider: "google_meet",
          title: title.trim() || "Team meeting",
          date,
          time: startTime,
          durationMinutes: Number(duration),
          attendeeEmails: [],
          sendInvitations: true,
          requestKey: crypto.randomUUID(),
          wholeTeam: true,
        });
        toast.success("Team meeting booked", {
          description: "Everyone was invited with the Google Meet link, and the time is blocked for the whole team.",
        });
      } else {
        await createBlockedTime({
          date,
          allDay,
          startTime: allDay ? undefined : startTime,
          endTime: allDay ? undefined : endTime,
          title: title.trim() || undefined,
          scope,
        });
        toast.success(scope === "team" ? "Time blocked for the whole team" : "Time blocked", {
          description:
            scope === "team"
              ? "Everyone was emailed, and nobody can be booked then."
              : "You can't be booked then, including on your booking links.",
        });
      }
      onOpenChange(false);
    } catch (error) {
      toast.error("Time not blocked", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ban className="h-4 w-4 text-primary" /> Block time
          </DialogTitle>
          <DialogDescription>
            Blocked time shows on everyone&apos;s calendar and can&apos;t be booked, including on client
            booking links.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-1.5">
            <Label>Who is unavailable?</Label>
            <RadioGroup
              value={scope}
              onValueChange={(value) => setScope(value as "personal" | "team")}
              className="grid grid-cols-2 gap-2"
            >
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm">
                <RadioGroupItem value="personal" /> Just me
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm">
                <RadioGroupItem value="team" /> Whole team
              </label>
            </RadioGroup>
            {scope === "team" ? (
              <p className="text-xs text-muted-foreground">Everyone is emailed and blocked for this time.</p>
            ) : null}
          </div>

          {scope === "team" ? (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={teamMeeting}
                disabled={!googleConnected}
                onCheckedChange={(checked) => setTeamMeeting(checked === true)}
                className="mt-0.5"
              />
              <span>
                Add a Google Meet link (team meeting)
                <span className="block text-xs text-muted-foreground">
                  {googleConnected
                    ? "Invites everyone through Google Calendar with the link."
                    : "Connect Google Meet in Integrations to add a link."}
                </span>
              </span>
            </label>
          ) : null}

          <div className="grid gap-1.5">
            <Label htmlFor="block-title">{meeting ? "Meeting name" : "Reason"}</Label>
            <Input
              id="block-title"
              value={title}
              maxLength={120}
              placeholder={meeting ? "Team meeting" : "e.g. Out of office, Training, Dentist"}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="block-date">Date</Label>
            <Input id="block-date" type="date" min={todayKey()} value={date} onChange={(event) => setDate(event.target.value)} />
          </div>

          {!meeting ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={allDay} onCheckedChange={(checked) => setAllDay(checked === true)} /> All day
            </label>
          ) : null}

          {!allDay || meeting ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="block-start">From</Label>
                <Input id="block-start" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </div>
              {meeting ? (
                <div className="grid gap-1.5">
                  <Label htmlFor="block-duration">Length</Label>
                  <Select value={duration} onValueChange={setDuration}>
                    <SelectTrigger id="block-duration">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TEAM_MEETING_DURATIONS.map((value) => (
                        <SelectItem key={value} value={value}>
                          {value} minutes
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="grid gap-1.5">
                  <Label htmlFor="block-end">To</Label>
                  <Input id="block-end" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
                </div>
              )}
            </div>
          ) : null}
          {!timesValid ? <p className="text-xs text-destructive">The end time must be after the start time.</p> : null}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={saving || !date || !timesValid} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {meeting ? "Book team meeting" : "Block time"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
