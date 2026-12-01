import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import { taskReminderDue, taskReminderHeadline } from "../../../../convex/taskSchedule.lib";

const SHOWN_KEY = "cyphersoft:task-reminders-shown:v1";
// The query window moves in 5-minute steps (Convex caches results until data changes).
const WINDOW_STEP_MS = 5 * 60 * 1000;

export type TaskReminder = {
  id: string;
  title: string;
  type: string;
  contactName: string | null;
  linkedEntityLabel: string | null;
  dueDate: string;
  dueTime: string | null;
  reminderAt: string;
  reminderMinutesBefore: number | null;
};

// Reminders (`<taskId>:<reminderAt>`) already popped in this browser, so a refresh or another tab does
// not show them again; a changed reminder time pops again.
function readShown(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function writeShown(shown: Record<string, string>) {
  try {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const kept = Object.fromEntries(Object.entries(shown).filter(([, at]) => Date.parse(at) > cutoff));
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(kept));
  } catch {
    // Storage may be blocked; the pop-up then shows once per page load instead.
  }
}

/** "Due at 14:30 (in 5 min)" for a timed task, otherwise the due day. */
export function describeTaskReminder(task: TaskReminder, now = Date.now()) {
  if (!task.dueTime) return task.dueDate ? `Due ${task.dueDate}.` : "Reminder.";
  const [hour, minute] = task.dueTime.split(":").map(Number);
  const [year, month, day] = task.dueDate.split("-").map(Number);
  const dueMs = new Date(year, month - 1, day, hour, minute).getTime();
  const minutes = Math.round((dueMs - now) / 60_000);
  const when = minutes > 0 ? ` (in ${minutes} min)` : minutes < 0 ? ` (${-minutes} min ago)` : " (now)";
  return `Due at ${task.dueTime}${when}.`;
}

const toastId = (taskId: string) => `task-reminder-${taskId}`;

/**
 * Pop-up (and desktop notification when allowed) when each of the user's own task reminders fires,
 * e.g. 5 minutes before a call. Each reminder pops once per browser; a task that is completed,
 * archived, or rescheduled closes its pop-up.
 */
export function useTaskReminders(enabled: boolean) {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  const from = new Date(Math.floor(now / WINDOW_STEP_MS) * WINDOW_STEP_MS).toISOString();
  const reminders = useQuery(api.tasks.listMyTaskReminders, enabled ? { from } : "skip") as
    | TaskReminder[]
    | undefined;
  const openToasts = useRef(new Map<string, string>());

  useEffect(() => {
    if (!enabled) return;
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, [enabled]);

  const due = useMemo(
    () =>
      (reminders ?? []).filter((task) =>
        taskReminderDue({ reminderAt: task.reminderAt, status: "To Do" }, now),
      ),
    [reminders, now],
  );
  const upcoming = useMemo(
    () => (reminders ?? []).filter((task) => Date.parse(task.reminderAt) > now),
    [reminders, now],
  );

  const openTask = useCallback(
    (taskId: string) => void navigate({ to: "/tasks", search: { task: taskId } as never }),
    [navigate],
  );

  useEffect(() => {
    if (reminders === undefined) return;
    const dueKeys = new Map(due.map((task) => [task.id, `${task.id}:${task.reminderAt}`]));
    // Close pop-ups for tasks completed, archived, or moved to another time.
    for (const [id, key] of openToasts.current) {
      if (dueKeys.get(id) !== key) {
        toast.dismiss(toastId(id));
        openToasts.current.delete(id);
      }
    }

    const shown = readShown();
    let changed = false;
    for (const task of due) {
      const key = `${task.id}:${task.reminderAt}`;
      if (shown[key]) continue;
      shown[key] = task.reminderAt;
      changed = true;
      const headline = `${task.type}: ${taskReminderHeadline(task)}`;
      openToasts.current.set(task.id, key);
      toast.info(headline, {
        id: toastId(task.id),
        description: describeTaskReminder(task, now),
        duration: Infinity,
        closeButton: true,
        onDismiss: () => openToasts.current.delete(task.id),
        action: { label: "Open task", onClick: () => openTask(task.id) },
      });
      if (typeof window !== "undefined" && "Notification" in window && window.Notification.permission === "granted") {
        try {
          const notification = new window.Notification(`Reminder · ${headline}`, {
            body: describeTaskReminder(task, now),
            tag: `task-${task.id}`,
          });
          notification.onclick = () => {
            window.focus();
            openTask(task.id);
          };
        } catch {
          // Some browsers only allow notifications from a service worker; the in-app pop-up still shows.
        }
      }
    }
    if (changed) writeShown(shown);
  }, [due, now, openTask, reminders]);

  return { due, upcoming, openTask };
}
