import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { DemoMeetingProvider } from "./demo-online-meeting";

/** The parts of a demo row (`demos.listDemos` / `demos.getDemo`) a reschedule needs. */
export type ReschedulableDemo = {
  id: string;
  organizationName: string;
  productLabel: string;
  notes: string | null;
  meeting: {
    provider: DemoMeetingProvider;
    eventStatus: string;
    durationMinutes: number;
    attendeeEmails: string[];
    attendeeUserIds: string[];
  } | null;
};

/**
 * "Change date" for a demo, shared by the Demos page and the Calendar page. The server moves the
 * demo, keeps the people on it, books an Online demo's new Google Meet / Zoom meeting (same
 * provider and length), and emails the lead and everyone on it the new time with the join link.
 */
export function useRescheduleDemo(_enabled: boolean) {
  const rescheduleDemoMutation = useMutation(api.demos.rescheduleDemo);

  return async function rescheduleDemo(
    _demo: ReschedulableDemo | null | undefined,
    demoId: string,
    scheduledDate: string,
    scheduledTime: string,
  ) {
    await rescheduleDemoMutation({ demoId: demoId as never, scheduledDate, scheduledTime });
  };
}
