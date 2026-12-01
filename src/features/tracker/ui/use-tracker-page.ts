import { useCallback } from "react";
import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type {
  TrackerPriority,
  TrackerSheetTask,
  TrackerStatus,
  TrackerSummary,
  TrackerTask,
} from "@/features/tracker/domain/tracker";

export type TrackerData = {
  isAdmin: boolean;
  owners: { id: string; fullName: string }[];
  owner: { id: string; fullName: string } | null;
  tasks: TrackerTask[];
  summary: TrackerSummary;
  canEdit: boolean;
};

export type TrackerTextField = "task" | "due" | "nextStep";

export function trackerErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ConvexError && typeof error.data === "string") {
    return error.data;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useTrackerPage({ enabled, ownerUserId }: { enabled: boolean; ownerUserId?: string }) {
  const tracker = useQuery(
    api.tracker.getTracker,
    enabled ? { ownerUserId: ownerUserId ? (ownerUserId as Id<"users">) : undefined } : "skip",
  ) as TrackerData | undefined;

  const addTaskMutation = useMutation(api.tracker.addTask);
  const updateTaskMutation = useMutation(api.tracker.updateTask);
  const updateHistoryMutation = useMutation(api.tracker.updateHistory);
  const deleteTaskMutation = useMutation(api.tracker.deleteTask);
  const moveTaskMutation = useMutation(api.tracker.moveTask);
  const importTasksMutation = useMutation(api.tracker.importTasks);

  const run = useCallback(async <T,>(action: () => Promise<T>, fallback: string) => {
    try {
      return await action();
    } catch (error) {
      toast.error(trackerErrorMessage(error, fallback));
      return undefined;
    }
  }, []);

  const taskId = (id: string) => id as Id<"tracker_tasks">;
  // New and imported tasks go to the Tracker on screen (an admin may be editing a sales manager's).
  const viewedOwnerId = () => (tracker?.owner ? (tracker.owner.id as Id<"users">) : undefined);

  return {
    tracker,
    addTask: () => run(() => addTaskMutation({ ownerUserId: viewedOwnerId() }), "Could not add the task."),
    updateText: (id: string, field: TrackerTextField, value: string) =>
      run(() => updateTaskMutation({ taskId: taskId(id), [field]: value }), "Could not save the change."),
    updateStatus: (id: string, status: TrackerStatus) =>
      run(() => updateTaskMutation({ taskId: taskId(id), status }), "Could not update the status."),
    updatePriority: (id: string, priority: TrackerPriority) =>
      run(() => updateTaskMutation({ taskId: taskId(id), priority }), "Could not update the priority."),
    updateHistory: (id: string, history: { label: string; text: string; createdAt?: string }[]) =>
      run(async () => {
        await updateHistoryMutation({ taskId: taskId(id), history });
        return true;
      }, "Could not save the notes / history."),
    deleteTask: (id: string) => run(() => deleteTaskMutation({ taskId: taskId(id) }), "Could not delete the task."),
    moveTask: (id: string, direction: "up" | "down") =>
      run(() => moveTaskMutation({ taskId: taskId(id), direction }), "Could not move the task."),
    importTasks: async (tasks: TrackerSheetTask[]) => {
      const result = await run(() => importTasksMutation({ ownerUserId: viewedOwnerId(), tasks }), "Could not import the tracker.");
      if (result) toast.success(`Imported ${result.imported} task${result.imported === 1 ? "" : "s"}.`);
    },
  };
}
