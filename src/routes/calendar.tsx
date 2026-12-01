import { createFileRoute } from "@tanstack/react-router";
import { CalendarPage } from "@/features/calendar/ui/calendar-page";

export const Route = createFileRoute("/calendar")({
  head: () => ({ meta: [{ title: "Calendar - SYS CRM" }] }),
  component: CalendarPage,
});
