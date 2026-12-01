// "Change date & time" for a meeting (calendarIntegrations.rescheduleMeeting). Google Meet meetings
// and meetings copied to Google Calendar move there too, and Google emails the guests the new time;
// Zoom meetings move in Zoom and guests get an email. Demos move through Demos > Change date.
import { useEffect, useState } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { readableErrorMessage } from "@/lib/archive-error-toast";

const DURATIONS = ["15", "30", "45", "60", "90"] as const;

export type RescheduleMeetingTarget = {
  id: string;
  title: string;
  /** Workspace wall time, YYYY-MM-DDTHH:mm. */
  startAt: string;
  durationMinutes: number | null;
  conferenceProvider: "google_meet" | "zoom" | null;
  onGoogleCalendar?: boolean;
  attendeeEmails: string[];
  attendeeUserIds: string[];
};

function nearestDuration(minutes: number | null) {
  const value = String(minutes ?? 60);
  return (DURATIONS as readonly string[]).includes(value) ? value : "60";
}

export function RescheduleMeetingDialog({
  meeting,
  onOpenChange,
  onSubmit,
}: {
  meeting: RescheduleMeetingTarget | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: {
    calendarEventId: string;
    date: string;
    time: string;
    durationMinutes: number;
  }) => Promise<{ guestsNotified: boolean; emailFailures: number }>;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState("60");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!meeting) return;
    setDate(meeting.startAt.slice(0, 10));
    setTime(meeting.startAt.slice(11, 16));
    setDuration(nearestDuration(meeting.durationMinutes));
  }, [meeting]);

  const hasGuests = Boolean(meeting && (meeting.attendeeEmails.length || meeting.attendeeUserIds.length));
  const where = meeting?.conferenceProvider === "zoom"
    ? "Zoom"
    : meeting?.onGoogleCalendar
      ? "Google Calendar"
      : null;
  const unchanged =
    meeting !== null &&
    date === meeting.startAt.slice(0, 10) &&
    time === meeting.startAt.slice(11, 16) &&
    duration === nearestDuration(meeting.durationMinutes);

  return (
    <Dialog open={meeting !== null} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-primary" />
            Change date &amp; time
          </DialogTitle>
          <DialogDescription>{meeting?.title}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="reschedule-date">Date</Label>
            <Input id="reschedule-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reschedule-time">Start time</Label>
            <Input
              id="reschedule-time"
              type="time"
              step={300}
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Duration</Label>
            <Select value={duration} onValueChange={setDuration}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DURATIONS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value} minutes
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {where
              ? `The meeting also moves in ${where}${hasGuests ? " and the guests are told the new time" : ""}.`
              : "The meeting moves on the CRM calendar."}
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={saving || !meeting || !date || !time || unchanged}
            onClick={async () => {
              if (!meeting) return;
              setSaving(true);
              try {
                const result = await onSubmit({
                  calendarEventId: meeting.id,
                  date,
                  time,
                  durationMinutes: Number(duration),
                });
                toast.success("Meeting moved", {
                  description: result.emailFailures
                    ? `${result.emailFailures} guest email(s) could not be sent.`
                    : result.guestsNotified
                      ? "Guests were sent the new time."
                      : undefined,
                });
                onOpenChange(false);
              } catch (error) {
                toast.error("Could not move the meeting", { description: readableErrorMessage(error, "Please try again.") });
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save new time
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
