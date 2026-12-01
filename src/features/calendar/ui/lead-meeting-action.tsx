import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MeetingDialog, type MeetingDialogAttendee } from "./meeting-dialog";
import { useMeetingScheduler } from "./use-meeting-scheduler";

type LeadMeetingActionProps = {
  leadId: string;
  company: string;
  firstName: string;
  lastName: string;
  email: string;
};

type RecordMeetingActionProps = Omit<LeadMeetingActionProps, "leadId"> & {
  recordKind: "lead" | "contact";
  recordId: string;
};

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function LeadMeetingAction({ leadId, ...props }: LeadMeetingActionProps) {
  return <RecordMeetingAction recordKind="lead" recordId={leadId} {...props} />;
}

// Shared Schedule Meeting action for record drawers (Leads, Contacts): the record becomes the
// prefilled attendee of the shared meeting dialog.
export function RecordMeetingAction({
  recordKind,
  recordId,
  company,
  firstName,
  lastName,
  email,
}: RecordMeetingActionProps) {
  const scheduler = useMeetingScheduler(true);
  const googleIntegration = scheduler.integrations.find(
    (integration) => integration.provider === "google_meet",
  );
  const zoomIntegration = scheduler.integrations.find(
    (integration) => integration.provider === "zoom",
  );
  const personName = [firstName, lastName].filter(Boolean).join(" ").trim();
  const attendeeLabel = personName ? `${personName} · ${company}` : company;
  const normalizedEmail = email.trim().toLowerCase();
  const initialAttendees: MeetingDialogAttendee[] = validEmail(normalizedEmail)
    ? [
        {
          key: `${recordKind}:${recordId}`,
          userId: null,
          kind: recordKind,
          label: attendeeLabel,
          email: normalizedEmail,
        },
      ]
    : [];

  return (
    <MeetingDialog
      googleConnected={googleIntegration?.status === "connected"}
      zoomConnected={zoomIntegration?.status === "connected"}
      googleAccountEmail={googleIntegration?.providerEmail ?? null}
      zoomAccountEmail={zoomIntegration?.providerEmail ?? null}
      attendeeSearch={scheduler.attendeeSearch}
      attendeeResults={scheduler.attendeeResults}
      onAttendeeSearchChange={scheduler.setAttendeeSearch}
      onSubmit={scheduler.createMeeting}
      initialTitle={`Meeting with ${company}`}
      initialAttendeeLabel={attendeeLabel}
      initialAttendees={initialAttendees}
      trigger={
        <Button type="button" variant="outline" className="gap-2">
          <CalendarPlus className="h-4 w-4" /> Schedule Meeting
        </Button>
      }
    />
  );
}
