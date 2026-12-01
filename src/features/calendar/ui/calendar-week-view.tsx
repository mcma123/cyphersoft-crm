import type { CalendarPageEvent } from "./use-calendar-page";

// Week view: Monday to Sunday, each day listing every event (no "+N more"). Clicking an event opens
// its details; clicking a day's heading opens that day in the Day view.

const weekdayFormatter = new Intl.DateTimeFormat("en-ZA", { weekday: "short" });

function chipClass(event: CalendarPageEvent) {
  return event.sourceType === "blocked_time"
    ? "bg-muted text-muted-foreground [background-image:repeating-linear-gradient(135deg,transparent,transparent_4px,rgba(0,0,0,0.05)_4px,rgba(0,0,0,0.05)_8px)] hover:bg-muted/70"
    : "bg-primary/10 text-primary hover:bg-primary/20";
}

export function eventTitle(event: CalendarPageEvent) {
  if (event.sourceType !== "blocked_time") return event.title;
  return `${event.blockScope === "team" ? "Team busy" : "Busy"}: ${event.title}`;
}

export function CalendarWeekView({
  days,
  todayKey,
  onOpenDay,
  onSelectEvent,
}: {
  days: Array<{ date: string; day: number; events: CalendarPageEvent[] }>;
  todayKey: string;
  onOpenDay: (date: string) => void;
  onSelectEvent: (event: CalendarPageEvent) => void;
}) {
  return (
    <div className="grid gap-2 md:grid-cols-7">
      {days.map((entry) => {
        const isToday = entry.date === todayKey;
        const weekday = weekdayFormatter.format(new Date(`${entry.date}T12:00:00`));
        return (
          <div
            key={entry.date}
            className={`flex min-h-[160px] flex-col rounded-md border p-2 ${isToday ? "border-primary bg-primary/5" : "border-border bg-card"}`}
          >
            <button
              type="button"
              className="mb-1 flex items-baseline gap-1.5 rounded px-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onClick={() => onOpenDay(entry.date)}
              title="Open this day"
            >
              <span className="text-xs font-medium text-muted-foreground">{weekday}</span>
              <span className={`text-sm font-semibold ${isToday ? "text-primary" : ""}`}>{entry.day}</span>
              {entry.events.length ? (
                <span className="ml-auto text-[10px] text-muted-foreground">
                  {entry.events.length} event{entry.events.length === 1 ? "" : "s"}
                </span>
              ) : null}
            </button>
            <div className="space-y-1">
              {entry.events.map((event) => (
                <button
                  type="button"
                  key={event.id}
                  onClick={() => onSelectEvent(event)}
                  title={`View details for ${event.title}`}
                  className={`block w-full rounded px-1.5 py-1 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${chipClass(event)}`}
                >
                  <div className="font-semibold">{event.startAt.slice(11, 16)}</div>
                  <div className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{eventTitle(event)}</div>
                  {event.ownerName ? <div className="truncate opacity-75">{event.ownerName}</div> : null}
                </button>
              ))}
              {!entry.events.length ? <div className="px-1 text-[11px] text-muted-foreground">No events</div> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
