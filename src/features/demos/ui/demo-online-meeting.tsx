import { useEffect, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { Link } from "@tanstack/react-router";
import { Mail, Video, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMeetingScheduler } from "@/features/calendar/ui/use-meeting-scheduler";
import { useSession } from "@/lib/use-session";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";

// Online demos book a Google Meet / Zoom meeting on the salesperson's own connected account
// through the shared Calendar scheduler, linked to the demo by `demoId`.

export type DemoMeetingProvider = "google_meet" | "zoom";

export type OnlineMeetingDraft = {
  provider: DemoMeetingProvider | "";
  durationMinutes: string;
  emails: string[];
  /** Team members carried over when a rescheduled demo books its new meeting. */
  userIds?: string[];
};

export const DEMO_MEETING_DURATIONS = ["30", "45", "60", "90"] as const;

export function emptyOnlineMeetingDraft(emails: string[] = []): OnlineMeetingDraft {
  return { provider: "", durationMinutes: "60", emails };
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function demoMeetingTitle(organizationName: string, productLabel: string) {
  const product = productLabel.trim();
  return `${organizationName} demo${product ? ` – ${product}` : ""}`.slice(0, 200);
}

export function useDemoMeetingProviders(enabled: boolean) {
  const { can } = useSession();
  const canUseCalendar = can("calendar", "edit");
  const scheduler = useMeetingScheduler(enabled && canUseCalendar);
  const connected = (provider: DemoMeetingProvider) =>
    scheduler.integrations.find(
      (integration) => integration.provider === provider && integration.status === "connected",
    ) ?? null;
  const google = connected("google_meet");
  const zoom = connected("zoom");

  async function createDemoMeeting(input: {
    demoId: string;
    draft: OnlineMeetingDraft;
    title: string;
    date: string;
    time: string;
    requestKey: string;
    notes?: string;
  }) {
    if (!input.draft.provider) throw new Error("Choose Google Meet or Zoom for the online demo.");
    return scheduler.createMeeting({
      requestKey: input.requestKey,
      title: input.title,
      date: input.date,
      time: input.time,
      durationMinutes: Number(input.draft.durationMinutes) || 60,
      location: input.draft.provider,
      attendeeEmails: input.draft.emails,
      attendeeUserIds: input.draft.userIds ?? [],
      attendeeLabel: input.draft.emails.join(", "),
      notes: input.notes ?? "",
      sendInvitations: true,
      demoId: input.demoId,
    });
  }

  return {
    canUseCalendar,
    googleEmail: google?.providerEmail ?? null,
    zoomEmail: zoom?.providerEmail ?? null,
    hasProvider: Boolean(google || zoom),
    defaultProvider: (google ? "google_meet" : zoom ? "zoom" : "") as DemoMeetingProvider | "",
    isConnected: (provider: DemoMeetingProvider) => Boolean(connected(provider)),
    createDemoMeeting,
  };
}

export type DemoMeetingProviders = ReturnType<typeof useDemoMeetingProviders>;

export function isOnlineMeetingDraftReady(draft: OnlineMeetingDraft, providers: DemoMeetingProviders) {
  return (
    providers.canUseCalendar &&
    Boolean(draft.provider) &&
    providers.isConnected(draft.provider as DemoMeetingProvider) &&
    draft.emails.length > 0
  );
}

export function OnlineMeetingFields({
  draft,
  onChange,
  providers,
}: {
  draft: OnlineMeetingDraft;
  onChange: (draft: OnlineMeetingDraft) => void;
  providers: DemoMeetingProviders;
}) {
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState("");

  if (!providers.canUseCalendar || !providers.hasProvider) {
    return (
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        {providers.canUseCalendar ? (
          <>
            Connect your Google Meet or Zoom account to book online demos.{" "}
            <Link to="/calendar" className="font-medium underline">
              Open Calendar → Integrations
            </Link>
          </>
        ) : (
          "You need Calendar edit access to book online demo meetings."
        )}
      </div>
    );
  }

  const organizerEmail = (
    draft.provider === "zoom" ? providers.zoomEmail : providers.googleEmail
  )?.toLowerCase();

  function addEmail() {
    const email = emailInput.trim().toLowerCase();
    if (!email) return;
    if (!validEmail(email)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    if (email === organizerEmail) {
      setEmailError("That is your own meeting account; you are already the organizer.");
      return;
    }
    if (!draft.emails.includes(email)) onChange({ ...draft, emails: [...draft.emails, email] });
    setEmailInput("");
    setEmailError("");
  }

  function onEmailKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addEmail();
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Video className="h-4 w-4 text-primary" /> Online meeting
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label>Meeting with</Label>
          <Select
            value={draft.provider}
            onValueChange={(value) => onChange({ ...draft, provider: value as DemoMeetingProvider })}
          >
            <SelectTrigger className="h-9">
              <SelectValue placeholder="Choose provider" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="google_meet" disabled={!providers.isConnected("google_meet")}>
                Google Meet{providers.googleEmail ? ` (${providers.googleEmail})` : " – not connected"}
              </SelectItem>
              <SelectItem value="zoom" disabled={!providers.isConnected("zoom")}>
                Zoom{providers.zoomEmail ? ` (${providers.zoomEmail})` : " – not connected"}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>Duration</Label>
          <Select
            value={draft.durationMinutes}
            onValueChange={(value) => onChange({ ...draft, durationMinutes: value })}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEMO_MEETING_DURATIONS.map((minutes) => (
                <SelectItem key={minutes} value={minutes}>
                  {minutes} minutes
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="demo-meeting-email">Send meeting link to</Label>
        <div className="flex flex-wrap gap-1.5">
          {draft.emails.map((email) => (
            <Badge key={email} variant="secondary" className="gap-1">
              <Mail className="h-3 w-3" /> {email}
              <button
                type="button"
                aria-label={`Remove ${email}`}
                onClick={() => onChange({ ...draft, emails: draft.emails.filter((item) => item !== email) })}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            id="demo-meeting-email"
            type="email"
            placeholder="client@organization.co.za"
            value={emailInput}
            onChange={(event) => setEmailInput(event.target.value)}
            onKeyDown={onEmailKeyDown}
          />
          <Button type="button" variant="outline" onClick={addEmail}>
            Add
          </Button>
        </div>
        {emailError ? <p className="text-xs text-destructive">{emailError}</p> : null}
        {!draft.emails.length ? (
          <p className="text-xs text-muted-foreground">Add at least one client email for the meeting link.</p>
        ) : (
          <p className="text-xs text-muted-foreground">
            {draft.provider === "zoom"
              ? "The Zoom link is emailed to these addresses with replies going to your Zoom email."
              : "Google sends the calendar invitation with your Meet link from your Google account."}
          </p>
        )}
      </div>
    </div>
  );
}

export type DemoMeetingSummary = {
  calendarEventId: string;
  provider: DemoMeetingProvider;
  eventStatus: string;
  linkStatus: string;
  invitationStatus: string;
  ownerName: string;
  durationMinutes: number;
  joinUrl: string | null;
  attendeeEmails: string[];
  attendeeUserIds: string[];
};

type MeetingDemo = {
  id: string;
  type: string;
  status: string;
  organizationName: string;
  productLabel: string;
  scheduledDate: string;
  scheduledTime: string;
  notes: string | null;
  meeting: DemoMeetingSummary | null;
};

const providerName = (provider: DemoMeetingProvider) => (provider === "zoom" ? "Zoom" : "Google Meet");

// Demo details: shows the linked online meeting, or lets an editor book one for an upcoming
// Online demo (for example after a failed booking or a reschedule).
export function DemoMeetingPanel({
  demo,
  canEdit,
  defaultEmails,
}: {
  demo: MeetingDemo;
  canEdit: boolean;
  defaultEmails: string[];
}) {
  const upcoming = demo.status === "Scheduled" || demo.status === "Rescheduled";
  const meeting = demo.meeting;
  const activeMeeting = meeting && meeting.eventStatus !== "cancelled" ? meeting : null;
  const canBook = canEdit && upcoming && demo.type === "Online" && !activeMeeting;
  const providers = useDemoMeetingProviders(canBook);
  const [booking, setBooking] = useState(false);
  const [draft, setDraft] = useState<OnlineMeetingDraft>(() => emptyOnlineMeetingDraft(defaultEmails));
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBooking(false);
    setDraft(emptyOnlineMeetingDraft(meeting?.attendeeEmails.length ? meeting.attendeeEmails : defaultEmails));
    setRequestKey(crypto.randomUUID());
    // Reset when another demo opens or its schedule/meeting changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo.id, demo.scheduledDate, demo.scheduledTime, meeting?.calendarEventId]);

  // Start with the client and the people already on the demo (lead-booked demos have no contact).
  const meetingDefaults = useQuery(api.demos.getDemoMeetingDefaults, canBook ? { demoId: demo.id as never } : "skip");
  useEffect(() => {
    if (!meetingDefaults) return;
    setDraft((current) => ({
      ...current,
      emails: Array.from(new Set([...current.emails, ...meetingDefaults.emails])),
      userIds: Array.from(new Set([...(current.userIds ?? []), ...meetingDefaults.attendeeUserIds])),
    }));
  }, [meetingDefaults]);

  useEffect(() => {
    if (!draft.provider && providers.defaultProvider) {
      setDraft((current) => ({
        ...current,
        provider: (meeting?.provider && providers.isConnected(meeting.provider)
          ? meeting.provider
          : providers.defaultProvider) as DemoMeetingProvider,
        durationMinutes: meeting ? String(meeting.durationMinutes) : current.durationMinutes,
      }));
    }
  }, [providers, draft.provider, meeting]);

  if (demo.type !== "Online" && !meeting) return null;

  async function bookMeeting() {
    setSaving(true);
    try {
      await providers.createDemoMeeting({
        demoId: demo.id,
        draft,
        title: demoMeetingTitle(demo.organizationName, demo.productLabel),
        date: demo.scheduledDate,
        time: demo.scheduledTime,
        requestKey,
        notes: demo.notes ?? "",
      });
      toast.success("Online meeting booked", {
        description: `The ${providerName(draft.provider as DemoMeetingProvider)} link was sent to ${draft.emails.join(", ")}.`,
      });
      setBooking(false);
    } catch (error) {
      toast.error("Online meeting not created", {
        description: readableErrorMessage(error, "The meeting provider rejected the request."),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-2 rounded-lg border border-border/70 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Video className="h-4 w-4 text-primary" /> Online meeting
      </div>
      {activeMeeting ? (
        <div className="space-y-1.5 text-sm">
          <div>
            {providerName(activeMeeting.provider)} hosted by {activeMeeting.ownerName}
            {activeMeeting.attendeeEmails.length ? ` · sent to ${activeMeeting.attendeeEmails.join(", ")}` : ""}
          </div>
          {activeMeeting.joinUrl ? (
            <a
              href={activeMeeting.joinUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary underline"
            >
              Join {providerName(activeMeeting.provider)}
            </a>
          ) : (
            <p className="text-xs text-muted-foreground">
              {activeMeeting.linkStatus === "provisioning"
                ? "The meeting link is still being created…"
                : "Only the organizer and invited attendees can see the join link."}
            </p>
          )}
          {demo.status === "Cancelled" ? (
            <p className="text-xs text-destructive">
              This demo is cancelled but the online meeting is still active. Cancel it from Calendar.
            </p>
          ) : null}
        </div>
      ) : canBook ? (
        booking ? (
          <div className="space-y-2">
            <OnlineMeetingFields draft={draft} onChange={setDraft} providers={providers} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => setBooking(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={saving || !isOnlineMeetingDraftReady(draft, providers)}
                onClick={() => void bookMeeting()}
              >
                {saving ? "Booking..." : "Book & send link"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">No online meeting is booked for this demo yet.</p>
            <Button size="sm" variant="outline" onClick={() => setBooking(true)}>
              Create online meeting
            </Button>
          </div>
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          {meeting?.eventStatus === "cancelled" ? "The online meeting was cancelled." : "No online meeting is booked."}
        </p>
      )}
    </section>
  );
}
