import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CalendarClock, CheckCircle2, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type DayRow = { day: number; open: boolean; start: string; end: string };

function toTime(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function fromTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function errorMessage(error: unknown) {
  const data = (error as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return readableErrorMessage(error, "Please try again.");
}

/** Emails → Settings: booking-link readiness for the viewer, and the automatic booking email. */
export function BookingSettingsSection() {
  const settings = useQuery(api.bookingLinks.getBookingSettings, {});
  const save = useMutation(api.bookingLinks.saveBookingSettings);
  const [enabled, setEnabled] = useState(false);
  const [templateId, setTemplateId] = useState<string>("");
  const [team, setTeam] = useState<string[]>([]);
  // One row per weekday (0 = Sunday); closed days are switched off.
  const [week, setWeek] = useState<DayRow[]>(() => DAYS.map((_, day) => ({ day, open: false, start: "08:30", end: "15:30" })));
  const [meetingMinutes, setMeetingMinutes] = useState("30");
  const [noticeHours, setNoticeHours] = useState("12");
  const [horizonDays, setHorizonDays] = useState("30");
  const [bufferMinutes, setBufferMinutes] = useState("60");
  const [maxPerDay, setMaxPerDay] = useState("4");
  const [confirmationMessage, setConfirmationMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setEnabled(settings.enabled);
    setTemplateId(settings.templateId ?? "");
    setTeam(settings.teamUserIds);
    setWeek(
      DAYS.map((_, day) => {
        const hours = settings.rules.weekHours.find((entry) => entry.day === day);
        return hours
          ? { day, open: true, start: toTime(hours.startMinutes), end: toTime(hours.endMinutes) }
          : { day, open: false, start: "08:30", end: "15:30" };
      }),
    );
    setBufferMinutes(String(settings.rules.bufferMinutes));
    setMaxPerDay(String(settings.rules.maxPerDay));
    setConfirmationMessage(settings.confirmationMessage);
    setMeetingMinutes(String(settings.rules.meetingMinutes));
    setNoticeHours(String(settings.rules.minNoticeMinutes / 60));
    setHorizonDays(String(settings.rules.horizonDays));
  }, [settings]);

  if (!settings) return null;
  const canManage = settings.canManage;

  return (
    <Card className="p-6">
      <div className="flex items-center gap-2">
        <CalendarClock className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">Booking links</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Add the <code>{"{{booking_link}}"}</code> merge field to an email template. Each recipient gets a personal
        link where they pick an open time on your Google Calendar; booking creates a Google Meet with an invite and a
        scheduled demo.
      </p>
      <div className="mt-3 rounded-lg border p-3 text-sm">
        {settings.viewerMissing.length ? (
          <div className="flex gap-2 text-amber-800">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>To send booking links you still need: {settings.viewerMissing.join("; ")}.</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> You are ready to send booking links.
          </div>
        )}
      </div>

      <div className="mt-6 border-t pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-medium">Automatic booking email for Google Ads form leads</h3>
            <p className="text-sm text-muted-foreground">
              Each new form lead is given to the next ready team member in turn (leaving the bucket) and gets the chosen
              template from them, within about 10 minutes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="booking-automation" checked={enabled} onCheckedChange={setEnabled} disabled={!canManage} />
            <Label htmlFor="booking-automation">{enabled ? "On" : "Off"}</Label>
          </div>
        </div>
        {settings.lastRunError ? (
          <p className="mt-2 text-sm text-destructive">Last problem: {settings.lastRunError}</p>
        ) : settings.lastRunAt ? (
          <p className="mt-2 text-xs text-muted-foreground">Last sent {new Date(settings.lastRunAt).toLocaleString("en-ZA")}.</p>
        ) : null}

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Template (shared templates)</Label>
            <Select value={templateId} onValueChange={setTemplateId} disabled={!canManage}>
              <SelectTrigger><SelectValue placeholder="Choose a template" /></SelectTrigger>
              <SelectContent>
                {settings.templates.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}{template.hasBookingLink ? "" : " (no booking link)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!settings.templates.length ? (
              <p className="text-xs text-muted-foreground">Share a template that includes {"{{booking_link}}"} to use it here.</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label>Team (round-robin)</Label>
            <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-3">
              {settings.people.map((person) => (
                <label key={person.id} className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={team.includes(person.id)}
                    disabled={!canManage}
                    onCheckedChange={(checked) =>
                      setTeam((current) => checked === true ? [...current, person.id] : current.filter((id) => id !== person.id))
                    }
                  />
                  <span className="flex-1">
                    {person.name}{" "}
                    {person.missing.length ? (
                      <span className="block text-xs text-amber-700">Needs {person.missing.join("; ")}</span>
                    ) : (
                      <Badge variant="secondary" className="ml-1">Ready</Badge>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <h4 className="mt-5 text-sm font-medium">Times offered on booking links</h4>
        <p className="text-xs text-muted-foreground">Meetings must finish by the end time of each day.</p>
        <div className="mt-2 space-y-2">
          {week.map((row) => (
            <div key={row.day} className="flex flex-wrap items-center gap-3">
              <label className="flex w-20 items-center gap-2 text-sm">
                <Switch
                  checked={row.open}
                  disabled={!canManage}
                  onCheckedChange={(open) => setWeek((current) => current.map((item) => (item.day === row.day ? { ...item, open } : item)))}
                />
                {DAYS[row.day]}
              </label>
              {row.open ? (
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`${DAYS[row.day]} from`}
                    type="time"
                    className="w-32"
                    value={row.start}
                    disabled={!canManage}
                    onChange={(event) => setWeek((current) => current.map((item) => (item.day === row.day ? { ...item, start: event.target.value } : item)))}
                  />
                  <span className="text-sm text-muted-foreground">–</span>
                  <Input
                    aria-label={`${DAYS[row.day]} until`}
                    type="time"
                    className="w-32"
                    value={row.end}
                    disabled={!canManage}
                    onChange={(event) => setWeek((current) => current.map((item) => (item.day === row.day ? { ...item, end: event.target.value } : item)))}
                  />
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">Unavailable</span>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="space-y-1">
            <Label>Meeting</Label>
            <Select value={meetingMinutes} onValueChange={setMeetingMinutes} disabled={!canManage}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{["15", "30", "45", "60"].map((value) => <SelectItem key={value} value={value}>{value} min</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label htmlFor="booking-buffer">Gap between (min)</Label><Input id="booking-buffer" type="number" min={0} max={240} value={bufferMinutes} onChange={(event) => setBufferMinutes(event.target.value)} disabled={!canManage} /></div>
          <div className="space-y-1"><Label htmlFor="booking-max">Max per day</Label><Input id="booking-max" type="number" min={1} max={20} value={maxPerDay} onChange={(event) => setMaxPerDay(event.target.value)} disabled={!canManage} /></div>
          <div className="space-y-1"><Label htmlFor="booking-notice">Min notice (hours)</Label><Input id="booking-notice" type="number" min={0} value={noticeHours} onChange={(event) => setNoticeHours(event.target.value)} disabled={!canManage} /></div>
          <div className="space-y-1"><Label htmlFor="booking-horizon">Max days ahead</Label><Input id="booking-horizon" type="number" min={1} max={60} value={horizonDays} onChange={(event) => setHorizonDays(event.target.value)} disabled={!canManage} /></div>
        </div>
        <div className="mt-4 space-y-1">
          <Label htmlFor="booking-confirmation">Message shown after booking (also in the confirmation email and calendar invite)</Label>
          <Textarea
            id="booking-confirmation"
            rows={5}
            maxLength={1000}
            value={confirmationMessage}
            onChange={(event) => setConfirmationMessage(event.target.value)}
            disabled={!canManage}
          />
        </div>

        {canManage ? (
          <div className="mt-5 flex justify-end">
            <Button
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await save({
                    enabled,
                    templateId: (templateId || undefined) as Id<"crm_email_templates"> | undefined,
                    teamUserIds: team as Id<"users">[],
                    weekHours: week
                      .filter((row) => row.open)
                      .map((row) => ({ day: row.day, startMinutes: fromTime(row.start), endMinutes: fromTime(row.end) })),
                    meetingMinutes: Number(meetingMinutes),
                    minNoticeMinutes: Math.round(Number(noticeHours) * 60),
                    horizonDays: Number(horizonDays),
                    bufferMinutes: Number(bufferMinutes),
                    maxPerDay: Number(maxPerDay),
                    confirmationMessage,
                  });
                  toast.success("Booking settings saved");
                } catch (error) {
                  toast.error("Could not save booking settings", { description: errorMessage(error) });
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? "Saving…" : "Save booking settings"}
            </Button>
          </div>
        ) : (
          <p className="mt-4 text-xs text-muted-foreground">Only administrators and sales managers can change these settings.</p>
        )}
      </div>
    </Card>
  );
}
