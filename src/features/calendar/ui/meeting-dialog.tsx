import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Mail, MapPin, Phone, Plus, Search, UserPlus, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { defaultMeetingStart } from "../application/meeting-slot-defaults";
import type { CreateMeetingValues, MeetingLocation } from "./use-calendar-page";

type AttendeeResult = {
  id: string;
  userId: string | null;
  kind: "user" | "contact" | "lead";
  label: string;
  detail: string;
  email: string | null;
};

export type MeetingDialogAttendee = {
  key: string;
  userId: string | null;
  kind: "user" | "contact" | "lead" | "email";
  label: string;
  email: string | null;
};

type Props = {
  googleConnected: boolean;
  zoomConnected: boolean;
  googleAccountEmail: string | null;
  zoomAccountEmail: string | null;
  attendeeSearch: string;
  attendeeResults: AttendeeResult[];
  onAttendeeSearchChange: (value: string) => void;
  onSubmit: (values: CreateMeetingValues) => Promise<unknown>;
  /** The button that opens the dialog; `null` renders no button (open it with `open`). */
  trigger?: ReactElement | null;
  initialTitle?: string;
  initialAttendeeLabel?: string;
  initialAttendees?: MeetingDialogAttendee[];
  /** Controlled open state, e.g. when the Calendar opens it from a clicked day. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Day to start on (YYYY-MM-DD); a future day starts at 09:00, otherwise the next free slot today. */
  initialDate?: string | null;
  /** When given, shows "Block this time instead" (closes this form; the caller opens Block time). */
  onBlockTimeInstead?: () => void;
  /** Shows "Send a booking link instead": a link that only offers a time on this day. */
  onBookingLinkInstead?: () => void;
};

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function normalizedEmail(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function MeetingTypeCard({
  children,
  disabled,
  selected,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={
        selected
          ? "rounded-lg border-2 border-primary bg-primary/5 p-3 text-left"
          : "rounded-lg border p-3 text-left hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
      }
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function MeetingDialog({
  googleConnected,
  zoomConnected,
  googleAccountEmail,
  zoomAccountEmail,
  attendeeSearch,
  attendeeResults,
  onAttendeeSearchChange,
  onSubmit,
  trigger,
  initialTitle = "",
  initialAttendeeLabel = "",
  initialAttendees = [],
  open: controlledOpen,
  onOpenChange,
  initialDate = null,
  onBlockTimeInstead,
  onBookingLinkInstead,
}: Props) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const [submitting, setSubmitting] = useState(false);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(initialTitle);
  const [date, setDate] = useState(() => defaultMeetingStart(initialDate, new Date()).date);
  const [time, setTime] = useState(() => defaultMeetingStart(initialDate, new Date()).time);
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [meetingTypeTouched, setMeetingTypeTouched] = useState(false);
  const [location, setLocation] = useState<MeetingLocation>("Unspecified");
  const [selectedAttendees, setSelectedAttendees] =
    useState<MeetingDialogAttendee[]>(initialAttendees);
  const [attendeeLabel, setAttendeeLabel] = useState(initialAttendeeLabel);
  const [notes, setNotes] = useState("");
  const [sendInvitations, setSendInvitations] = useState(true);

  const providerUnavailable =
    (location === "google_meet" && !googleConnected) || (location === "zoom" && !zoomConnected);
  const isVideoMeeting = location === "google_meet" || location === "zoom";
  const providerAccountEmail = normalizedEmail(
    location === "google_meet" ? googleAccountEmail : location === "zoom" ? zoomAccountEmail : null,
  );
  const isProviderAccountEmail = (email: string | null) =>
    Boolean(email && providerAccountEmail && normalizedEmail(email) === providerAccountEmail);
  const deliverableAttendees = selectedAttendees.filter(
    (attendee) => !isProviderAccountEmail(attendee.email),
  );
  const hasOrganizerAddressSelected = selectedAttendees.some((attendee) =>
    isProviderAccountEmail(attendee.email),
  );
  const hasEmailAttendee = deliverableAttendees.some((attendee) => attendee.email);
  const suggestions = useMemo(
    () =>
      attendeeResults.filter((result) => {
        const key = result.kind === "user" ? "user:" + result.id : "email:" + result.email;
        return result.kind === "user"
          ? !selectedAttendees.some((attendee) => attendee.key === key)
          : !selectedAttendees.some(
              (attendee) =>
                attendee.key === key || (result.email && attendee.email === result.email),
            );
      }),
    [attendeeResults, selectedAttendees],
  );

  useEffect(() => {
    if (!open || meetingTypeTouched) return;
    if (googleConnected) setLocation("google_meet");
    else if (zoomConnected) setLocation("zoom");
  }, [googleConnected, meetingTypeTouched, open, zoomConnected]);

  // Start on the requested day (a clicked Calendar day) each time the form opens.
  useEffect(() => {
    if (!open) return;
    const start = defaultMeetingStart(initialDate, new Date());
    setDate(start.date);
    setTime(start.time);
  }, [open, initialDate]);

  function addEmail(value: string) {
    const email = value.trim().toLowerCase();
    if (!validEmail(email)) {
      toast.error("Enter a valid attendee email address.");
      return;
    }
    if (isProviderAccountEmail(email)) {
      toast.info("This is the connected organizer account, so it does not need an invitation.");
      onAttendeeSearchChange("");
      return;
    }
    setSelectedAttendees((current) =>
      current.some((attendee) => attendee.email === email)
        ? current
        : [
            ...current,
            {
              key: "email:" + email,
              userId: null,
              kind: "email",
              label: email,
              email,
            },
          ],
    );
    onAttendeeSearchChange("");
  }

  function addAttendee(result: AttendeeResult) {
    if (isProviderAccountEmail(result.email)) {
      toast.info("This is the connected organizer account, so it does not need an invitation.");
      onAttendeeSearchChange("");
      return;
    }
    const key = result.kind === "user" ? "user:" + result.id : "email:" + result.email;
    setSelectedAttendees((current) => {
      if (current.some((attendee) => attendee.key === key)) return current;
      const attendee: MeetingDialogAttendee = {
        key,
        userId: result.userId,
        kind: result.kind,
        label: result.label,
        email: result.email,
      };
      if (result.kind === "user" && result.email) {
        return [...current.filter((item) => item.email !== result.email), attendee];
      }
      return current.some((item) => result.email && item.email === result.email)
        ? current
        : [...current, attendee];
    });
    onAttendeeSearchChange("");
  }

  function reset() {
    setTitle(initialTitle);
    setRequestKey(crypto.randomUUID());
    const start = defaultMeetingStart(initialDate, new Date());
    setDate(start.date);
    setTime(start.time);
    setDurationMinutes("30");
    setMeetingTypeTouched(false);
    setLocation(googleConnected ? "google_meet" : zoomConnected ? "zoom" : "Unspecified");
    setSelectedAttendees(initialAttendees);
    setAttendeeLabel(initialAttendeeLabel);
    setNotes("");
    setSendInvitations(true);
    onAttendeeSearchChange("");
  }

  function closeAndReset() {
    setOpen(false);
    reset();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) reset();
      }}
    >
      {trigger === null ? null : (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button size="sm" className="gap-1.5">
              <Plus className="h-3.5 w-3.5" /> New meeting
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New meeting</DialogTitle>
          <DialogDescription>
            Create a meeting, invite clients or team members, and generate a secure join link.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="meeting-title">Title</Label>
            <Input
              id="meeting-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meeting-date">Date</Label>
            <Input
              id="meeting-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="meeting-time">Time</Label>
            <Input
              id="meeting-time"
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Duration</Label>
            <Select value={durationMinutes} onValueChange={setDurationMinutes}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[15, 30, 45, 60, 90].map((minutes) => (
                  <SelectItem key={minutes} value={String(minutes)}>
                    {minutes} minutes
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 md:col-span-2">
            <Label>How will people join?</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              <MeetingTypeCard
                disabled={!googleConnected}
                selected={location === "google_meet"}
                onClick={() => {
                  setMeetingTypeTouched(true);
                  setLocation("google_meet");
                }}
              >
                <Video className="mb-2 h-5 w-5 text-primary" />
                <div className="font-medium">Google Meet</div>
                <div className="mt-1 truncate text-xs text-muted-foreground">
                  {googleConnected
                    ? googleAccountEmail || "Connected"
                    : "Connect from Integrations"}
                </div>
              </MeetingTypeCard>
              <MeetingTypeCard
                disabled={!zoomConnected}
                selected={location === "zoom"}
                onClick={() => {
                  setMeetingTypeTouched(true);
                  setLocation("zoom");
                }}
              >
                <Video className="mb-2 h-5 w-5 text-primary" />
                <div className="font-medium">Zoom</div>
                <div className="mt-1 truncate text-xs text-muted-foreground">
                  {zoomConnected ? zoomAccountEmail || "Connected" : "Connect from Integrations"}
                </div>
              </MeetingTypeCard>
              <MeetingTypeCard
                selected={!isVideoMeeting}
                onClick={() => {
                  setMeetingTypeTouched(true);
                  setLocation("Unspecified");
                }}
              >
                <MapPin className="mb-2 h-5 w-5 text-primary" />
                <div className="font-medium">No video link</div>
                <div className="mt-1 text-xs text-muted-foreground">Onsite, phone, or other</div>
              </MeetingTypeCard>
            </div>
            {!isVideoMeeting ? (
              <Select
                value={location}
                onValueChange={(value) => {
                  setMeetingTypeTouched(true);
                  setLocation(value as MeetingLocation);
                }}
              >
                <SelectTrigger aria-label="Meeting location">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Onsite">
                    <span className="inline-flex items-center gap-2">
                      <MapPin className="h-4 w-4" /> Onsite
                    </span>
                  </SelectItem>
                  <SelectItem value="Phone">
                    <span className="inline-flex items-center gap-2">
                      <Phone className="h-4 w-4" /> Phone
                    </span>
                  </SelectItem>
                  <SelectItem value="Unspecified">Other</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            {hasOrganizerAddressSelected ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                The connected organizer address will not receive an invitation. Add a different
                recipient email to test delivery.
              </p>
            ) : null}
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="attendee-search">Attendees</Label>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="attendee-search"
                className="pl-9 pr-24"
                value={attendeeSearch}
                placeholder="Search team members, contacts, leads, or enter an email"
                onChange={(event) => onAttendeeSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === ",") {
                    event.preventDefault();
                    if (attendeeSearch) addEmail(attendeeSearch.replace(/,$/, ""));
                  }
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="absolute right-1 top-1 h-8"
                disabled={!attendeeSearch.trim()}
                onClick={() => addEmail(attendeeSearch)}
              >
                <Mail className="mr-1 h-3.5 w-3.5" /> Add
              </Button>
            </div>
            {attendeeSearch.trim().length >= 2 && suggestions.length ? (
              <div className="max-h-40 overflow-y-auto rounded-md border bg-popover p-1">
                {suggestions.map((result) => (
                  <button
                    key={result.kind + ":" + result.id}
                    type="button"
                    className="flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-muted"
                    onClick={() => addAttendee(result)}
                  >
                    <UserPlus className="h-4 w-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{result.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {result.email || "In-app access only"} · {result.detail}
                      </span>
                    </span>
                    <Badge variant="outline" className="capitalize">
                      {result.kind === "user" ? "team" : result.kind}
                    </Badge>
                  </button>
                ))}
              </div>
            ) : null}
            {selectedAttendees.length ? (
              <div className="flex flex-wrap gap-1.5">
                {selectedAttendees.map((attendee) => (
                  <Badge key={attendee.key} variant="secondary" className="gap-1 py-1">
                    {attendee.label}
                    {!attendee.email ? " · in-app only" : ""}
                    <button
                      type="button"
                      aria-label={"Remove " + attendee.label}
                      onClick={() =>
                        setSelectedAttendees((current) =>
                          current.filter((item) => item.key !== attendee.key),
                        )
                      }
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="attendee-label">Attendee label</Label>
            <Input
              id="attendee-label"
              value={attendeeLabel}
              placeholder="Optional display label, e.g. Organization leadership team"
              onChange={(event) => setAttendeeLabel(event.target.value)}
            />
          </div>
          {isVideoMeeting || googleConnected ? (
            <div className="flex items-start gap-3 rounded-lg border p-3 md:col-span-2">
              <Checkbox
                id="send-meeting-invitations"
                checked={hasEmailAttendee && sendInvitations}
                disabled={!hasEmailAttendee}
                onCheckedChange={(checked) => setSendInvitations(Boolean(checked))}
              />
              <div>
                <Label htmlFor="send-meeting-invitations">Send email invitations</Label>
                <p className="mt-1 text-xs text-muted-foreground">
                  {location === "google_meet"
                    ? "Google Calendar will email the meeting invitation and Meet link."
                    : location === "zoom"
                      ? "The CRM will email the Zoom link to attendees with email addresses."
                      : "The meeting goes into your Google Calendar. Google will email the guests an invitation."}
                </p>
              </div>
            </div>
          ) : null}
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="meeting-notes">Notes</Label>
            <Textarea
              id="meeting-notes"
              rows={4}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          {providerUnavailable ? (
            <p className="text-sm text-destructive md:col-span-2">
              Connect this provider from Calendar integrations before creating the meeting.
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:items-center">
          {onBlockTimeInstead || onBookingLinkInstead ? (
            <div className="mr-auto flex flex-wrap gap-x-4">
              {onBookingLinkInstead ? (
                <Button
                  type="button"
                  variant="link"
                  className="px-0 text-muted-foreground"
                  disabled={submitting}
                  onClick={() => {
                    closeAndReset();
                    onBookingLinkInstead();
                  }}
                >
                  Send a booking link instead
                </Button>
              ) : null}
              {onBlockTimeInstead ? (
                <Button
                  type="button"
                  variant="link"
                  className="px-0 text-muted-foreground"
                  disabled={submitting}
                  onClick={() => {
                    closeAndReset();
                    onBlockTimeInstead();
                  }}
                >
                  Block this time instead
                </Button>
              ) : null}
            </div>
          ) : null}
          <Button type="button" variant="ghost" onClick={closeAndReset} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={submitting || !title.trim() || !date || !time || providerUnavailable}
            onClick={async () => {
              setSubmitting(true);
              try {
                const attendeeEmails = deliverableAttendees.flatMap((attendee) =>
                  attendee.email ? [attendee.email] : [],
                );
                const attendeeUserIds = deliverableAttendees.flatMap((attendee) =>
                  attendee.userId ? [attendee.userId] : [],
                );
                const result = (await onSubmit({
                  requestKey,
                  title,
                  date,
                  time,
                  durationMinutes: Number(durationMinutes),
                  location,
                  attendeeEmails,
                  attendeeUserIds,
                  attendeeLabel:
                    attendeeLabel ||
                    deliverableAttendees.map((attendee) => attendee.label).join(", "),
                  notes,
                  sendInvitations:
                    (isVideoMeeting || googleConnected) && hasEmailAttendee && sendInvitations,
                })) as
                  | {
                      invitations?: {
                        sent: number;
                        failed: number;
                        managedByProvider?: boolean;
                      } | null;
                    }
                  | undefined;
                const invitations = result?.invitations;
                toast.success("Meeting created", {
                  description: invitations?.managedByProvider
                    ? "Google Calendar accepted the invitation request. Use Email link again if a recipient does not receive it."
                    : invitations?.failed
                      ? String(invitations.sent) +
                        " invitations sent; " +
                        String(invitations.failed) +
                        " failed."
                      : invitations?.sent
                        ? String(invitations.sent) + " invitations sent."
                        : "The meeting is now available in Calendar.",
                });
                closeAndReset();
              } catch (error) {
                toast.error("Could not create meeting", {
                  description:
                    error instanceof Error
                      ? error.message
                      : "Please review the meeting and try again.",
                });
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {submitting ? "Creating…" : "Create meeting"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
