// "Booking link for a time": a link to the booking page (/meet/<token>) for one day and time, e.g.
// 19 November 15:00-16:00. Opened from the Calendar header or by clicking a day. Three kinds:
//   one      - one person books one of the times, then the link closes
//   several  - several people book separate times in the window
//   group    - a group session: one Google Meet, and everyone who registers joins it
import { useEffect, useState } from "react";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { CalendarClock, Copy, Download, History, Loader2, MessageCircle, Tag, Trash2, Users } from "lucide-react";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  BOOKING_MEETING_DURATIONS,
  GROUP_SESSION_DURATIONS,
  MAX_GROUP_ATTENDEES,
  minutesFromTime,
  timeWindowStartTimes,
} from "../../../../convex/bookingSlots.lib";
import { localDateKey } from "../application";

type Kind = "one" | "several" | "group";
const KIND_KEY = "crm.timeBookingLink.kind";
const DEFAULT_GROUP_TITLE = "Support Your School information session";

const pad = (value: number) => String(value).padStart(2, "0");
const timeLabel = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

function dayLabel(date: string) {
  return new Intl.DateTimeFormat("en-ZA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

const meetUrl = (token: string) => (typeof window === "undefined" ? `/meet/${token}` : `${window.location.origin}/meet/${token}`);

function shareText(link: { date: string; start: number; end: number; title: string | null }, url: string) {
  return link.title
    ? `Join "${link.title}" on ${dayLabel(link.date)} at ${timeLabel(link.start)}. Register here: ${url}`
    : `Please book a meeting with me on ${dayLabel(link.date)} between ${timeLabel(link.start)} and ${timeLabel(link.end)}: ${url}`;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Booking link copied");
  } catch {
    toast.error("Could not copy. Select the link and copy it instead.");
  }
}

/** Default campaign tag for a session's registrants, e.g. "Info session 19 Nov". */
function defaultTag(title: string, date: string) {
  const base = title.trim() || "Session";
  const suffix = ` ${dayLabel(date).replace(/^\w+,?\s*/, "")}`;
  return `${base.slice(0, 80 - suffix.length)}${suffix}`;
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Downloads everyone registered for a group session as a CSV (opens in Excel). */
function useExportRegistrations() {
  const convex = useConvex();
  const [exporting, setExporting] = useState<string | null>(null);
  async function exportCsv(timeLinkId: Id<"crm_time_booking_links">) {
    setExporting(timeLinkId);
    try {
      const session = await convex.query(api.bookingLinks.getGroupSessionRegistrations, { timeLinkId });
      const origin = window.location.origin;
      const header = ["Registered", "Name", "School / organisation", "Email", "Phone", "Lead status", "Lead tag", "Lead link"];
      const rows = session.registrations.map((row) =>
        [
          new Date(row.registeredAt).toLocaleString("en-ZA"),
          row.name,
          row.company,
          row.email,
          row.phone,
          row.leadStatus,
          row.leadTag,
          row.leadId ? `${origin}/leads?lead=${row.leadId}` : "",
        ]
          .map(csvCell)
          .join(","),
      );
      // The byte-order mark makes Excel read names with accents correctly.
      const blob = new Blob([`\uFEFF${[header.join(","), ...rows].join("\n")}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      const slug = session.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "session";
      anchor.download = `${slug}-${session.date}-registrations.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      if (!session.registrations.length) toast.info("Nobody has registered yet; the file only has the headings.");
    } catch (error) {
      toast.error("Could not export the registrations", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setExporting(null);
    }
  }
  return { exportCsv, exporting };
}

function savedKind(): Kind {
  try {
    const value = window.localStorage.getItem(KIND_KEY);
    return value === "several" || value === "group" ? value : "one";
  } catch {
    return "one";
  }
}

export function TimeBookingLinkDialog({
  open,
  onOpenChange,
  initialDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The day clicked in the month grid (YYYY-MM-DD); today when opened from the button. */
  initialDate: string | null;
}) {
  const personal = useQuery(api.bookingLinks.getMyPersonalBookingLink);
  const links = useQuery(api.bookingLinks.listMyTimeBookingLinks, open ? {} : "skip");
  const createLink = useAction(api.bookingLinkActions.createTimeBookingLink);
  const deleteLink = useMutation(api.bookingLinks.deleteTimeBookingLink);
  const pastSessions = useQuery(api.bookingLinks.listMyPastGroupSessions, open ? {} : "skip");
  const setSessionTag = useMutation(api.bookingLinks.setGroupSessionTag);

  async function editTag(id: Id<"crm_time_booking_links">, current: string | null, title: string | null, date: string) {
    const value = window.prompt(
      "Tag the registrants' leads as (leave empty for no tag). People already registered get it too, unless their lead has another tag.",
      current ?? defaultTag(title ?? "", date),
    );
    if (value === null) return;
    try {
      const result = await setSessionTag({ id, tag: value });
      toast.success(
        result.tag
          ? `Tag set to "${result.tag}"${result.tagged ? `; ${result.tagged} lead${result.tagged === 1 ? "" : "s"} tagged` : ""}.`
          : "Tag removed for new registrations.",
      );
    } catch (error) {
      toast.error("Could not set the tag", { description: readableErrorMessage(error, "Please try again.") });
    }
  }
  const { exportCsv, exporting } = useExportRegistrations();
  const today = localDateKey(new Date());
  const [kind, setKind] = useState<Kind>("one");
  const [date, setDate] = useState(today);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [meetingMinutes, setMeetingMinutes] = useState("60");
  const [title, setTitle] = useState(DEFAULT_GROUP_TITLE);
  const [maxAttendees, setMaxAttendees] = useState("");
  // Follows the title and date until the user types their own tag.
  const [tag, setTag] = useState("");
  const [tagEdited, setTagEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{
    token: string;
    date: string;
    start: number;
    end: number;
    title: string | null;
    missing: string[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setKind(savedKind());
    setDate(initialDate && initialDate >= today ? initialDate : today);
    setStartTime("09:00");
    setEndTime("10:00");
    setMeetingMinutes(String(personal?.meetingMinutes ?? 60));
    setTitle(DEFAULT_GROUP_TITLE);
    setMaxAttendees("");
    setTag("");
    setTagEdited(false);
    setCreated(null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialDate]);

  const chooseKind = (next: Kind) => {
    setKind(next);
    // Group sessions also allow 90 minutes; the others stop at 60.
    if (next !== "group" && Number(meetingMinutes) > 60) setMeetingMinutes("60");
    try {
      window.localStorage.setItem(KIND_KEY, next);
    } catch {
      // Remembering the choice is only a convenience.
    }
  };

  const group = kind === "group";
  const tagValue = tagEdited ? tag : defaultTag(title, date);
  const start = minutesFromTime(startTime);
  const length = Number(meetingMinutes);
  // A group session is one meeting: it ends at its start plus its length.
  const end = group ? (start === null ? null : start + length) : minutesFromTime(endTime);
  const offered =
    !group && start !== null && end !== null && end > start
      ? timeWindowStartTimes({ startMinutes: start, endMinutes: end, meetingMinutes: length })
      : [];
  const max = maxAttendees.trim() ? Number(maxAttendees) : undefined;
  const problem =
    !date || date < today
      ? "Choose today or a later date."
      : start === null || end === null
        ? "Choose a start and end time."
        : end > 24 * 60
          ? "The session must end before midnight."
          : group
            ? !title.trim()
              ? "Give the session a title."
              : max !== undefined && (!Number.isInteger(max) || max < 1 || max > MAX_GROUP_ATTENDEES)
                ? `Max attendees must be a whole number from 1 to ${MAX_GROUP_ATTENDEES}.`
                : tagValue.trim().length > 80
                  ? "Keep the tag under 80 characters."
                  : null
            : end <= start
              ? "The start time must be before the end time."
              : !offered.length
                ? `The window is shorter than one ${length}-minute meeting.`
                : null;

  async function generate() {
    if (problem || start === null || end === null) return;
    setSaving(true);
    try {
      const result = await createLink({
        date,
        startTime,
        endTime: timeLabel(end),
        meetingMinutes: length,
        singleUse: kind === "one",
        ...(group
          ? { group: true, title: title.trim(), ...(max ? { maxAttendees: max } : {}), ...(tagValue.trim() ? { tag: tagValue.trim() } : {}) }
          : {}),
      });
      setCreated({ token: result.token, date, start, end, title: group ? title.trim() : null, missing: result.missing });
      toast.success(group ? "Group session created" : "Booking link created");
    } catch (error) {
      toast.error("Could not create the booking link", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setSaving(false);
    }
  }

  async function turnOff(id: Id<"crm_time_booking_links">, isGroup: boolean) {
    const message = isGroup
      ? "Turn this link off? Nobody new can register. People already registered keep their Google Meet link, and the meeting stays in your calendar."
      : "Turn this link off? Anyone who opens it will no longer be able to book. Meetings already booked stay booked.";
    if (!window.confirm(message)) return;
    try {
      await deleteLink({ id });
      toast.success("Booking link turned off");
    } catch (error) {
      toast.error("Could not turn the link off", { description: readableErrorMessage(error, "Please try again.") });
    }
  }

  if (personal && !personal.canHaveLink) return null;
  const durations = group ? GROUP_SESSION_DURATIONS : BOOKING_MEETING_DURATIONS;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Booking link for a specific time</DialogTitle>
          <DialogDescription>
            People who open this link only see the date and time you choose here. Each person enters their
            details and becomes a lead (or is matched to their existing one).
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-3">
            <div className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              {created.title ? (
                <>
                  <strong>{created.title}</strong> on <strong>{dayLabel(created.date)}</strong>,{" "}
                  {timeLabel(created.start)}–{timeLabel(created.end)}. The Google Meet is in your calendar, and everyone who
                  registers gets the link by email.
                </>
              ) : (
                <>
                  Bookable on <strong>{dayLabel(created.date)}</strong> between <strong>{timeLabel(created.start)}</strong> and{" "}
                  <strong>{timeLabel(created.end)}</strong>.
                </>
              )}
            </div>
            {created.missing.length ? (
              <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">Still needed: {created.missing.join("; ")}.</div>
            ) : null}
            <Input readOnly value={meetUrl(created.token)} onFocus={(event) => event.currentTarget.select()} aria-label="Booking link" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" className="gap-1.5" onClick={() => void copy(meetUrl(created.token))}>
                <Copy className="h-3.5 w-3.5" /> Copy link
              </Button>
              <Button asChild type="button" size="sm" variant="outline" className="gap-1.5">
                <a href={`https://wa.me/?text=${encodeURIComponent(shareText(created, meetUrl(created.token)))}`} target="_blank" rel="noreferrer">
                  <MessageCircle className="h-3.5 w-3.5" /> Share on WhatsApp
                </a>
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCreated(null)}>
                Make another
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Who can book</Label>
              <RadioGroup value={kind} onValueChange={(value) => chooseKind(value as Kind)} className="gap-2">
                {(
                  [
                    ["one", "One person", "One person books one of the times, then the link closes."],
                    ["several", "Several people, separate meetings", "Each person books their own time in the window."],
                    ["group", "Group session", "One Google Meet; everyone who registers joins the same meeting (webinars, campaigns)."],
                  ] as const
                ).map(([value, label, hint]) => (
                  <label key={value} className="flex items-start gap-2 text-sm">
                    <RadioGroupItem value={value} className="mt-0.5" />
                    <span>
                      {label}
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </div>

            {group ? (
              <div className="space-y-1.5">
                <Label htmlFor="time-link-title">Session title</Label>
                <Input id="time-link-title" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} />
              </div>
            ) : null}
            {group ? (
              <div className="space-y-1.5">
                <Label htmlFor="time-link-tag">Tag registrants&apos; leads as</Label>
                <Input
                  id="time-link-tag"
                  maxLength={80}
                  placeholder="No tag"
                  value={tagValue}
                  onChange={(event) => {
                    setTagEdited(true);
                    setTag(event.target.value);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  Added to the Tag list, so you can filter Leads by it. Leads that already have a different tag keep theirs.
                </p>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="time-link-date">Date</Label>
                <Input id="time-link-date" type="date" min={today} value={date} onChange={(event) => setDate(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="time-link-start">{group ? "Starts" : "From"}</Label>
                <Input id="time-link-start" type="time" step={900} value={startTime} onChange={(event) => setStartTime(event.target.value)} />
              </div>
              {group ? null : (
                <div className="space-y-1.5">
                  <Label htmlFor="time-link-end">Until</Label>
                  <Input id="time-link-end" type="time" step={900} value={endTime} onChange={(event) => setEndTime(event.target.value)} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>{group ? "Length" : "Meeting length"}</Label>
                <Select value={meetingMinutes} onValueChange={setMeetingMinutes}>
                  <SelectTrigger aria-label="Meeting length">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {durations.map((minutes) => (
                      <SelectItem key={minutes} value={String(minutes)}>
                        {minutes} min
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {group ? (
                <div className="space-y-1.5">
                  <Label htmlFor="time-link-max">Max attendees</Label>
                  <Input
                    id="time-link-max"
                    type="number"
                    min={1}
                    max={MAX_GROUP_ATTENDEES}
                    placeholder="No limit"
                    value={maxAttendees}
                    onChange={(event) => setMaxAttendees(event.target.value)}
                  />
                </div>
              ) : null}
            </div>

            {problem ? (
              <p className="text-xs text-destructive">{problem}</p>
            ) : group && start !== null && end !== null ? (
              <p className="text-xs text-muted-foreground">
                One Google Meet on {dayLabel(date)}, {timeLabel(start)}–{timeLabel(end)}, is added to your calendar now.
                Everyone who registers is added to it (they can't see each other) and gets the link by email, with reminders.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                They can choose: {offered.join(", ")} on {dayLabel(date)} (times already busy on your calendar are hidden).
              </p>
            )}
          </div>
        )}

        {links && links.length ? (
          <div className="space-y-2 border-t pt-3">
            <div className="text-xs font-medium text-muted-foreground">Your links for specific times</div>
            <ul className="space-y-1.5">
              {links.map((link) => {
                const status = link.group
                  ? `${link.bookedCount} registered${link.maxAttendees ? ` of ${link.maxAttendees}` : ""}`
                  : link.singleUse && link.bookedCount > 0
                    ? "Booked"
                    : link.bookedCount
                      ? `${link.bookedCount} booked`
                      : link.singleUse
                        ? "Not booked yet"
                        : "Open to several bookings";
                return (
                  <li key={link.id} className="rounded-md border px-2.5 py-1.5 text-sm">
                    <div className="flex items-center gap-2">
                      {link.group ? (
                        <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          {link.title ? `${link.title} · ` : ""}
                          {dayLabel(link.date)} · {timeLabel(link.startMinutes)}–{timeLabel(link.endMinutes)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {status}
                          {link.tag ? ` · Tag: ${link.tag}` : ""}
                        </div>
                      </div>
                      {link.group ? (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label="Set the leads' tag"
                          title="Set the leads' tag"
                          onClick={() => void editTag(link.id, link.tag, link.title, link.date)}
                        >
                          <Tag className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                      {link.group ? (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          aria-label="Export registrations (CSV)"
                          title="Export registrations (CSV)"
                          disabled={exporting === link.id}
                          onClick={() => void exportCsv(link.id)}
                        >
                          {exporting === link.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        </Button>
                      ) : null}
                      <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Copy link" onClick={() => void copy(meetUrl(link.token))}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label="Turn link off"
                        onClick={() => void turnOff(link.id, link.group)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {link.group && link.attendees.length ? (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-muted-foreground">Who registered</summary>
                        <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
                          {link.attendees.map((person) => (
                            <li key={person.email} className="truncate">
                              {person.leadId ? (
                                <a className="underline-offset-2 hover:underline" href={`/leads?lead=${person.leadId}`}>
                                  {person.name}
                                </a>
                              ) : (
                                person.name
                              )}
                              {person.company ? ` · ${person.company}` : ""} · {person.email}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {pastSessions && pastSessions.length ? (
          <details className="border-t pt-3">
            <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <History className="h-3.5 w-3.5" /> Past sessions ({pastSessions.length})
            </summary>
            <ul className="mt-2 space-y-1.5">
              {pastSessions.map((session) => (
                <li key={session.id} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm">
                  <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">
                      {session.title} · {dayLabel(session.date)} · {timeLabel(session.startMinutes)}–{timeLabel(session.endMinutes)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {session.registeredCount} registered
                      {session.turnedOff ? " · turned off" : ""}
                      {session.tag ? ` · Tag: ${session.tag}` : ""}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    disabled={exporting === session.id}
                    onClick={() => void exportCsv(session.id)}
                  >
                    {exporting === session.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    CSV
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            Close
          </Button>
          {created ? null : (
            <Button type="button" className="gap-1.5" disabled={Boolean(problem) || saving} onClick={() => void generate()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {group ? "Create session and link" : "Generate booking link"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
