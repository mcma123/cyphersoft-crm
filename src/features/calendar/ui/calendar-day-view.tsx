import { Clock, ExternalLink, History, MapPin, Phone, Plus, UserRound, UsersRound, Video } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { eventTitle } from "./calendar-week-view";
import type { CalendarPageEvent } from "./use-calendar-page";

// Day view: every event on one day in full, earliest first. Clicking a card opens the same details
// dialog as the month grid (Change date, Add people, cancel). The header offers New meeting for
// today or a future day, and Record past meeting / demo for a past day.

const TYPE_LABELS: Record<string, string> = {
  meeting: "Meeting",
  demo: "Demo",
  task_reminder: "Task",
  follow_up: "Follow-up",
  blocked_time: "Busy",
};

function timeRange(event: CalendarPageEvent) {
  const start = event.startAt.slice(11, 16);
  const end = event.endAt ? event.endAt.slice(11, 16) : null;
  if (end && end !== start) return `${start} – ${end}`;
  return event.durationMinutes ? `${start} · ${event.durationMinutes} min` : start;
}

function locationText(event: CalendarPageEvent) {
  if (event.conferenceProvider === "google_meet") return { icon: Video, text: "Google Meet" };
  if (event.conferenceProvider === "zoom") return { icon: Video, text: "Zoom" };
  if (event.locationMode === "Phone") return { icon: Phone, text: "Phone call" };
  if (event.locationMode === "Onsite") return { icon: MapPin, text: "In person" };
  if (event.locationMode === "Video") return { icon: Video, text: "Online" };
  return null;
}

export function CalendarDayView({
  date,
  events,
  isPastDay,
  canEdit,
  onSelectEvent,
  onNewMeeting,
  onRecordPast,
}: {
  date: string;
  events: CalendarPageEvent[];
  isPastDay: boolean;
  canEdit: boolean;
  onSelectEvent: (event: CalendarPageEvent) => void;
  onNewMeeting: (date: string) => void;
  onRecordPast: (date: string) => void;
}) {
  const label = new Date(`${date}T12:00:00`).toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-base font-semibold">{label}</div>
          <div className="text-xs text-muted-foreground">
            {events.length} event{events.length === 1 ? "" : "s"}
          </div>
        </div>
        {canEdit ? (
          isPastDay ? (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onRecordPast(date)}>
              <History className="h-4 w-4" /> Record past meeting / demo
            </Button>
          ) : (
            <Button size="sm" className="gap-1.5" onClick={() => onNewMeeting(date)}>
              <Plus className="h-3.5 w-3.5" /> New meeting on this day
            </Button>
          )
        ) : null}
      </div>

      {events.length ? (
        <div className="space-y-2">
          {events.map((event) => {
            const isBlock = event.sourceType === "blocked_time";
            const location = locationText(event);
            return (
              <div
                key={event.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectEvent(event)}
                onKeyDown={(keyEvent) => {
                  if (keyEvent.key === "Enter" || keyEvent.key === " ") {
                    keyEvent.preventDefault();
                    onSelectEvent(event);
                  }
                }}
                title={`View details for ${event.title}`}
                className={`flex cursor-pointer gap-3 rounded-md border p-3 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isBlock
                    ? "bg-muted/60 [background-image:repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(0,0,0,0.04)_6px,rgba(0,0,0,0.04)_12px)]"
                    : "bg-card"
                }`}
              >
                <div className="w-28 shrink-0">
                  <div className="flex items-center gap-1 text-sm font-semibold">
                    <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                    {timeRange(event)}
                  </div>
                  <Badge variant="outline" className="mt-1 text-[10px]">
                    {TYPE_LABELS[event.sourceType] ?? event.sourceType}
                  </Badge>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-medium [overflow-wrap:anywhere]">{eventTitle(event)}</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {event.ownerName ? (
                      <span className="flex items-center gap-1">
                        <UserRound className="h-3.5 w-3.5" /> {event.ownerName}
                      </span>
                    ) : null}
                    {event.attendeeLabel ? (
                      <span className="flex items-center gap-1 [overflow-wrap:anywhere]">
                        <UsersRound className="h-3.5 w-3.5" /> {event.attendeeLabel}
                      </span>
                    ) : null}
                    {location ? (
                      <span className="flex items-center gap-1">
                        <location.icon className="h-3.5 w-3.5" /> {location.text}
                      </span>
                    ) : null}
                  </div>
                  {event.notes ? (
                    <div className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{event.notes}</div>
                  ) : null}
                </div>
                {event.joinUrl ? (
                  <Button
                    asChild
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5 self-start"
                    onClick={(clickEvent) => clickEvent.stopPropagation()}
                  >
                    <a href={event.joinUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" /> Join
                    </a>
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-md border border-dashed py-10 text-center text-sm text-muted-foreground">
          No events on this day.
        </div>
      )}
    </Card>
  );
}
