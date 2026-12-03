import { TASK_DUE_BUCKETS } from "../../../../convex/taskDueFilter.lib";
import { RecordLink } from "@/components/record-link";
import { DEFAULT_TASK_REMINDER_MINUTES, TASK_REMINDER_PRESETS } from "../../../../convex/taskSchedule.lib";
import { NO_TASK_REMINDER } from "@/features/tasks/ui/task-schedule-fields";
import {
  AlertTriangle,
  PencilLine,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bell,
  CalendarDays,
  Calendar,
  CheckCheck,
  ClipboardList,
  ListChecks,
  Mail,
  MessageCircle,
  Phone,
  Repeat,
  Trash2,
  Users as UsersIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Route as TasksRoute } from "@/routes/tasks";
import { api } from "../../../../convex/_generated/api";
import { AppShell } from "@/components/app-shell";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EntityFormDialog } from "@/components/entity-form-dialog";
import { ImportDataButton } from "@/components/import-data-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { readableErrorMessage, showArchiveErrorToast } from "@/lib/archive-error-toast";
import { taskImportColumns } from "@/features/tasks/application/task-spreadsheet";
import type { BulkTaskStateChange } from "@/features/tasks/application/bulk-task-state";
import { defaultFollowUpDueDate } from "@/features/tasks/application/follow-up-task-defaults";
import { isValidTaskDueDate } from "../../../../convex/taskFollowUp.lib";
import {
  BULK_TASK_STATUSES,
  TASK_PRIORITIES,
  TASK_TYPES,
  canDropTaskOnColumn,
  taskBoardColumn,
} from "@/features/tasks/domain/task";
import { kanbanColumnClassName, useKanbanDrag } from "@/components/kanban-drag";
import { FollowUpTaskDialog, type FollowUpSourceTask } from "./follow-up-task-dialog";
import { TaskFilterPopover } from "./task-filter-popover";
import { SortMenu } from "@/components/sort-menu";
import { TaskBulkEmailDialog } from "./task-bulk-email-dialog";
import { ArchiveScopeToggle, type ArchiveScope } from "@/components/archive-scope-toggle";
import { archiveSummary } from "../../../../convex/recordArchive.lib";
import { TaskDetailSheet } from "./task-detail-sheet";
import { useTasksPage } from "./use-tasks-page";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { useAssignableOwners } from "@/hooks/use-assignable-owners";
import { useSession } from "@/lib/use-session";
import { withTaskViewFilter } from "@/features/tasks/application/task-views";
import { bulkUpdateSummary } from "../../../../convex/bulkUpdate.lib";
import { TASK_BULK_UPDATE_LABELS } from "../../../../convex/taskBulkUpdate.lib";

const prio: Record<string, string> = {
  Urgent: "bg-primary text-primary-foreground",
  High: "bg-rose-100 text-rose-700",
  Medium: "bg-amber-100 text-amber-700",
  Low: "bg-slate-100 text-slate-600",
};

const statusColor: Record<string, string> = {
  "To Do": "bg-slate-100 text-slate-700",
  "In Progress": "bg-blue-100 text-blue-700",
  Waiting: "bg-amber-100 text-amber-700",
  Done: "bg-emerald-100 text-emerald-700",
  Overdue: "bg-primary/15 text-primary",
};

const typeIcon: Record<string, typeof Phone> = {
  Call: Phone,
  Email: Mail,
  WhatsApp: MessageCircle,
  Meeting: UsersIcon,
  Admin: ClipboardList,
  Proposal: Mail,
  "Follow-up": ArrowRight,
};

