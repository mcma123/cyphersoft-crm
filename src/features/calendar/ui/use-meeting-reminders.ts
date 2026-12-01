import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import { meetingReminderDue, meetingReminderStage } from "../../../../convex/bookingSlots.lib";
import { meetingReminderShownKey, type UpcomingMeeting } from "../../../../convex/meetingReminders.lib";

const SHOWN_KEY = "cyphersoft:meeting-reminders-shown:v3";
// The query window moves in 5-minute steps (Convex caches results until data changes).
const WINDOW_STEP_MS = 5 * 60 * 1000;

type Meeting = UpcomingMeeting;
type OpenToast = { meeting: Meeting; content: string };

// Reminders (`<meetingId>:<startAt>:<30|15>`) already popped or seen in this browser, so a refresh
// or another tab does not show them again. The start time is part of the key, so a rescheduled
// meeting pops again at its new time.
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
    const kept = Object.fromEntries(Object.entries(shown).filter(([, startAt]) => Date.parse(startAt) > cutoff));
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(kept));
  } catch {
    // Storage may be blocked; the pop-up then shows once per page load instead.
  }
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });
}

function describe(meeting: Meeting) {
  const minutes = Math.max(1, Math.round((Date.parse(meeting.startAt) - Date.now()) / 60_000));
  return `Starts at ${formatTime(meeting.startAt)} (in ${minutes} min).`;
}

function desktopPermission() {
  return typeof window !== "undefined" && "Notification" in window ? window.Notification.permission : "unsupported";
}

const toastId = (meetingId: string) => `meeting-reminder-${meetingId}`;

/**
 * Pop-up (and desktop notification when allowed) 30 minutes and again 15 minutes before each of
 * the user's meetings and demos. Each reminder pops once; opening the calendar marks it seen.
 * Pop-ups follow the live data: a deleted or cancelled meeting closes its pop-up, and a changed
 * time or join link updates the open pop-up (and a new time pops again when it is due).
 */
export function useMeetingReminders(enabled: boolean) {
  const navigate = useNavigate();
  const onCalendar = useRouterState({ select: (state) => state.location.pathname.startsWith("/calendar") });
  const [now, setNow] = useState(() => Date.now());
  const from = Math.floor(now / WINDOW_STEP_MS) * WINDOW_STEP_MS;
  const meetings = useQuery(api.calendar.listMyUpcomingMeetings, enabled ? { from } : "skip") as Meeting[] | undefined;
  const [permission, setPermission] = useState(desktopPermission);
  const openToasts = useRef(new Map<string, OpenToast>());
  const desktopNotifications = useRef(new Map<string, Notification>());

  useEffect(() => {
    if (!enabled) return;
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, [enabled]);

  const due = useMemo(() => (meetings ?? []).filter((meeting) => meetingReminderDue(meeting.startAt, now)), [meetings, now]);

  const showToast = useCallback(
    (meeting: Meeting) => {
      const content = `${meeting.title}|${describe(meeting)}|${meeting.joinUrl ?? ""}`;
      if (openToasts.current.get(meeting.id)?.content === content) return;
      openToasts.current.set(meeting.id, { meeting, content });
      // Same id: Sonner updates an open pop-up in place.
      toast.info(`Meeting soon: ${meeting.title}`, {
        id: toastId(meeting.id),
        description: describe(meeting),
        duration: Infinity,
        closeButton: true,
        onDismiss: () => openToasts.current.delete(meeting.id),
        action: meeting.joinUrl
          ? { label: "Join", onClick: () => window.open(meeting.joinUrl!, "_blank", "noopener,noreferrer") }
          : { label: "View calendar", onClick: () => void navigate({ to: "/calendar" }) },
      });
    },
    [navigate],
  );

  const closeReminder = useCallback((id: string) => {
    toast.dismiss(toastId(id));
    openToasts.current.delete(id);
    desktopNotifications.current.get(id)?.close();
    desktopNotifications.current.delete(id);
  }, []);

  useEffect(() => {
    if (meetings === undefined) return;
    // Close reminders whose meeting started, was deleted or cancelled, or moved out of the window.
    const dueIds = new Set(due.map((meeting) => meeting.id));
    for (const id of [...openToasts.current.keys(), ...desktopNotifications.current.keys()]) {
      if (!dueIds.has(id)) closeReminder(id);
    }

    // Keep open pop-ups in step with the meeting: new time, new join link, minutes left.
    for (const meeting of due) {
      if (openToasts.current.has(meeting.id)) showToast(meeting);
    }

    const shown = readShown();
    let changed = false;
    for (const meeting of due) {
      const stage = meetingReminderStage(meeting.startAt, now);
      if (!stage) continue;
      const key = meetingReminderShownKey(meeting, stage);
      if (shown[key]) continue;
      shown[key] = meeting.startAt;
      changed = true;
      // Viewing the calendar counts as seeing the reminder.
      if (onCalendar) {
        closeReminder(meeting.id);
        continue;
      }
      openToasts.current.delete(meeting.id);
      showToast(meeting);
      if (desktopPermission() === "granted") {
        try {
          desktopNotifications.current.get(meeting.id)?.close();
          const notification = new window.Notification(`Meeting soon: ${meeting.title}`, {
            body: describe(meeting),
            tag: `meeting-${meeting.id}`,
          });
          notification.onclick = () => {
            window.focus();
            if (meeting.joinUrl) window.open(meeting.joinUrl, "_blank", "noopener,noreferrer");
          };
          notification.onclose = () => desktopNotifications.current.delete(meeting.id);
          desktopNotifications.current.set(meeting.id, notification);
        } catch {
          // Some browsers only allow notifications from a service worker; the in-app pop-up still shows.
        }
      }
    }
    if (changed) writeShown(shown);
  }, [closeReminder, due, meetings, now, onCalendar, showToast]);

  useEffect(() => {
    // Opening the calendar closes any reminder that is already showing.
    if (!onCalendar) return;
    for (const id of [...openToasts.current.keys()]) {
      toast.dismiss(toastId(id));
      openToasts.current.delete(id);
    }
  }, [onCalendar]);

  const enableDesktop = useCallback(async () => {
    if (desktopPermission() === "unsupported") return;
    setPermission(await window.Notification.requestPermission());
  }, []);

  return { due, permission, enableDesktop };
}
