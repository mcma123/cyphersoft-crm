import { createFileRoute } from "@tanstack/react-router";
import { TasksPage } from "@/features/tasks/ui/tasks-page";

export const Route = createFileRoute("/tasks")({
  head: () => ({ meta: [{ title: "Tasks - Cyphersoft CRM" }] }),
  // `?task=<id>` opens that task (global search and other deep links). `?status=<status>` opens
  // All Tasks filtered to that status (the dashboard Overdue Tasks card), then clears itself.
  validateSearch: (search: Record<string, unknown>): { task?: string; status?: string } => ({
    ...(typeof search.task === "string" && search.task ? { task: search.task } : {}),
    ...(typeof search.status === "string" && search.status.trim()
      ? { status: search.status.trim() }
      : {}),
  }),
  component: TasksPage,
});
