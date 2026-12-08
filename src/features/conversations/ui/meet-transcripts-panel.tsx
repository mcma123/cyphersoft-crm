import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { AlertTriangle, CheckCircle2, Video } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatConversationDate } from "./conversation-format";

const CHECK_LABELS = {
  waiting: "Waiting for transcript",
  imported: "Imported",
  no_transcript: "No transcript",
  unavailable: "Can't read",
} as const;

/** Google Meet transcripts of meetings booked from the CRM come into Conversations automatically. */
export function MeetTranscriptsPanel() {
  const overview = useQuery(api.meetTranscripts.getMeetTranscriptOverview, {});

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Video className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold">Google Meet transcripts</h2>
          <p className="text-sm text-muted-foreground">
            When a Google Meet you booked from the CRM ends, its transcript comes into Conversations automatically (no
            extra software), gets an AI summary and playbook score, and is added to the lead, contact or demo it was booked
            for. Transcripts need a Google Workspace plan that includes Meet transcripts.
          </p>
        </div>
      </div>

      {overview === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {overview.canReadTranscripts ? (
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Your Google account is connected and ready.
              </div>
              <p className="text-xs text-muted-foreground">
                {overview.autoTranscribe
                  ? "New meetings you book are transcribed automatically."
                  : "In each meeting, click Activities > Transcripts > Start transcription (or turn on automatic transcripts in Google Meet's settings)."}
                {!overview.autoTranscribe && overview.autoTranscribeOffered
                  ? " Reconnect Google on the Calendar page to have new meetings transcribed automatically."
                  : ""}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="flex-1">
                {overview.needsReconnect
                  ? "Your Google connection expired. Reconnect it on the Calendar page."
                  : overview.googleConnected
                    ? "Reconnect Google on the Calendar page to give the CRM permission to read Meet transcripts."
                    : "Connect your Google account on the Calendar page, then book meetings with Google Meet from the CRM."}
              </span>
              <Button asChild size="sm" variant="outline">
                <Link to="/calendar">Open Calendar</Link>
              </Button>
            </div>
          )}

          {overview.recent.length ? (
            <div className="space-y-2">
              <div className="text-sm font-medium">Your recent Google Meets</div>
              <ul className="divide-y rounded-md border">
                {overview.recent.map((check) => (
                  <li key={check._id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate">{check.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatConversationDate(Date.parse(check.startAt))}
                        {check.lastMessage ? ` · ${check.lastMessage}` : ""}
                      </div>
                    </div>
                    <Badge variant={check.status === "imported" ? "outline" : "secondary"}>{CHECK_LABELS[check.status]}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