function initials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function TasksPage() {
  const page = useTasksPage();
  const routeSearch = TasksRoute.useSearch();
  const navigate = useNavigate();
  const { session, profileKey } = useSession();
  const { viewsWorkspace } = page;

  // ?status=<status> (dashboard Overdue Tasks card): show All Tasks, active, filtered to that
  // status only, over the same tasks the dashboard counts (everyone's for administrators and
  // sales managers, otherwise the viewer's own).
  useEffect(() => {
    if (!routeSearch.status || !session) return;
    if (viewsWorkspace.activeViewId !== null) {
      viewsWorkspace.activateView(null);
      return;
    }
    const scope = profileKey === "admin" || profileKey === "sales_manager" ? "all" : "mine";
    viewsWorkspace.updateActiveConfiguration((current) =>
      withTaskViewFilter(
        {
          ...current,
          filters: [],
          searchText: "",
          options: { ...current.options, scope, archiveScope: "active" },
        },
        "status",
        routeSearch.status ?? "",
      ),
    );
    void navigate({
      to: "/tasks",
      search: routeSearch.task ? { task: routeSearch.task } : {},
      replace: true,
    });
  }, [navigate, profileKey, routeSearch.status, routeSearch.task, session, viewsWorkspace]);
  const [isFieldUpdateOpen, setIsFieldUpdateOpen] = useState(false);
  const assignableOwners = useAssignableOwners(page.canEdit);
  // Memoized: the shared dialog resets its form when the field list identity changes.
  const taskUpdateFields = useMemo<BulkUpdateFieldDef[]>(() => [
    {
      key: "owner",
      label: TASK_BULK_UPDATE_LABELS.owner,
      type: "select",
      options: assignableOwners.map((owner) => ({
        value: owner.id,
        label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
      })),
    },
    {
      key: "status",
      label: TASK_BULK_UPDATE_LABELS.status,
      type: "select",
      options: BULK_TASK_STATUSES.map((status) => ({ value: status, label: status })),
    },
    {
      key: "priority",
      label: TASK_BULK_UPDATE_LABELS.priority,
      type: "select",
      options: TASK_PRIORITIES.map((priority) => ({ value: priority, label: priority })),
    },
    {
      key: "type",
      label: TASK_BULK_UPDATE_LABELS.type,
      type: "select",
      options: TASK_TYPES.map((type) => ({ value: type, label: type })),
    },
    { key: "dueDate", label: TASK_BULK_UPDATE_LABELS.dueDate, type: "date" },
  ], [assignableOwners]);
  const [deletingTask, setDeletingTask] = useState<(typeof page.tasks)[number] | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [pendingBulkChange, setPendingBulkChange] = useState<BulkTaskStateChange | null>(null);
  const [isUpdatingState, setIsUpdatingState] = useState(false);
  const [followUpTasks, setFollowUpTasks] = useState<FollowUpSourceTask[]>([]);
  const [emailTaskIds, setEmailTaskIds] = useState<string[]>([]);
  const [pendingArchiveAction, setPendingArchiveAction] = useState<
    "archive" | "restore" | "linked-leads" | null
  >(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const isArchivedView = page.archiveScope === "archived";
  // Archived tasks are read-only until restored; editing affordances are hidden in that view.
  const canEditTasks = page.canEdit && !isArchivedView;
  const canSelect = page.canEdit || page.canDelete;
  // Board columns follow the summary cards (Overdue / Due today / Next 7 days / Later), which come
  // from due dates, so cards are not dragged; tick a card to mark it done.
  const boardDrag = useKanbanDrag<(typeof page.tasks)[number], string>({
    enabled: false,
    getId: (task) => task.id,
    getColumn: (task) => task.dueBucket,
    canDrop: (task, column) =>
      canDropTaskOnColumn(task, column, new Date().toLocaleDateString("en-CA")),
    onMove: async (task, column) => {
      try {
        await handleSaveTaskState(task.id, column, task.priority);
        toast.success("Task status updated", { description: `${task.title} moved to ${column}.` });
      } catch (error) {
        toast.error("Status update failed", {
          description: readableErrorMessage(error, "Failed to update the task status."),
        });
        throw error;
      }
    },
  });
  const isSelectable = (task: (typeof page.tasks)[number]) =>
    isArchivedView ? (page.canEdit && task.canArchive) || task.canDelete : page.canEdit || task.canDelete;

  useEffect(() => {
    setSelectedTaskIds((current) => {
      const selectableIds = new Set(page.tasks.filter(isSelectable).map((task) => task.id));
      const next = new Set(Array.from(current).filter((taskId) => selectableIds.has(taskId)));
      return next.size === current.size ? current : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.tasks, page.canEdit, isArchivedView]);

  const selectableTasks = page.tasks.filter(isSelectable);
  const allTasksSelected =
    selectableTasks.length > 0 && selectableTasks.every((task) => selectedTaskIds.has(task.id));
  const selectedCount = selectedTaskIds.size;
  const deletableSelectedIds = page.tasks
    .filter((task) => task.canDelete && selectedTaskIds.has(task.id))
    .map((task) => task.id);
  const deletableSelectedCount = deletableSelectedIds.length;
  const selectedTaskTitles = page.tasks
    .filter((task) => task.canDelete && selectedTaskIds.has(task.id))
    .slice(0, 3)
    .map((task) => task.title);
  // The open task may be outside the current scope or filters (a deep link, or an edit/refresh moved it out of
  // the list), so it is also loaded on its own. The pop-up stays open until the user closes it or the task is
  // deleted; while the lookup loads it keeps showing the last copy.
  const listedTask = page.tasks.find((task) => task.id === selectedTaskId) ?? null;
  const linkedTask = useQuery(
    api.tasks.getTask,
    selectedTaskId && !listedTask ? { taskId: selectedTaskId } : "skip",
  );
  const lastShownTask = useRef<typeof listedTask>(null);
  const selectedTask = !selectedTaskId
    ? null
    : (listedTask ??
      (linkedTask && linkedTask.id === selectedTaskId
        ? linkedTask
        : linkedTask === undefined && lastShownTask.current?.id === selectedTaskId
          ? lastShownTask.current
          : null));
  useEffect(() => {
    lastShownTask.current = selectedTask;
  }, [selectedTask]);
  // Send the whole selection: the server refuses mixed-ownership batches and names the blocked tasks.
  const archivableSelectedIds = page.canEdit
    ? page.tasks.filter((task) => selectedTaskIds.has(task.id)).map((task) => task.id)
    : [];
  const archivableSelectedCount = archivableSelectedIds.length;

  const activeViewId = page.viewsWorkspace.activeViewId;
  useEffect(() => {
    setSelectionMode(false);
    setSelectedTaskIds(new Set());
    setSelectedTaskId(null);
  }, [activeViewId]);

  // `?task=<id>` opens that task's panel (after the view reset above, which also runs on load).
  useEffect(() => {
    if (routeSearch.task) setSelectedTaskId(routeSearch.task);
  }, [routeSearch.task]);

  function changeArchiveScope(scope: ArchiveScope) {
    cancelSelection();
    setSelectedTaskId(null);
    page.setArchiveScope(scope);
  }

  async function applyArchiveAction() {
    const action = pendingArchiveAction;
    if (!action) return;
    setIsArchiving(true);
    try {
      if (action === "linked-leads") {
        const result = await page.archiveLinkedLeads(Array.from(selectedTaskIds));
        toast.success(result.linked ? "Linked leads archived" : "No linked leads", {
          description: result.linked
            ? `${archiveSummary(result, true)}${
                result.forbidden ? " Leads you don't own were skipped; ask a sales manager." : ""
              }`
            : "None of the selected tasks is linked to a lead or a deal with a lead.",
        });
      } else {
        const archived = action === "archive";
        const result = await page.setTasksArchived(archivableSelectedIds, archived);
        toast.success(archived ? "Tasks archived" : "Tasks restored", {
          description: archiveSummary(result, archived),
        });
      }
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, {
        archived: action !== "restore",
        fallback: "Failed to update the selected records.",
      });
    } finally {
      setIsArchiving(false);
      setPendingArchiveAction(null);
    }
  }

  function startSelection() {
    setSelectionMode(true);
    setDeletingTask(null);
    setSelectedTaskId(null);
    setSelectedTaskIds(new Set(selectableTasks.map((task) => task.id)));
  }

  function cancelSelection() {
    setSelectionMode(false);
    setSelectedTaskIds(new Set());
    setBulkDeleteOpen(false);
  }

  function toggleTaskSelection(taskId: string) {
    if (!page.tasks.some((task) => task.id === taskId && isSelectable(task))) return;
    setSelectedTaskIds((current) => {
      const next = new Set(current);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  }

  function toggleAllTasks() {
    setSelectedTaskIds(
      allTasksSelected ? new Set() : new Set(selectableTasks.map((task) => task.id)),
    );
  }

  // Captured before completing: a done task is archived and leaves the list straight away.
  function followUpSources(taskIds: string[]): FollowUpSourceTask[] {
    const completed = new Set(taskIds);
    return [...page.tasks, ...(selectedTask ? [selectedTask] : [])]
      .filter((task, index, all) => completed.has(task.id) && all.findIndex((other) => other.id === task.id) === index)
      .map((task) => ({
        id: task.id,
        title: task.title,
        linkedEntityLabel: task.linkedEntityLabel,
      }));
  }

  function offerFollowUps(taskIds: string[], sources = followUpSources(taskIds)) {
    if (!page.canEdit) return;
    const completed = new Set(taskIds);
    const offered = sources.filter((task) => completed.has(task.id));
    if (offered.length) {
      setFollowUpTasks(offered);
    }
  }

  async function handleCompleteTask(taskId: string) {
    const sources = followUpSources([taskId]);
    try {
      await page.completeTask(taskId);
      toast.success("Task done", { description: "It has been moved to Archived." });
      offerFollowUps([taskId], sources);
    } catch (error) {
      toast.error("Task not completed", {
        description: error instanceof Error ? error.message : "Failed to complete the task.",
      });
    }
  }

  async function handleSaveTaskState(taskId: string, status: string, priority: string) {
    const previousStatus = (page.tasks.find((task) => task.id === taskId) ?? selectedTask)?.status;
    const sources = followUpSources([taskId]);
    await page.updateTaskStatusAndPriority(taskId, status, priority);
    if (status === "Done" && previousStatus !== "Done") {
      setSelectedTaskId(null);
      toast.success("Task done", { description: "It has been moved to Archived." });
      offerFollowUps([taskId], sources);
    }
  }

  async function applyBulkChange() {
    const change = pendingBulkChange;
    const taskIds = Array.from(selectedTaskIds);
    if (!change || !taskIds.length) return;
    if (change.dueDate !== undefined && !isValidTaskDueDate(change.dueDate)) {
      toast.error("Choose a due date");
      return;
    }

    setIsUpdatingState(true);
    try {
      const result = await page.updateTasksState(taskIds, change);
      toast.success("Tasks updated", {
        description: `${result.changed} updated${
          result.unchanged ? `, ${result.unchanged} already matched` : ""
        }.`,
      });
      cancelSelection();
      offerFollowUps(result.completedTaskIds);
    } catch (error) {
      toast.error("Update failed", {
        description: error instanceof Error ? error.message : "Failed to update selected tasks.",
      });
    } finally {
      setIsUpdatingState(false);
      setPendingBulkChange(null);
    }
  }

  async function markEmailedTasksDone(taskIds: string[]) {
    try {
      const result = await page.updateTasksState(taskIds, { status: "Done" });
      toast.success("Tasks updated", {
        description: `${result.changed} marked Done${
          result.unchanged ? `, ${result.unchanged} already Done` : ""
        }.`,
      });
      cancelSelection();
      offerFollowUps(result.completedTaskIds);
    } catch (error) {
      toast.error("Update failed", {
        description: error instanceof Error ? error.message : "Failed to update the emailed tasks.",
      });
      throw error;
    }
  }

  const pendingBulkLabel = pendingBulkChange?.status
    ? `status to ${pendingBulkChange.status}`
    : pendingBulkChange?.priority
      ? `priority to ${pendingBulkChange.priority}`
      : pendingBulkChange?.dueDate !== undefined
        ? "due date"
        : "";

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-5 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <ListChecks className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
              <p className="text-sm text-muted-foreground">
                Durable follow-ups and work items linked to real CRM records.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canSelect ? (
              selectionMode ? (
                <SelectionToolbar
                  noun="task"
                  selectedCount={selectedCount}
                  selectableCount={selectableTasks.length}
                  allSelected={allTasksSelected}
                  onToggleAll={toggleAllTasks}
                  onCancel={cancelSelection}
                >
                  {page.canEdit && isArchivedView ? (
                    <Button
                      size="sm"
                      className="gap-1.5"
                      disabled={archivableSelectedCount === 0 || isArchiving}
                      onClick={() => setPendingArchiveAction("restore")}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Restore ({archivableSelectedCount})
                    </Button>
                  ) : null}
                  {canEditTasks ? (
                    <>
                      <Button
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0 || isUpdatingState}
                        onClick={() => setPendingBulkChange({ status: "Done" })}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark done ({selectedCount})
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0 || isUpdatingState}
                        onClick={() => setEmailTaskIds(Array.from(selectedTaskIds))}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Email selected ({selectedCount})
                      </Button>
                      <Select
                        value=""
                        disabled={selectedCount === 0 || isUpdatingState}
                        onValueChange={(value) => setPendingBulkChange({ status: value })}
                      >
                        <SelectTrigger className="h-9 w-[150px]" aria-label="Set status">
                          <SelectValue placeholder="Set status" />
                        </SelectTrigger>
                        <SelectContent>
                          {BULK_TASK_STATUSES.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value=""
                        disabled={selectedCount === 0 || isUpdatingState}
                        onValueChange={(value) => setPendingBulkChange({ priority: value })}
                      >
                        <SelectTrigger className="h-9 w-[150px]" aria-label="Set priority">
                          <SelectValue placeholder="Set priority" />
                        </SelectTrigger>
                        <SelectContent>
                          {TASK_PRIORITIES.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0 || isUpdatingState}
                        onClick={() =>
                          setPendingBulkChange({ dueDate: defaultFollowUpDueDate(new Date(), 0) })
                        }
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        Set due date
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0 || isUpdatingState}
                        onClick={() => setIsFieldUpdateOpen(true)}
                      >
                        <PencilLine className="h-3.5 w-3.5" />
                        Bulk update
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={archivableSelectedCount === 0 || isArchiving}
                        onClick={() => setPendingArchiveAction("archive")}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive ({archivableSelectedCount})
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0 || isArchiving}
                        onClick={() => setPendingArchiveAction("linked-leads")}
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive linked leads
                      </Button>
                    </>
                  ) : null}
                  {page.canDelete ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      className="gap-1.5"
                      disabled={deletableSelectedCount === 0}
                      onClick={() => setBulkDeleteOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete selected ({deletableSelectedCount})
                    </Button>
                  ) : null}
                </SelectionToolbar>
              ) : (
                <StartSelectionButton
                  label="Select all"
                  disabled={!selectableTasks.length}
                  onClick={startSelection}
                />
              )
            ) : null}
            <SortMenu options={page.sortOptions} value={page.sort} onChange={page.setSort} />
            <TaskFilterPopover
              ownerName={page.ownerName}
              status={page.status}
              priority={page.priority}
              type={page.type}
              linkedEntityType={page.linkedEntityType}
              tag={page.tag}
              regions={page.regions}
              due={page.due}
              options={page.filters}
              onOwnerNameChange={page.setOwnerName}
              onStatusChange={page.setStatus}
              onPriorityChange={page.setPriority}
              onTypeChange={page.setType}
              onLinkedEntityTypeChange={page.setLinkedEntityType}
              onTagChange={page.setTag}
              onRegionsChange={page.setRegions}
              onDueChange={page.setDue}
              onClear={() => {
                page.clearExactFilters();
              }}
            />
            {canEditTasks ? (
              <>
                <ImportDataButton
                  entityLabel="tasks"
                  expectedColumns={[...taskImportColumns]}
                  onImport={page.importTasks}
                />
                <span data-assistant-target="tasks-new" className="inline-flex">
                <EntityFormDialog
                  title="New task"
                  description="Create a durable task linked to an organization or internal work item."
                  triggerLabel="New task"
                  successDescription="Saved to the tasks backend."
                  onSubmit={page.handleCreateTask}
                  initialValues={{
                    ownerUserId: page.currentOwnerId,
                    reminder: String(DEFAULT_TASK_REMINDER_MINUTES),
                  }}
                  fields={[
                    { name: "title", label: "Title", required: true },
                    {
                      name: "type",
                      label: "Type",
                      type: "select",
                      options: page.filters.types,
                      required: true,
                    },
                    {
                      name: "priority",
                      label: "Priority",
                      type: "select",
                      options: page.filters.priorities,
                      required: true,
                    },
                    { name: "dueDate", label: "Due date", type: "date" },
                    { name: "dueTime", label: "Due time", type: "time" },
                    {
                      name: "reminder",
                      label: "Reminder (needs a due time)",
                      type: "select",
                      options: [
                        { label: "No reminder", value: NO_TASK_REMINDER },
                        ...TASK_REMINDER_PRESETS.map((preset) => ({
                          label: preset.label,
                          value: String(preset.minutes),
                        })),
                      ],
                    },
                    {
                      name: "ownerUserId",
                      label: "Owner",
                      type: "select",
                      options: page.ownerOptions,
                      required: true,
                    },
                    {
                      name: "organizationId",
                      label: "Linked organization",
                      type: "select",
                      options: page.organizationOptions.map((organization) => ({
                        label: organization.name,
                        value: organization.id,
                      })),
                    },
                    {
                      name: "isRecurring",
                      label: "Recurring?",
                      type: "select",
                      options: ["No", "Yes"],
                    },
                    { name: "recurrenceRule", label: "Recurrence rule" },
                    { name: "description", label: "Description", type: "textarea" },
                  ]}
                />
                </span>
              </>
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view tasks.
          </Card>
        ) : null}

        {page.canView ? (
          <SavedViewsBar
            workspace={page.viewsWorkspace}
            noun={{ singular: "task", plural: "tasks" }}
            totalCount={page.viewCounts.total}
            viewCounts={page.viewCounts.byViewId}
          />
        ) : null}

        {/* Summary cards are buttons: one click shows those tasks, a second click clears it. */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <SummaryCard
            label="Overdue"
            value={page.summary.overdue}
            icon={AlertTriangle}
            tone="primary"
            active={page.due === "overdue"}
            onClick={() => page.toggleDueCard("overdue")}
          />
          <SummaryCard
            label="Due today"
            value={page.summary.dueToday}
            icon={Bell}
            active={page.due === "today"}
            onClick={() => page.toggleDueCard("today")}
          />
          <SummaryCard
            label="Next 7 days"
            value={page.summary.next7Days}
            icon={CalendarDays}
            active={page.due === "next_7_days"}
            onClick={() => page.toggleDueCard("next_7_days")}
          />
          <SummaryCard
            label="My open tasks"
            value={page.summary.myOpen}
            icon={ListChecks}
            active={page.scope === "mine" && page.due === "all" && page.recurring === "all"}
            onClick={page.showMyOpenTasks}
          />
          <SummaryCard
            label="Recurring"
            value={page.summary.recurring}
            icon={Repeat}
            active={page.recurring === "yes"}
            onClick={page.toggleRecurringCard}
          />
        </div>

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <Input
            placeholder="Search tasks..."
            value={page.search}
            onChange={(event) => page.setSearch(event.target.value)}
            className="h-9 w-60"
          />
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            value={page.scope}
            onValueChange={(value) => page.setScope(value as typeof page.scope)}
          >
            <TabsList>
              <TabsTrigger value="mine">My Tasks</TabsTrigger>
              <TabsTrigger value="team">Team Tasks</TabsTrigger>
              <TabsTrigger value="all">All</TabsTrigger>
            </TabsList>
          </Tabs>
          <ArchiveScopeToggle value={page.archiveScope} onChange={changeArchiveScope} />
          <Tabs
            value={page.view}
            onValueChange={(value) => page.setView(value as typeof page.view)}
          >
            <TabsList>
              <TabsTrigger value="kanban">Kanban</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {page.view === "kanban" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {TASK_DUE_BUCKETS.map(({ value: bucket, label: bucketLabel }) => {
              const column = page.tasks.filter((task) => boardDrag.columnOf(task) === bucket);
              return (
                <div
                  key={bucket}
                  className={`min-h-[200px] rounded-lg bg-muted/40 p-2 transition ${kanbanColumnClassName(
                    boardDrag.columnState(bucket),
                  )}`}
                  {...boardDrag.columnProps(bucket)}
                >
                  <div className="mb-2 flex items-center justify-between px-2 py-1.5">
                    <span className={`text-xs font-semibold ${bucket === "overdue" ? "text-primary" : ""}`}>
                      {bucketLabel}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      {column.length}
                    </Badge>
                  </div>
                  <div className="space-y-2">
                    {column.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        canEdit={canEditTasks}
                        selectable={isSelectable(task)}
                        canDelete={task.canDelete}
                        selectionMode={selectionMode}
                        selected={selectedTaskIds.has(task.id)}
                        onComplete={handleCompleteTask}
                        onDelete={setDeletingTask}
                        onToggleSelection={() => toggleTaskSelection(task.id)}
                        onOpen={() => setSelectedTaskId(task.id)}
                        dragProps={boardDrag.cardProps(task)}
                        dimmed={boardDrag.isDragging(task) || boardDrag.isPending(task)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <ListView
            tasks={page.tasks}
            canEdit={canEditTasks}
            isSelectable={isSelectable}
            selectionMode={selectionMode}
            allTasksSelected={allTasksSelected}
            onComplete={handleCompleteTask}
            onDelete={setDeletingTask}
            onToggleSelection={(taskId) => toggleTaskSelection(taskId)}
            onToggleAll={toggleAllTasks}
            selectedTaskIds={selectedTaskIds}
            onOpen={(taskId) => setSelectedTaskId(taskId)}
          />
        )}
      </div>

      {selectedTask ? (
        <TaskDetailSheet
          task={selectedTask}
          open={Boolean(selectedTask)}
          canEdit={canEditTasks}
          onOpenChange={(open) => {
            if (open) return;
            setSelectedTaskId(null);
            if (routeSearch.task) void navigate({ to: "/tasks", search: {}, replace: true });
          }}
          onSaveState={handleSaveTaskState}
          onAddNote={page.addTaskNote}
        />
      ) : null}

      <AlertDialog
        open={Boolean(deletingTask)}
        onOpenChange={(open) => {
          if (!open) setDeletingTask(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete task?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingTask
                ? `${deletingTask.title} will be permanently removed from the tasks page and calendar reminders.`
                : "This task will be permanently removed."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deletingTask) return;
                try {
                  await page.deleteTask(deletingTask.id);
                  toast.success("Task deleted", {
                    description: `${deletingTask.title} was removed.`,
                  });
                  setDeletingTask(null);
                } catch (error) {
                  toast.error("Delete failed", {
                    description:
                      error instanceof Error ? error.message : "Failed to delete the task.",
                  });
                }
              }}
            >
              Delete task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete selected tasks?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletableSelectedCount
                ? `${deletableSelectedCount} task${deletableSelectedCount === 1 ? "" : "s"} will be permanently removed${
                    selectedTaskTitles.length ? `, including ${selectedTaskTitles.join(", ")}` : ""
                  }.`
                : "Select at least one task before deleting."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deletableSelectedCount === 0}
              onClick={async () => {
                const taskIds = deletableSelectedIds;
                if (!taskIds.length) {
                  return;
                }

                try {
                  const result = await page.deleteTasks(taskIds);
                  toast.success("Tasks deleted", {
                    description: `${result.deleted} task${result.deleted === 1 ? "" : "s"} removed.`,
                  });
                  setDeletingTask(null);
                  cancelSelection();
                } catch (error) {
                  toast.error("Delete failed", {
                    description:
                      error instanceof Error ? error.message : "Failed to delete selected tasks.",
                  });
                }
              }}
            >
              Delete tasks
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <BulkConfirmDialog
        open={Boolean(pendingBulkChange)}
        onOpenChange={(open) => {
          if (!open) setPendingBulkChange(null);
        }}
        title="Update selected tasks?"
        description={`Set the ${pendingBulkLabel} for ${selectedCount} task${selectedCount === 1 ? "" : "s"}.`}
        confirmLabel="Update tasks"
        busyLabel="Updating..."
        busy={isUpdatingState}
        confirmDisabled={selectedCount === 0 || pendingBulkChange?.dueDate === ""}
        onConfirm={applyBulkChange}
      >
        {pendingBulkChange?.dueDate !== undefined ? (
          <div className="space-y-2">
            <Label htmlFor="bulk-task-due-date">New due date</Label>
            <Input
              id="bulk-task-due-date"
              type="date"
              value={pendingBulkChange.dueDate}
              disabled={isUpdatingState}
              onChange={(event) => setPendingBulkChange({ dueDate: event.target.value })}
            />
          </div>
        ) : null}
      </BulkConfirmDialog>

      <BulkConfirmDialog
        open={Boolean(pendingArchiveAction)}
        onOpenChange={(open) => {
          if (!open) setPendingArchiveAction(null);
        }}
        title={
          pendingArchiveAction === "restore"
            ? "Restore selected tasks?"
            : pendingArchiveAction === "linked-leads"
              ? "Archive linked leads?"
              : "Archive selected tasks?"
        }
        description={
          pendingArchiveAction === "restore"
            ? `${archivableSelectedCount} task${archivableSelectedCount === 1 ? "" : "s"} will return to the active task list.`
            : pendingArchiveAction === "linked-leads"
              ? `Leads linked to the ${selectedCount} selected task${selectedCount === 1 ? "" : "s"} (directly or through a deal) will be hidden from Leads, counts, search, and campaigns. The tasks stay as they are. Leads you don't own are skipped.`
              : `${archivableSelectedCount} task${archivableSelectedCount === 1 ? "" : "s"} will be hidden from the task lists and KPIs. You can restore them from the Archived view.`
        }
        confirmLabel={
          pendingArchiveAction === "restore"
            ? "Restore tasks"
            : pendingArchiveAction === "linked-leads"
              ? "Archive leads"
              : "Archive tasks"
        }
        busyLabel="Updating..."
        busy={isArchiving}
        onConfirm={applyArchiveAction}
      />

      <TaskBulkEmailDialog
        open={emailTaskIds.length > 0}
        taskIds={emailTaskIds}
        onOpenChange={(open) => {
          if (!open) setEmailTaskIds([]);
        }}
        onSend={page.sendTaskBulkEmail}
        onMarkDone={markEmailedTasksDone}
      />

      <BulkFieldUpdateDialog
        open={isFieldUpdateOpen}
        onOpenChange={setIsFieldUpdateOpen}
        fields={taskUpdateFields}
        selectedCount={selectedCount}
        noun={{ singular: "task", plural: "tasks" }}
        onApply={async (updates) => {
          try {
            const result = await page.bulkUpdateTaskFields(Array.from(selectedTaskIds), updates);
            toast.success("Tasks updated", { description: bulkUpdateSummary(result) });
            cancelSelection();
            offerFollowUps(result.completedTaskIds);
          } catch (error) {
            toast.error("Update failed", {
              description: readableErrorMessage(error, "Failed to update the selected tasks."),
            });
            throw error;
          }
        }}
      />

      <FollowUpTaskDialog
        sourceTasks={followUpTasks}
        onClose={() => setFollowUpTasks([])}
        onCreate={page.createFollowUpTasks}
      />
    </AppShell>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  icon: typeof Bell;
  tone?: "primary";
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="text-left" aria-pressed={active} onClick={onClick}>
      <Card
        className={`p-4 transition hover:shadow-[var(--shadow-card)] ${
          active ? "border-primary ring-1 ring-primary" : tone === "primary" ? "border-primary/30 bg-primary/5" : ""
        }`}
      >
        <div
          className={`flex items-center gap-2 text-xs ${tone === "primary" ? "font-medium text-primary" : "text-muted-foreground"}`}
        >
          <Icon className="h-3.5 w-3.5" />
          {label}
        </div>
        <div className="mt-1 text-2xl font-semibold">{value}</div>
      </Card>
    </button>
  );
}

function TaskCard({
  task,
  canEdit,
  selectable,
  canDelete,
  selectionMode,
  selected,
  onComplete,
  onDelete,
  onToggleSelection,
  onOpen,
  dragProps,
  dimmed,
}: {
  task: ReturnType<typeof useTasksPage>["tasks"][number];
  canEdit: boolean;
  selectable: boolean;
  canDelete: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onComplete: (taskId: string) => Promise<void>;
  onDelete: (task: ReturnType<typeof useTasksPage>["tasks"][number]) => void;
  onToggleSelection: () => void;
  onOpen: () => void;
  dragProps?: ReturnType<ReturnType<typeof useKanbanDrag>["cardProps"]>;
  dimmed?: boolean;
}) {
  const Icon = typeIcon[task.type] ?? ListChecks;

  return (
    <Card
      className={`cursor-pointer space-y-2 p-3 transition hover:shadow-sm ${
        selected ? "border-primary bg-primary/5 ring-1 ring-primary/40" : ""
      } ${dragProps?.draggable ? "active:cursor-grabbing" : ""} ${dimmed ? "opacity-60" : ""}`}
      onClick={selectionMode ? (selectable ? onToggleSelection : undefined) : onOpen}
      {...dragProps}
    >
      <div className="flex items-start gap-2">
        {selectionMode && selectable ? (
          <Checkbox
            checked={selected}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={onToggleSelection}
            aria-label={`Select ${task.title}`}
          />
        ) : null}
        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium leading-snug">
            <RecordLink
              kind="task"
              id={task.id}
              onOpen={() => (selectionMode ? (selectable ? onToggleSelection() : undefined) : onOpen())}
            >
              {task.title}
            </RecordLink>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
            {task.linkedEntityType} - {task.linkedEntityLabel}
          </div>
          {task.contactName ? (
            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
              Contact: {task.contactName}
            </div>
          ) : null}
        </div>
        {task.isRecurring ? <Repeat className="h-3 w-3 text-muted-foreground" /> : null}
      </div>
      <div className="flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-1">
          <Badge variant="secondary" className={`text-[10px] ${prio[task.priority] ?? ""}`}>
            {task.priority}
          </Badge>
          {task.tag ? (
            <Badge variant="outline" className="max-w-28 truncate text-[10px]" title={`Tag: ${task.tag}`}>
              {task.tag}
            </Badge>
          ) : null}
        </div>
        <div
          className={`flex items-center gap-1 text-[11px] ${
            task.isOverdue ? "font-medium text-primary" : "text-muted-foreground"
          }`}
        >
          <Calendar className="h-3 w-3" />
          {task.dueDate ? [task.dueDate, task.dueTime].filter(Boolean).join(" ") : "-"}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border/60 pt-1">
        <Avatar className="h-6 w-6">
          <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
            {initials(task.ownerName)}
          </AvatarFallback>
        </Avatar>
        <div className="flex items-center gap-1">
          {task.status === "Done" ? (
            <Badge variant="outline" className={`text-[10px] ${statusColor[task.status] ?? ""}`}>
              Done
            </Badge>
          ) : canEdit ? (
            <Button
              size="sm"
              variant="outline"
              onClick={(event) => {
                event.stopPropagation();
                void onComplete(task.id);
              }}
            >
              Complete
            </Button>
          ) : (
            <Badge variant="outline" className={`text-[10px] ${statusColor[task.status] ?? ""}`}>
              {task.status}
            </Badge>
          )}
          {canDelete ? (
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={(event) => {
                event.stopPropagation();
                onDelete(task);
              }}
              aria-label={`Delete ${task.title}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function ListView({
  tasks,
  canEdit,
  isSelectable,
  selectionMode,
  allTasksSelected,
  onComplete,
  onDelete,
  onToggleSelection,
  onToggleAll,
  selectedTaskIds,
  onOpen,
}: {
  tasks: ReturnType<typeof useTasksPage>["tasks"];
  canEdit: boolean;
  isSelectable: (task: ReturnType<typeof useTasksPage>["tasks"][number]) => boolean;
  selectionMode?: boolean;
  allTasksSelected?: boolean;
  onComplete: (taskId: string) => Promise<void>;
  onDelete: (task: ReturnType<typeof useTasksPage>["tasks"][number]) => void;
  onToggleSelection: (taskId: string) => void;
  onToggleAll: () => void;
  selectedTaskIds: Set<string>;
  onOpen: (taskId: string) => void;
}) {
  const gridClass = "grid grid-cols-[20px_1fr_120px_110px_100px_110px_120px] gap-3";

  return (
    <Card className="overflow-hidden">
      <div
        className={`border-b border-border bg-muted/40 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground ${gridClass}`}
      >
        {selectionMode ? (
          <div>
            <Checkbox
              checked={allTasksSelected}
              onCheckedChange={onToggleAll}
              aria-label="Select all tasks"
            />
          </div>
        ) : (
          <div />
        )}
        <div>Task</div>
        <div>Status</div>
        <div>Priority</div>
        <div>Due</div>
        <div>Owner</div>
        <div>Action</div>
      </div>
      <div className="divide-y divide-border">
        {tasks.map((task) => {
          const Icon = typeIcon[task.type] ?? ListChecks;
          return (
            <div
              key={task.id}
              className={`items-center px-4 py-2.5 hover:bg-muted/30 ${gridClass} ${
                selectedTaskIds.has(task.id) ? "bg-primary/5 ring-1 ring-inset ring-primary/30" : ""
              }`}
              onClick={
                selectionMode
                  ? isSelectable(task)
                    ? () => onToggleSelection(task.id)
                    : undefined
                  : () => onOpen(task.id)
              }
            >
              {selectionMode && isSelectable(task) ? (
                <Checkbox
                  checked={selectedTaskIds.has(task.id)}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={() => onToggleSelection(task.id)}
                  aria-label={`Select ${task.title}`}
                />
              ) : selectionMode ? (
                <div />
              ) : (
                <Checkbox
                  checked={task.status === "Done"}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={() => void onComplete(task.id)}
                  disabled={!canEdit || task.status === "Done"}
                  aria-label={`Complete ${task.title}`}
                />
              )}
              <div className="min-w-0">
                <div
                  className={`flex items-center gap-1.5 text-sm font-medium ${task.status === "Done" ? "text-muted-foreground line-through" : ""}`}
                >
                  <Icon className="h-3.5 w-3.5 text-primary" />
                  <RecordLink
                    kind="task"
                    id={task.id}
                    onOpen={() =>
                      selectionMode
                        ? isSelectable(task)
                          ? onToggleSelection(task.id)
                          : undefined
                        : onOpen(task.id)
                    }
                  >
                    {task.title}
                  </RecordLink>
                  {task.isRecurring ? <Repeat className="h-3 w-3 text-muted-foreground" /> : null}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {task.linkedEntityType} - {task.linkedEntityLabel}
                  {task.contactName ? ` · ${task.contactName}` : ""}
                  {task.tag ? (
                    <Badge variant="outline" className="ml-1.5 max-w-32 truncate px-1.5 py-0 text-[10px]" title={`Tag: ${task.tag}`}>
                      {task.tag}
                    </Badge>
                  ) : null}
                </div>
              </div>
              <Badge
                variant="outline"
                className={`justify-center text-[10px] ${statusColor[task.status] ?? ""}`}
              >
                {task.status}
              </Badge>
              <Badge className={`justify-center text-[10px] ${prio[task.priority] ?? ""}`}>
                {task.priority}
              </Badge>
              <div
                className={`flex items-center gap-1 text-xs ${
                  task.isOverdue ? "font-medium text-primary" : "text-muted-foreground"
                }`}
              >
                <Calendar className="h-3 w-3" />
                {task.dueDate ? [task.dueDate, task.dueTime].filter(Boolean).join(" ") : "-"}
              </div>
              <div className="truncate text-xs text-muted-foreground">{task.ownerName}</div>
              <div className="flex items-center gap-1">
                {task.status === "Done" ? (
                  <Badge variant="secondary" className="text-[10px]">
                    Done
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canEdit}
                    onClick={(event) => {
                      event.stopPropagation();
                      void onComplete(task.id);
                    }}
                  >
                    Done
                  </Button>
                )}
                {task.canDelete ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(task);
                    }}
                    aria-label={`Delete ${task.title}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
        {!tasks.length ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            No tasks match the current filters.
          </div>
        ) : null}
      </div>
    </Card>
  );
}
