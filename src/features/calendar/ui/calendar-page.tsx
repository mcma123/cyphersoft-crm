import { Link } from "@tanstack/react-router";
import {
  Calendar as CalIcon,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Copy,
  Clock,
  ExternalLink,
  History,
  Mail,
  MapPin,
  MoreHorizontal,
  Plus,
  Ban,
  Phone,
  Smartphone,
  UserPlus,
  RefreshCw,
  Trash2,
  UserRound,
  UsersRound,
  Video,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { BlockTimeDialog } from "./block-time-dialog";
import { MeetAccessBanner } from "./meet-access-banner";
import { api } from "../../../../convex/_generated/api";
import { AppShell } from "@/components/app-shell";
import { useSession } from "@/lib/use-session";
import { DemoChangeDateDialog } from "@/features/demos/ui/demo-workflow";
import { RescheduleMeetingDialog } from "./reschedule-meeting-dialog";
import { useRescheduleDemo } from "@/features/demos/ui/use-reschedule-demo";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { CalendarIntegrationsDialog } from "./calendar-integrations-dialog";
import { PersonalBookingLinkDialog } from "./personal-booking-link-dialog";
import { TimeBookingLinkDialog } from "./time-booking-link-dialog";
import { MeetingDialog } from "./meeting-dialog";
import { localDateKey } from "../application/meeting-slot-defaults";
import { ManageAttendeesDialog } from "./manage-attendees-dialog";
import { RecordPastDialog } from "./record-past-dialog";
import { ScheduleDemoDialog } from "@/features/demos/ui/schedule-demo-dialog";
import { useRecordCompletedDemo } from "@/features/demos/ui/use-record-completed-demo";
import { DEMO_OUTCOMES, DEMO_TYPES } from "@/features/demos/domain/demo";
import { ownerSelectOptions, useAssignableOwners } from "@/hooks/use-assignable-owners";
import { type CalendarPageEvent, useCalendarPage } from "./use-calendar-page";
import { CalendarWeekView } from "./calendar-week-view";
import { CalendarDayView } from "./calendar-day-view";
import { parseDateKey, viewRange, type CalendarView } from "../application/month-range";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function monthLabel(date: Date) {
  return date.toLocaleString("en-ZA", { month: "long", year: "numeric" });
}

/** Header label for the shown range: "November 2026", "30 Nov – 6 Dec 2026" or "Monday, 30 November 2026". */
function rangeLabel(view: CalendarView, focusKey: string) {
  const focus = parseDateKey(focusKey);
  if (view === "month") return monthLabel(focus);
  if (view === "day") {
    return focus.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  const { start, end } = viewRange("week", focusKey);
  const from = parseDateKey(start);
  const to = parseDateKey(end);
  const short = (date: Date) => date.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
  return `${short(from)} – ${short(to)} ${to.getFullYear()}`;
}

const VIEW_OPTIONS: Array<{ value: CalendarView; label: string }> = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
];

function toDateKey(value: string) {
  return value.slice(0, 10);
}

function dayNumber(value: string) {
  return value.split("-")[2];
}

function formatEventDate(value: string) {
  const [date] = value.split("T");
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatEventTime(value: string) {
  return value.slice(11, 16);
}

function invitationStatusLabel(event: CalendarPageEvent) {
  if (event.conferenceProvider === "google_meet") {
    if (event.invitationStatus === "provider_managed") return "Google invitation requested";
    if (event.invitationStatus === "sent") return "Backup email accepted for delivery";
    if (event.invitationStatus === "partial") return "Some backup emails failed";
    if (event.invitationStatus === "failed") return "Backup email failed";
  }
  if (event.invitationStatus === "sent") return "Email accepted for delivery";
  return event.invitationStatus.replaceAll("_", " ");
}

/** The demo behind a calendar item: a demo projection or a demo's online meeting. */
function eventDemoId(event: CalendarPageEvent) {
  return event.sourceType === "demo" && event.sourceId ? event.sourceId : null;
}

function telHref(value: string) {
  return `tel:${value.replace(/\s+/g, "")}`;
}

/** Who the meeting is with (the lead, or the deal contact), so nobody has to open Leads. */
function EventLeadDetails({ eventId }: { eventId: string }) {
  const lead = useQuery(api.calendar.getEventLeadDetails, { eventId });
  if (lead === undefined) {
    return (
      <div className="rounded-md border border-border p-3 text-xs text-muted-foreground">
        Loading lead details…
      </div>
    );
  }
  if (!lead) return null;
  const rows = [
    lead.email ? { icon: Mail, label: lead.email, href: `mailto:${lead.email}` } : null,
    lead.mobile ? { icon: Smartphone, label: lead.mobile, href: telHref(lead.mobile) } : null,
    lead.phone && lead.phone !== lead.mobile
      ? { icon: Phone, label: lead.phone, href: telHref(lead.phone) }
      : null,
  ].filter((row): row is NonNullable<typeof row> => row !== null);
  return (
    <div className="flex items-start gap-3 rounded-md border border-border p-3">
      <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-medium">{lead.leadId ? "Lead" : "Contact"}</div>
          {lead.leadId ? (
            <Link
              to="/leads"
              search={{ lead: lead.leadId }}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Open lead <ExternalLink className="h-3 w-3" />
            </Link>
          ) : null}
        </div>
        <div className="text-muted-foreground">
          {[lead.name, lead.company].filter(Boolean).join(" · ") || "No name saved"}
        </div>
        <div className="mt-1 space-y-0.5 text-xs">
          {rows.map((row) => (
            <a
              key={row.href}
              href={row.href}
              className="flex items-center gap-1.5 text-primary hover:underline"
            >
              <row.icon className="h-3 w-3 shrink-0" />
              {row.label}
            </a>
          ))}
          {!rows.length ? (
            <div className="text-muted-foreground">No email or phone number saved.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Upcoming meetings (not demos, blocks or recorded ones) can get a new date & time. */
function canRescheduleMeeting(event: CalendarPageEvent) {
  if (event.sourceType !== "meeting" || event.recorded || event.blockScope) return false;
  if (event.eventStatus === "cancelled" || event.id.includes(":")) return false;
  const end = Date.parse(event.endAt ?? event.startAt);
  return !Number.isFinite(end) || end > Date.now();
}

function EventDetailsDialog({
  event,
  canDelete,
  canEdit,
  onOpenChange,
  onRequestDelete,
  onRetryInvitations,
  onResendInvitations,
  onManagePeople,
  onChangeDemoDate,
  onReschedule,
  onRemoveBlock,
}: {
  event: CalendarPageEvent | null;
  canDelete: boolean;
  canEdit: boolean;
  onOpenChange: (open: boolean) => void;
  onRequestDelete: (event: CalendarPageEvent) => void;
  onRetryInvitations: (event: CalendarPageEvent) => Promise<void>;
  onResendInvitations: (event: CalendarPageEvent) => Promise<void>;
  onManagePeople: (meetingId: string) => void;
  /** Opens Change date on this page (demos only; null when the user can't edit demos). */
  onChangeDemoDate: ((event: CalendarPageEvent) => void) | null;
  /** Opens Change date & time for a meeting. */
  onReschedule: (event: CalendarPageEvent) => void;
  /** Removes a busy block (null when the viewer may not remove this one). */
  onRemoveBlock: ((event: CalendarPageEvent) => void) | null;
}) {
  const isSourceProjection = event?.id.startsWith("demo:") || event?.id.startsWith("task:");
  const isBlock = event?.sourceType === "blocked_time";

  return (
    <Dialog open={Boolean(event)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto [&>*]:min-w-0">
        {event ? (
          <>
            <DialogHeader className="pr-8">
              <Badge variant="secondary" className="mb-1 w-fit capitalize">
                {isBlock
                  ? event.blockScope === "team"
                    ? "Busy · whole team"
                    : "Busy"
                  : event.blockScope === "team"
                    ? "Team meeting"
                    : event.sourceType.replaceAll("_", " ")}
              </Badge>
              {event.recorded ? (
                <Badge variant="outline" className="mb-1 w-fit gap-1">
                  <History className="h-3 w-3" /> Recorded afterwards
                  {event.relatedRecordType ? ` · logged on the ${event.relatedRecordType}` : ""} · no
                  invitations sent
                </Badge>
              ) : null}
              <DialogTitle>{event.title}</DialogTitle>
              <DialogDescription>{formatEventDate(event.startAt)}</DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-3 rounded-md border border-border p-3">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <div className="font-medium">Time</div>
                  <div className="text-muted-foreground">
                    {formatEventTime(event.startAt)}
                    {event.endAt ? ` - ${formatEventTime(event.endAt)}` : ""}
                  </div>
                </div>
              </div>

              {event.googleSyncError ? (
                <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                  Not added to your Google Calendar: {event.googleSyncError}
                </p>
              ) : null}

              {event.conferenceProvider ? (
                <div className="rounded-md border border-primary/20 bg-primary/5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-medium">
                        {event.conferenceProvider === "zoom" ? "Zoom meeting" : "Google Meet"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {!event.canJoin
                          ? "Join link is available to the organizer and invited team members."
                          : event.linkStatus === "provisioning"
                            ? "Generating meeting link…"
                            : event.linkStatus === "failed"
                              ? "Meeting link could not be generated."
                              : "Meeting link ready"}
                      </div>
                    </div>
                    {event.joinUrl ? (
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard.writeText(event.joinUrl!);
                            toast.success("Meeting link copied");
                          }}
                        >
                          <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
                        </Button>
                        <Button type="button" size="sm" asChild>
                          <a href={event.joinUrl} target="_blank" rel="noreferrer">
                            <Video className="mr-1.5 h-3.5 w-3.5" /> Join
                          </a>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {event.providerManageUrl ? (
                    <a
                      href={event.providerManageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Open in Google Calendar <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-start gap-3 rounded-md border border-border p-3">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <div className="font-medium">{isBlock ? "Blocked by" : "Owner"}</div>
                    <div className="truncate text-muted-foreground">
                      {event.ownerName || "Unassigned"}
                    </div>
                  </div>
                </div>
                {isBlock ? (
                  <div className="flex items-start gap-3 rounded-md border border-border p-3">
                    <Ban className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="font-medium">Unavailable</div>
                      <div className="truncate text-muted-foreground">
                        {event.blockScope === "team" ? "Whole team" : event.ownerName}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3 rounded-md border border-border p-3">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <div className="font-medium">Location</div>
                      <div className="truncate text-muted-foreground">{event.locationMode}</div>
                    </div>
                  </div>
                )}
              </div>

              {event.sourceType === "meeting" || event.sourceType === "demo" ? (
                <EventLeadDetails eventId={event.id} />
              ) : null}

              {isBlock ? (
                <p className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                  Nobody can be booked over this time, including on client booking links.
                </p>
              ) : (
              <div className="flex items-start gap-3 rounded-md border border-border p-3">
                <UsersRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 break-words">
                  <div className="font-medium">Attendees</div>
                  <div className="text-muted-foreground">
                    {event.attendeeLabel || "No attendees listed"}
                  </div>
                  {event.attendeeEmails.length ? (
                    <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {event.attendeeEmails.map((email) => (
                        <div key={email}>{email}</div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              )}

              {event.conferenceProvider ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                  <div className="min-w-0">
                    <div className="font-medium">Invitation delivery</div>
                    <div className="text-xs text-muted-foreground">
                      {invitationStatusLabel(event)}
                    </div>
                  </div>
                  {(event.invitationStatus === "partial" || event.invitationStatus === "failed") &&
                  canEdit ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void onRetryInvitations(event)}
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry failed
                    </Button>
                  ) : canEdit && event.canManageInvitations && event.attendeeEmails.length ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void onResendInvitations(event)}
                    >
                      <Mail className="mr-1.5 h-3.5 w-3.5" />
                      {event.conferenceProvider === "google_meet"
                        ? "Email link again"
                        : "Send again"}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {event.notes ? (
                <div className="rounded-md bg-muted/50 p-3">
                  <div className="font-medium">Notes</div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{event.notes}</p>
                </div>
              ) : null}
            </div>

            {isSourceProjection ? (
              <p className="text-xs text-muted-foreground">
                {event.id.startsWith("task:")
                  ? "This item is managed from the Tasks page."
                  : "Changing the date emails the lead and everyone on the demo."}
              </p>
            ) : event.sourceType === "demo" ? (
              <p className="text-xs text-muted-foreground">
                Online meeting for a demo. Changing the date books a new meeting and emails the lead and everyone on it.
              </p>
            ) : null}
            <DialogFooter className="gap-2 sm:flex-wrap sm:space-x-0">
              {canEdit && (event.sourceType === "meeting" || event.sourceType === "demo") ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="gap-1.5">
                      <MoreHorizontal className="h-4 w-4" />
                      Options
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => onManagePeople(event.id)}>
                      <UserPlus className="mr-2 h-4 w-4" />
                      Add people
                    </DropdownMenuItem>
                    {canRescheduleMeeting(event) ? (
                      <DropdownMenuItem onSelect={() => onReschedule(event)}>
                        <CalendarClock className="mr-2 h-4 w-4" />
                        Change date &amp; time
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              {eventDemoId(event) && onChangeDemoDate ? (
                <Button
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => onChangeDemoDate(event)}
                >
                  <CalendarClock className="h-4 w-4" />
                  Change date
                </Button>
              ) : null}
              {isBlock ? (
                onRemoveBlock ? (
                  <Button variant="destructive" className="gap-1.5" onClick={() => onRemoveBlock(event)}>
                    <Trash2 className="h-4 w-4" />
                    Remove block
                  </Button>
                ) : null
              ) : (canEdit || canDelete) && !isSourceProjection ? (
                <Button
                  variant="destructive"
                  className="gap-1.5"
                  onClick={() => onRequestDelete(event)}
                >
                  <Trash2 className="h-4 w-4" />
                  Cancel meeting
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function CalendarPage() {
  const page = useCalendarPage();
  const [selectedEvent, setSelectedEvent] = useState<CalendarPageEvent | null>(null);
  const [reschedulingEvent, setReschedulingEvent] = useState<CalendarPageEvent | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<CalendarPageEvent | null>(null);
  const [peopleMeetingId, setPeopleMeetingId] = useState<string | null>(null);
  // New meeting: from the header button or by clicking a day in the month grid.
  const [meetingDate, setMeetingDate] = useState<string | null>(null);
  const [isMeetingOpen, setIsMeetingOpen] = useState(false);
  const openNewMeeting = (date: string | null) => {
    setMeetingDate(date);
    setIsMeetingOpen(true);
  };
  // Block time: from the header button, or "Block this time instead" in the New meeting form.
  const [blockDate, setBlockDate] = useState<string | null>(null);
  const [isBlockOpen, setIsBlockOpen] = useState(false);
  const openBlockTime = (date: string | null) => {
    setBlockDate(date);
    setIsBlockOpen(true);
  };
  // Booking link for a specific time: header button, or "Send a booking link instead" in New meeting.
  const [timeLinkDate, setTimeLinkDate] = useState<string | null>(null);
  const [isTimeLinkOpen, setIsTimeLinkOpen] = useState(false);
  const openTimeLink = (date: string | null) => {
    setTimeLinkDate(date);
    setIsTimeLinkOpen(true);
  };
  // Record past meeting / demo: header button, or clicking a past day (or today) in the month grid.
  const [recordDate, setRecordDate] = useState<string | null>(null);
  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const openRecordPast = (date: string | null) => {
    setRecordDate(date);
    setIsRecordOpen(true);
  };
  const [pastDemoDate, setPastDemoDate] = useState<string | null>(null);
  const removeBlockedTime = useMutation(api.calendar.removeBlockedTime);
  // Change a demo's date without leaving the Calendar.
  const { can, session, profileKey } = useSession();
  const canRemoveBlock = (event: CalendarPageEvent) =>
    page.canEdit &&
    (event.ownerUserId === session?.userId || profileKey === "admin" || profileKey === "sales_manager");
  const canEditDemos = can("demos", "edit");
  const [changingDemoId, setChangingDemoId] = useState<string | null>(null);
  const changingDemo = useQuery(
    api.demos.getDemo,
    changingDemoId ? { demoId: changingDemoId as never } : "skip",
  );
  const rescheduleDemo = useRescheduleDemo(canEditDemos);
  // Log completed demo (same form as the Demos page), loaded only once it is opened.
  const recordCompletedDemo = useRecordCompletedDemo();
  const demoOwners = useAssignableOwners(canEditDemos && pastDemoDate !== null);
  const demoOrganizations = useQuery(
    api.organizations.listOrganizationOptions,
    canEditDemos && pastDemoDate !== null ? {} : "skip",
  );
  const openChangeDate = canEditDemos
    ? (event: CalendarPageEvent) => {
        const demoId = eventDemoId(event);
        if (!demoId) return;
        setSelectedEvent(null);
        setChangingDemoId(demoId);
      }
    : null;
  const todayKey = localDateKey(new Date());
  const googleIntegration = page.integrations.find(
    (integration) => integration.provider === "google_meet",
  );
  const zoomIntegration = page.integrations.find((integration) => integration.provider === "zoom");
  const googleConnected = googleIntegration?.status === "connected";
  const zoomConnected = zoomIntegration?.status === "connected";

  // The Home dashboard Upcoming Meetings card opens /calendar#upcoming: bring the list into view
  // once it has loaded.
  useEffect(() => {
    if (page.isUpcomingLoading || window.location.hash !== "#upcoming") return;
    document.getElementById("upcoming")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [page.isUpcomingLoading]);

  // The "You've been added" email links to /calendar?event=<id>: open that meeting's details.
  const [linkedEventId, setLinkedEventId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URL(window.location.href).searchParams.get("event"),
  );
  useEffect(() => {
    if (!linkedEventId) return;
    const match = [...page.upcoming, ...page.events].find((event) => event.id === linkedEventId);
    if (!match) return;
    setSelectedEvent(match);
    setLinkedEventId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("event");
    window.history.replaceState({}, "", url);
  }, [linkedEventId, page.upcoming, page.events]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const status = url.searchParams.get("status");
    const integration = url.searchParams.get("integration");
    if (!status || !integration) return;
    if (status === "connected")
      toast.success(`${integration === "zoom" ? "Zoom" : "Google Meet"} connected`);
    else if (status === "denied") toast.error("Provider connection was cancelled.");
    else toast.error("Provider connection failed. Please try again.");
    url.searchParams.delete("status");
    url.searchParams.delete("integration");
    window.history.replaceState({}, "", url);
  }, []);

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <CalIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
              <p className="text-sm text-muted-foreground">
                Meetings, demos, and task reminders composed from durable backend records.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {page.canEdit ? <PersonalBookingLinkDialog /> : null}
            {page.canEdit ? (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openTimeLink(null)}>
                <CalendarClock className="h-4 w-4" />
                Booking link for a time
              </Button>
            ) : null}
            {page.canEdit ? (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openBlockTime(null)}>
                <Ban className="h-4 w-4" />
                Block time
              </Button>
            ) : null}
            {page.canEdit ? (
              <CalendarIntegrationsDialog
                integrations={page.integrations}
                onConnect={page.connectProvider}
                onDisconnect={page.disconnectProvider}
              />
            ) : null}
            <div className="flex items-center rounded-md border border-border">
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={`Previous ${page.view}`}
                onClick={() => page.shift(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="px-3 text-sm font-medium">{rangeLabel(page.view, page.focusDate)}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={`Next ${page.view}`}
                onClick={() => page.shift(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {page.canEdit ? (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => openRecordPast(null)}>
                <History className="h-4 w-4" />
                Record past meeting / demo
              </Button>
            ) : null}
            {page.canEdit ? (
              <>
                <Button size="sm" className="gap-1.5" onClick={() => openNewMeeting(null)}>
                  <Plus className="h-3.5 w-3.5" /> New meeting
                </Button>
                <MeetingDialog
                  trigger={null}
                  open={isMeetingOpen}
                  onOpenChange={setIsMeetingOpen}
                  initialDate={meetingDate}
                  onBlockTimeInstead={() => openBlockTime(meetingDate)}
                  onBookingLinkInstead={() => openTimeLink(meetingDate)}
                  googleConnected={googleConnected}
                  zoomConnected={zoomConnected}
                  googleAccountEmail={googleIntegration?.providerEmail ?? null}
                  zoomAccountEmail={zoomIntegration?.providerEmail ?? null}
                  attendeeSearch={page.attendeeSearch}
                  attendeeResults={page.attendeeResults}
                  onAttendeeSearchChange={page.setAttendeeSearch}
                  onSubmit={page.handleCreateMeeting}
                />
              </>
            ) : null}
          </div>
        </div>

        {page.canEdit ? (
          <MeetAccessBanner
            integration={googleIntegration}
            onReconnect={() => page.connectProvider("google_meet")}
          />
        ) : null}

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view the calendar.
          </Card>
        ) : null}

        <div id="upcoming" className="scroll-mt-4">
          <h2 className="mb-2 text-sm font-semibold">
            Upcoming meetings{page.isUpcomingLoading ? "" : ` (${page.upcoming.length})`}
          </h2>
          <Card className="divide-y divide-border">
            {page.upcoming.map((event) => (
              <div key={event.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
                <div className="flex h-10 w-10 flex-col items-center justify-center rounded-md bg-primary/10 text-primary">
                  <span className="text-[10px] font-medium">
                    {new Date(event.startAt)
                      .toLocaleString("en-ZA", { month: "short" })
                      .toUpperCase()}
                  </span>
                  <span className="text-sm font-bold leading-none">
                    {dayNumber(toDateKey(event.startAt))}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{event.title}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {event.startAt.slice(11, 16)}
                    </span>
                    <span>-</span>
                    <span>
                      {event.attendeeLabel ? `with ${event.attendeeLabel}` : event.sourceType}
                    </span>
                  </div>
                </div>
                {event.sourceType === "blocked_time" ? (
                  <Badge variant="secondary" className="gap-1">
                    <Ban className="h-3 w-3" />
                    {event.blockScope === "team" ? "Team busy" : "Busy"}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="gap-1">
                    <Video className="h-3 w-3" />
                    {event.blockScope === "team" ? "Team meeting" : event.locationMode}
                  </Badge>
                )}
                {event.joinUrl ? (
                  <Button size="sm" variant="outline" asChild>
                    <a href={event.joinUrl} target="_blank" rel="noreferrer">
                      Join
                    </a>
                  </Button>
                ) : null}
                {page.canEdit && (event.sourceType === "meeting" || event.sourceType === "demo") ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Options for ${event.title}`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setPeopleMeetingId(event.id)}>
                        <UserPlus className="mr-2 h-4 w-4" />
                        Add people
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setSelectedEvent(event)}>
                        <CalIcon className="mr-2 h-4 w-4" />
                        View details
                      </DropdownMenuItem>
                      {eventDemoId(event) && openChangeDate ? (
                        <DropdownMenuItem onSelect={() => openChangeDate(event)}>
                          <CalendarClock className="mr-2 h-4 w-4" />
                          Change date
                        </DropdownMenuItem>
                      ) : null}
                      {canRescheduleMeeting(event) ? (
                        <DropdownMenuItem onSelect={() => setReschedulingEvent(event)}>
                          <CalendarClock className="mr-2 h-4 w-4" />
                          Change date &amp; time
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                <Avatar className="h-7 w-7">
                  <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
                    {event.ownerName
                      .split(" ")
                      .filter(Boolean)
                      .map((part) => part[0])
                      .join("")}
                  </AvatarFallback>
                </Avatar>
              </div>
            ))}
            {!page.upcoming.length ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                No upcoming meetings or demos.
              </div>
            ) : null}
          </Card>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Total events</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.totalEvents}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Meetings</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.meetings}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Demos</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.demos}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Reminders</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.reminders}</div>
          </Card>
        </div>

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <Select value={page.ownerName} onValueChange={page.setOwnerName}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Owner" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All owners</SelectItem>
              <SelectItem value="me">My calendar</SelectItem>
              {page.filters.owners.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.sourceType} onValueChange={page.setSourceType}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Source type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All event types</SelectItem>
              {page.filters.sourceTypes.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Month / Week / Day: Week and Day list every event in full (no "+N more"). */}
          <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label="Calendar view">
            {VIEW_OPTIONS.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={page.view === option.value ? "default" : "ghost"}
                className="h-8 px-3"
                aria-pressed={page.view === option.value}
                onClick={() => page.setView(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" className="h-9" onClick={page.goToToday}>
            Today
          </Button>
          <span className="ml-auto text-sm font-medium text-muted-foreground">
            {rangeLabel(page.view, page.focusDate)}
          </span>
        </Card>

        {page.view === "week" ? (
          <CalendarWeekView
            days={page.week}
            todayKey={todayKey}
            onOpenDay={page.openDay}
            onSelectEvent={setSelectedEvent}
          />
        ) : null}
        {page.view === "day" ? (
          <CalendarDayView
            date={page.focusDate}
            events={page.dayEvents}
            isPastDay={page.focusDate < todayKey}
            canEdit={page.canEdit}
            onSelectEvent={setSelectedEvent}
            onNewMeeting={openNewMeeting}
            onRecordPast={openRecordPast}
          />
        ) : null}
        {page.view === "month" ? (
        <>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
          {weekdays.map((day) => (
            <div key={day} className="py-2">
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {page.days.map((entry, index) => {
            if (!entry) {
              return (
                <div
                  key={index}
                  className="min-h-[88px] rounded-md border border-transparent p-1.5"
                />
              );
            }

            const isToday = entry.date === todayKey;
            // Clicking the day (not an item on it) opens the Day view with every event listed in full;
            // New meeting / Record past meeting for that day are offered there.
            const openDay = () => page.openDay(entry.date);
            const dayLabel = new Date(`${entry.date}T12:00:00`).toLocaleDateString("en-ZA", {
              day: "numeric",
              month: "long",
            });
            return (
              <div
                key={entry.date}
                role="button"
                tabIndex={0}
                aria-label={`View all events on ${dayLabel}`}
                title={`Click to see all events on ${dayLabel}`}
                onClick={openDay}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDay();
                  }
                }}
                className={`min-h-[88px] cursor-pointer rounded-md border p-1.5 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${isToday ? "border-primary bg-primary/5" : "border-border bg-card"}`}
              >
                <div className={`text-xs font-medium ${isToday ? "text-primary" : ""}`}>
                  {entry.day}
                </div>
                {entry.events.slice(0, 3).map((event) => {
                  const isBlock = event.sourceType === "blocked_time";
                  return (
                    <button
                      type="button"
                      key={event.id}
                      className={`mt-1 block w-full truncate rounded px-1 py-0.5 text-left text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${
                        isBlock
                          ? "bg-muted text-muted-foreground [background-image:repeating-linear-gradient(135deg,transparent,transparent_4px,rgba(0,0,0,0.05)_4px,rgba(0,0,0,0.05)_8px)] hover:bg-muted/70"
                          : "bg-primary/10 text-primary hover:bg-primary/20"
                      }`}
                      onClick={(clickEvent) => {
                        clickEvent.stopPropagation();
                        setSelectedEvent(event);
                      }}
                      title={`View details for ${event.title}`}
                    >
                      {event.startAt.slice(11, 16)}{" "}
                      {isBlock ? `${event.blockScope === "team" ? "Team busy" : "Busy"}: ${event.title}` : event.title}
                    </button>
                  );
                })}
                {entry.events.length > 3 ? (
                  <button
                    type="button"
                    className="mt-1 rounded px-1 text-[10px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    onClick={(clickEvent) => {
                      clickEvent.stopPropagation();
                      openDay();
                    }}
                  >
                    +{entry.events.length - 3} more
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
        </>
        ) : null}

        <RescheduleMeetingDialog
          meeting={reschedulingEvent}
          onOpenChange={(open) => {
            if (!open) setReschedulingEvent(null);
          }}
          onSubmit={page.rescheduleMeeting}
        />

        <EventDetailsDialog
          event={selectedEvent}
          canDelete={page.canDelete}
          canEdit={page.canEdit}
          onOpenChange={(open) => {
            if (!open) setSelectedEvent(null);
          }}
          onRequestDelete={(event) => {
            setSelectedEvent(null);
            setDeletingEvent(event);
          }}
          onManagePeople={(meetingId) => {
            setSelectedEvent(null);
            setPeopleMeetingId(meetingId);
          }}
          onChangeDemoDate={openChangeDate}
          onReschedule={(event) => {
            setSelectedEvent(null);
            setReschedulingEvent(event);
          }}
          onRemoveBlock={
            selectedEvent && canRemoveBlock(selectedEvent)
              ? (event) => {
                  setSelectedEvent(null);
                  void removeBlockedTime({ calendarEventId: event.id as never })
                    .then(() =>
                      toast.success("Block removed", {
                        description:
                          event.blockScope === "team" ? "Everyone was emailed that the time is free again." : undefined,
                      }),
                    )
                    .catch((error: unknown) =>
                      toast.error("Block not removed", {
                        description: readableErrorMessage(error, "Please try again."),
                      }),
                    );
                }
              : null
          }
          onRetryInvitations={async (event) => {
            try {
              const result = await page.retryFailedInvitations(event.id);
              toast.success("Invitation retry complete", {
                description: `${result.sent} sent, ${result.failed} failed.`,
              });
            } catch (error) {
              toast.error("Could not retry invitations", {
                description: error instanceof Error ? error.message : "Please try again.",
              });
            }
          }}
          onResendInvitations={async (event) => {
            try {
              const result = await page.resendMeetingInvitations(event.id);
              toast.success(
                event.conferenceProvider === "google_meet"
                  ? "Backup meeting email processed."
                  : "Meeting invitations processed.",
                {
                  description:
                    String(result.sent) +
                    " accepted for delivery" +
                    (result.failed ? "; " + String(result.failed) + " failed." : "."),
                },
              );
            } catch (error) {
              toast.error("Could not send invitations", {
                description: error instanceof Error ? error.message : "Please try again.",
              });
            }
          }}
        />

        {page.canEdit ? (
          <TimeBookingLinkDialog open={isTimeLinkOpen} onOpenChange={setIsTimeLinkOpen} initialDate={timeLinkDate} />
        ) : null}

        {page.canEdit ? (
          <RecordPastDialog
            open={isRecordOpen}
            onOpenChange={setIsRecordOpen}
            initialDate={recordDate}
            attendeeSearch={page.attendeeSearch}
            attendeeResults={page.attendeeResults}
            onAttendeeSearchChange={page.setAttendeeSearch}
            onRecordMeeting={page.recordPastMeeting}
            onRecordDemoInstead={
              canEditDemos
                ? (date) => {
                    setIsRecordOpen(false);
                    setPastDemoDate(date);
                  }
                : null
            }
          />
        ) : null}

        {canEditDemos ? (
          <ScheduleDemoDialog
            mode="completed"
            open={pastDemoDate !== null}
            onOpenChange={(open) => (!open ? setPastDemoDate(null) : undefined)}
            organizations={demoOrganizations ?? []}
            types={DEMO_TYPES}
            ownerOptions={ownerSelectOptions(demoOwners)}
            currentOwnerId={demoOwners.find((owner) => owner.isCurrentUser)?.id ?? ""}
            onSchedule={() => Promise.reject(new Error("Use New meeting to book a future demo."))}
            outcomes={DEMO_OUTCOMES}
            today={todayKey}
            initialDate={pastDemoDate}
            onRecordCompleted={recordCompletedDemo}
          />
        ) : null}

        <BlockTimeDialog
          open={isBlockOpen}
          onOpenChange={setIsBlockOpen}
          initialDate={blockDate}
          googleConnected={googleConnected}
        />

        <DemoChangeDateDialog
          demo={changingDemoId && changingDemo ? changingDemo : null}
          onOpenChange={(open) => (!open ? setChangingDemoId(null) : undefined)}
          onSubmit={async (demoId, scheduledDate, scheduledTime) => {
            try {
              await rescheduleDemo(changingDemo, demoId, scheduledDate, scheduledTime);
              toast.success("Demo date changed", {
                description: `Now on ${scheduledDate} at ${scheduledTime}. The lead and everyone on the demo are emailed the new time.`,
              });
              setChangingDemoId(null);
            } catch (error) {
              toast.error("Could not change the date", {
                description: readableErrorMessage(error, "Failed to reschedule the demo."),
              });
            }
          }}
        />

        <ManageAttendeesDialog
          meetingId={peopleMeetingId}
          open={Boolean(peopleMeetingId)}
          onOpenChange={(open) => {
            if (!open) setPeopleMeetingId(null);
          }}
        />

        <AlertDialog
          open={Boolean(deletingEvent)}
          onOpenChange={(open) => {
            if (!open) setDeletingEvent(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel meeting?</AlertDialogTitle>
              <AlertDialogDescription>
                {deletingEvent
                  ? `${deletingEvent.title} will be cancelled${deletingEvent.conferenceProvider ? " with the connected provider" : ""}.`
                  : "This meeting will be cancelled."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (!deletingEvent) return;
                  try {
                    const result = await page.cancelMeeting(deletingEvent.id);
                    toast.success("Meeting cancelled", {
                      description: result.emailFailures
                        ? `Meeting cancelled; ${result.emailFailures} cancellation emails failed.`
                        : `${deletingEvent.title} was cancelled.`,
                    });
                    setDeletingEvent(null);
                  } catch (error) {
                    toast.error("Delete failed", {
                      description:
                        error instanceof Error ? error.message : "Failed to cancel the meeting.",
                    });
                  }
                }}
              >
                Cancel meeting
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}
