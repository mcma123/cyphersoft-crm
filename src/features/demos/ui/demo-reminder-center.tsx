import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Bell, CalendarClock, Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Props = {
  enabled: boolean;
};

export function DemoReminderCenter({ enabled }: Props) {
  const navigate = useNavigate();
  const result = useQuery(api.demos.listMyDemoReminders, enabled ? {} : "skip");
  const ensureReminderTimes = useMutation(api.demos.ensureMyDemoReminderTimes);
  const acknowledgeReminder = useMutation(api.demos.acknowledgeDemoReminder);
  const shownReminderIds = useRef(new Set<string>());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    void ensureReminderTimes({}).catch(() => {});
  }, [enabled, ensureReminderTimes]);

  useEffect(() => {
    if (!enabled) return;
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, [enabled]);

  const activeReminders = useMemo(
    () => (result?.reminders ?? []).filter((reminder) => Date.parse(reminder.scheduledAt) > now),
    [now, result?.reminders],
  );
  const dueReminders = useMemo(
    () =>
      activeReminders.filter(
        (reminder) => !reminder.acknowledgedAt && Date.parse(reminder.reminderAt) <= now,
      ),
    [activeReminders, now],
  );

  const acknowledgeAndOpen = useCallback(
    async (demoId: string) => {
      try {
        await acknowledgeReminder({ demoId: demoId as never });
        await navigate({ to: "/demos" });
      } catch (error) {
        toast.error("Reminder could not be updated", {
          description: error instanceof Error ? error.message : "Please try again.",
        });
      }
    },
    [acknowledgeReminder, navigate],
  );

  useEffect(() => {
    for (const reminder of dueReminders) {
      if (shownReminderIds.current.has(reminder.demoId)) continue;
      shownReminderIds.current.add(reminder.demoId);
      toast.info(`Demo reminder: ${reminder.organizationName}`, {
        id: `demo-reminder-${reminder.demoId}`,
        description: `${reminder.productLabel} is scheduled for ${formatSchedule(
          reminder.scheduledAt,
          result?.timeZone,
        )}.`,
        duration: 15_000,
        action: {
          label: "View demo",
          onClick: () => void acknowledgeAndOpen(reminder.demoId),
        },
      });
    }
  }, [acknowledgeAndOpen, dueReminders, result?.timeZone]);

  if (!enabled) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-muted-foreground"
          aria-label={
            dueReminders.length
              ? `${dueReminders.length} demo reminders due`
              : "Upcoming demo reminders"
          }
        >
          <Bell className="h-4 w-4" />
          {dueReminders.length ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
              {dueReminders.length > 9 ? "9+" : dueReminders.length}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b p-4">
          <h2 className="text-sm font-semibold">Upcoming demos</h2>
          <p className="text-xs text-muted-foreground">Reminders appear 24 hours beforehand.</p>
        </div>
        <div className="max-h-96 overflow-y-auto">
          {result === undefined ? (
            <p className="p-4 text-sm text-muted-foreground">Loading reminders...</p>
          ) : activeReminders.length ? (
            activeReminders.map((reminder) => {
              const isDue = !reminder.acknowledgedAt && Date.parse(reminder.reminderAt) <= now;
              return (
                <button
                  key={reminder.demoId}
                  type="button"
                  className="flex w-full gap-3 border-b p-4 text-left transition-colors last:border-b-0 hover:bg-muted/50"
                  onClick={() => void acknowledgeAndOpen(reminder.demoId)}
                >
                  <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {reminder.organizationName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {reminder.productLabel} ·{" "}
                      {formatSchedule(reminder.scheduledAt, result.timeZone)}
                    </span>
                  </span>
                  {reminder.acknowledgedAt ? (
                    <Check
                      className="h-4 w-4 shrink-0 text-emerald-600"
                      aria-label="Acknowledged"
                    />
                  ) : isDue ? (
                    <Badge className="shrink-0">Due</Badge>
                  ) : null}
                </button>
              );
            })
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No upcoming demos.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function formatSchedule(value: string, timeZone = "Africa/Johannesburg") {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
