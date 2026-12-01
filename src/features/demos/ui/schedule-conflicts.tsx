// Double-booking warning for moving a demo: lists the salesperson's demos and meetings that already
// use the new slot (calendar.findScheduleConflicts). Callers ask for "Move anyway" before saving.
import { useQuery } from "convex/react";
import { AlertTriangle } from "lucide-react";
import { api } from "../../../../convex/_generated/api";

export type ScheduleConflict = {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  salespersonName: string;
};

/** Clashes for the demo at the given date/time; [] while loading, unchanged, or incomplete. */
export function useScheduleConflicts(
  demoId: string | null | undefined,
  scheduledDate: string,
  scheduledTime: string,
  enabled = true,
) {
  const ready = Boolean(enabled && demoId && /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) && /^\d{2}:\d{2}/.test(scheduledTime));
  const conflicts = useQuery(
    api.calendar.findScheduleConflicts,
    ready ? { demoId: demoId as never, scheduledDate, scheduledTime: scheduledTime.slice(0, 5) } : "skip",
  ) as ScheduleConflict[] | undefined;
  return { conflicts: conflicts ?? [], checking: ready && conflicts === undefined };
}

function timeRange(conflict: ScheduleConflict) {
  const day = new Date(`${conflict.startAt.slice(0, 10)}T00:00:00`).toLocaleDateString("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${day}, ${conflict.startAt.slice(11, 16)}–${conflict.endAt.slice(11, 16)}`;
}

export function ScheduleConflictNotice({ conflicts }: { conflicts: readonly ScheduleConflict[] }) {
  if (!conflicts.length) return null;
  return (
    <div
      role="alert"
      className="flex gap-2.5 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <div className="font-medium">
          This time is already booked for {conflicts[0].salespersonName || "the salesperson"}
        </div>
        <ul className="mt-1 space-y-0.5">
          {conflicts.slice(0, 5).map((conflict) => (
            <li key={conflict.id} className="break-words">
              {conflict.title} · {timeRange(conflict)}
            </li>
          ))}
        </ul>
        <div className="mt-1 text-xs opacity-80">Pick another time, or choose Move anyway to double-book.</div>
      </div>
    </div>
  );
}
