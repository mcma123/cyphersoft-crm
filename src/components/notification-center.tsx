import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { AlarmClock, Bell, BellRing, CalendarClock, Check, ClipboardCheck, FileCheck2, Video } from "lucide-react";

import { api } from "../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  formatDemoSchedule,
  useDemoReminderNotifications,
} from "@/features/demos/ui/use-demo-reminder-notifications";
import { quoteNotificationSearch } from "@/features/quotes/application/quote-notification-navigation";
import { useMeetingReminders } from "@/features/calendar/ui/use-meeting-reminders";
import { describeTaskReminder, useTaskReminders } from "@/features/tasks/ui/use-task-reminders";
import { taskReminderHeadline } from "../../convex/taskSchedule.lib";

export function NotificationCenter({ enabled, demosEnabled, quotesEnabled }: {
  enabled: boolean;
  demosEnabled: boolean;
  quotesEnabled: boolean;
}) {
  const navigate = useNavigate();
  const demos = useDemoReminderNotifications(enabled && demosEnabled);
  // Pop-up 30 minutes before each of the user's meetings (any module).
  const meetings = useMeetingReminders(enabled);
  // Pop-up when each of the user's own task reminders fires (e.g. 5 minutes before a call).
  const taskReminders = useTaskReminders(enabled);
  const quoteNotifications = useQuery(
    api.quotes.listQuoteNotifications,
    enabled && quotesEnabled ? {} : "skip",
  );
  const markReviewOutcomeSeen = useMutation(api.quotes.markReviewOutcomeSeen);
  const markConversionOutcomeSeen = useMutation(api.quotes.markConversionOutcomeSeen);
  const quoteItems = quoteNotifications ?? [];
  const actionableCount =
    demos.dueReminders.length + quoteItems.length + meetings.due.length + taskReminders.due.length;

  const openQuote = async (notification: (typeof quoteItems)[number]) => {
    await navigate({
      to: "/quotes",
      search: quoteNotificationSearch(notification.kind, String(notification.quoteId)),
    });
    if (notification.kind === "conversion_approved" || notification.kind === "conversion_returned") {
      void markConversionOutcomeSeen({ quoteId: notification.quoteId }).catch(() => undefined);
    } else if (notification.kind !== "review_requested" && notification.kind !== "conversion_requested") {
      void markReviewOutcomeSeen({ quoteId: notification.quoteId }).catch(() => undefined);
    }
  };

  if (!enabled) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={`relative ${quoteItems.length ? "text-primary ring-1 ring-primary/30" : "text-muted-foreground"}`}
          aria-label={actionableCount ? `${actionableCount} notifications need attention` : "Notifications"}
        >
          <Bell className="h-4 w-4" />
          {actionableCount ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
              {actionableCount > 9 ? "9+" : actionableCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="border-b p-4">
          <h2 className="text-sm font-semibold">Notifications</h2>
          <p className="text-xs text-muted-foreground">Reviews and reminders that need attention.</p>
        </div>
        <div className="max-h-[28rem] overflow-y-auto">
          <section>
            <div className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Meetings in the next 30 minutes</div>
            {meetings.due.length ? (
              meetings.due.map((meeting) => (
                <div key={meeting.id} className="flex items-center gap-3 border-b bg-primary/5 p-4">
                  <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{meeting.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {new Date(meeting.startAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </span>
                  {meeting.joinUrl ? (
                    <Button asChild size="sm" className="gap-1">
                      <a href={meeting.joinUrl} target="_blank" rel="noreferrer"><Video className="h-3.5 w-3.5" /> Join</a>
                    </Button>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="p-4 text-sm text-muted-foreground">No meetings starting soon.</p>
            )}
            {meetings.permission === "default" ? (
              <div className="border-b p-3">
                <Button size="sm" variant="outline" className="w-full gap-2" onClick={() => void meetings.enableDesktop()}>
                  <BellRing className="h-3.5 w-3.5" /> Enable desktop notifications
                </Button>
              </div>
            ) : null}
          </section>
          {taskReminders.due.length || taskReminders.upcoming.length ? (
            <section>
              <div className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Task reminders</div>
              {[...taskReminders.due, ...taskReminders.upcoming].map((task) => {
                const isDue = taskReminders.due.some((item) => item.id === task.id);
                return (
                  <button
                    key={task.id}
                    type="button"
                    className={`flex w-full items-center gap-3 border-b p-4 text-left transition-colors hover:bg-muted/50 ${isDue ? "bg-primary/5" : ""}`}
                    onClick={() => taskReminders.openTask(task.id)}
                  >
                    <AlarmClock className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{task.type}: {taskReminderHeadline(task)}</span>
                      <span className="block text-xs text-muted-foreground">{describeTaskReminder(task)}</span>
                    </span>
                    {isDue ? <Badge>Due</Badge> : null}
                  </button>
                );
              })}
            </section>
          ) : null}
          {quotesEnabled ? (
            <section>
              <div className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Quote reviews</div>
              {quoteNotifications === undefined ? (
                <p className="p-4 text-sm text-muted-foreground">Loading quote notifications...</p>
              ) : quoteItems.length ? (
                quoteItems.map((notification) => (
                  <button
                    key={`${notification.kind}-${notification.quoteId}`}
                    type="button"
                    className="flex w-full gap-3 border-b bg-primary/5 p-4 text-left transition-colors hover:bg-primary/10"
                    onClick={() => void openQuote(notification)}
                  >
                    {notification.kind === "review_requested" || notification.kind === "conversion_requested" ? <ClipboardCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{notification.message}</span>
                      <span className="block truncate text-xs text-muted-foreground">{notification.organizationName} · {notification.ownerName}</span>
                    </span>
                    <Badge className="shrink-0">New</Badge>
                  </button>
                ))
              ) : <p className="p-4 text-sm text-muted-foreground">No quote reviews need attention.</p>}
            </section>
          ) : null}
          {demosEnabled ? (
            <section>
              <div className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Upcoming demos</div>
              {demos.isLoading ? (
                <p className="p-4 text-sm text-muted-foreground">Loading reminders...</p>
              ) : demos.activeReminders.length ? (
                demos.activeReminders.map((reminder) => {
                  const isDue = demos.dueReminders.some((due) => due.demoId === reminder.demoId);
                  return (
                    <button key={reminder.demoId} type="button" className="flex w-full gap-3 border-b p-4 text-left transition-colors hover:bg-muted/50" onClick={() => void demos.acknowledgeAndOpen(reminder.demoId)}>
                      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{reminder.organizationName}</span>
                        <span className="block truncate text-xs text-muted-foreground">{reminder.productLabel} · {formatDemoSchedule(reminder.scheduledAt, demos.timeZone)}</span>
                      </span>
                      {reminder.acknowledgedAt ? <Check className="h-4 w-4 text-emerald-600" /> : isDue ? <Badge>Due</Badge> : null}
                    </button>
                  );
                })
              ) : <p className="p-4 text-sm text-muted-foreground">No upcoming demos.</p>}
            </section>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
