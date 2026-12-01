import { useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Loader2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { AttendeePicker, peopleToAttendeeArgs, type AttendeePerson } from "./attendee-picker";

/**
 * Options > Add people for a meeting or demo. `meetingId` is a calendar event id or
 * "demo:<demoId>". Team members get a CRM email (and the Google invitation for Google Meet);
 * outside emails get the Google / Zoom invitation.
 */
export function ManageAttendeesDialog({
  meetingId,
  open,
  onOpenChange,
}: {
  meetingId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const details = useQuery(
    api.calendar.getMeetingAttendees,
    open && meetingId ? { meetingId } : "skip",
  );
  const updateAttendees = useAction(api.calendarIntegrations.updateMeetingAttendees);
  const [people, setPeople] = useState<AttendeePerson[]>([]);
  const [saving, setSaving] = useState(false);

  // Load the current people each time the dialog opens.
  const loadedKey = details ? `${meetingId}:${open}` : null;
  useEffect(() => {
    if (!details || !open) return;
    setPeople([
      ...details.people.map((person) => ({
        key: `user:${person.userId}`,
        userId: String(person.userId),
        label: person.name,
        email: person.email,
      })),
      ...details.externalEmails.map((email) => ({
        key: `email:${email}`,
        userId: null,
        label: email,
        email,
      })),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedKey]);

  async function save() {
    if (!meetingId) return;
    setSaving(true);
    try {
      const result = await updateAttendees({ meetingId, ...peopleToAttendeeArgs(people) });
      const parts = [
        result.added ? `${result.added} added` : "",
        result.removed ? `${result.removed} removed` : "",
      ].filter(Boolean);
      toast.success(parts.length ? `People updated: ${parts.join(", ")}` : "No changes to save", {
        description: result.invitesFailed
          ? `${result.invitesFailed} invitation emails failed. Check the email log.`
          : result.added
            ? details?.conferenceProvider === "google_meet"
              ? "Google is sending them the calendar invitation and team members get a CRM email."
              : "New people are being notified by email."
            : undefined,
      });
      onOpenChange(false);
    } catch (error) {
      toast.error("Could not update people", {
        description: readableErrorMessage(error, "Please try again."),
      });
    } finally {
      setSaving(false);
    }
  }

  const readOnly = !details?.canManage || Boolean(details?.blocker);

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UsersRound className="h-5 w-5 text-primary" /> People
          </DialogTitle>
          <DialogDescription>
            {details ? details.title : "Loading…"}
            {details?.conferenceProvider === "google_meet"
              ? " · Google sends new guests the calendar invitation with the Meet link."
              : details?.conferenceProvider === "zoom"
                ? " · New guests are emailed the Zoom link."
                : ""}
          </DialogDescription>
        </DialogHeader>

        {!details ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-4">
            {details.blocker ? (
              <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">{details.blocker}</p>
            ) : !details.canManage ? (
              <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
                Only the organizer, the salesperson, or a Sales Manager can change who is invited.
              </p>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="add-people-search">
                {readOnly ? `Invited (${people.length})` : `Add people · ${people.length} invited`}
              </Label>
              <AttendeePicker people={people} onChange={setPeople} active={open} readOnly={readOnly} />
              {details.otherLabel ? (
                <p className="text-xs text-muted-foreground">Also attending: {details.otherLabel}</p>
              ) : null}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {!readOnly ? (
            <Button onClick={() => void save()} disabled={saving || !details}>
              {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Save people
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
