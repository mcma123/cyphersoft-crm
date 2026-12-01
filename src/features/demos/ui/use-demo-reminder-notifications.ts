import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import { meetingReminderDue } from "../../../../convex/bookingSlots.lib";

export function useDemoReminderNotifications(enabled: boolean) {
  const navigate = useNavigate();
  const result = useQuery(api.demos.listMyDemoReminders, enabled ? {} : "skip");
  const ensureReminderTimes = useMutation(api.demos.ensureMyDemoReminderTimes);
  const acknowledgeReminder = useMutation(api.demos.acknowledgeDemoReminder);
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
  // Due only in the 30 minutes before the demo. The pop-ups themselves come from
  // useMeetingReminders (30 and 15 minutes before), which already includes demos.
  const dueReminders = useMemo(
    () =>
      activeReminders.filter(
        (reminder) => !reminder.acknowledgedAt && meetingReminderDue(reminder.scheduledAt, now),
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

  return {
    isLoading: enabled && result === undefined,
    activeReminders,
    dueReminders,
    timeZone: result?.timeZone,
    acknowledgeAndOpen,
  };
}

export function formatDemoSchedule(value: string, timeZone = "Africa/Johannesburg") {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
