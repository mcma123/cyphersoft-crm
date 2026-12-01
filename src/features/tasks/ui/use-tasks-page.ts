import type { TaskDueBucket } from "../../../../convex/taskDueFilter.lib";
import { useEffect, useMemo } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";
import { mapTaskImportRow } from "@/features/tasks/application/task-spreadsheet";
import {
  updateTaskStatesInBatches,
  type BulkTaskStateChange,
} from "@/features/tasks/application/bulk-task-state";
import { useSession } from "@/lib/use-session";
import { runBulkUpdateInBatches, type BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { ownerSelectOptions, ownerSelectionPayload, useAssignableOwners } from "@/hooks/use-assignable-owners";
import type { BulkEmailPreview, BulkEmailResult } from "@/components/bulk-email-dialog";
import type { ArchiveScope } from "@/components/archive-scope-toggle";
import { useSavedViewsWorkspace } from "@/hooks/use-saved-views-workspace";
import {
  createDefaultTaskViewConfiguration,
  normalizeTaskViewConfiguration,
  taskViewFilter,
  taskViewSort,
  withTaskViewFilter,
  withTaskViewSort,
  type TaskDisplayMode,
  type TaskScope,
  type TaskViewFilterColumn,
} from "@/features/tasks/application/task-views";
import { MAX_ARCHIVE_BATCH } from "../../../../convex/recordArchive.lib";
import { sortRecords, type ListSort } from "../../../../convex/listSort.lib";
import { TASK_SORT_ACCESSORS, TASK_SORT_OPTIONS } from "@/features/tasks/application/task-sort";
import { NO_TASK_REMINDER } from "@/features/tasks/ui/task-schedule-fields";

type TaskListResult = {
  tasks: Array<{
    id: string;
    title: string;
    description: string | null;
    type: string;
    status: string;
    priority: string;
    dueDate: string | null;
    dueTime: string | null;
    reminderAt: string | null;
    reminderMinutesBefore: number | null;
    ownerUserId: string | null;
    ownerName: string;
    contactName: string | null;
    linkedEntityType: string;
    linkedEntityId: string | null;
    linkedEntityLabel: string;
    isRecurring: boolean;
    recurrenceRule: string | null;
    completedAt: string | null;
    tag: string | null;
    archivedAt: string | null;
    createdAt: string;
    updatedAt: string;
    isOverdue: boolean;
    // Board column / summary card: overdue, today, next_7_days, or later (taskDueFilter.lib.ts).
    dueBucket: TaskDueBucket;
    canDelete: boolean;
    canArchive: boolean;
  }>;
  summary: {
    totalTasks: number;
    overdue: number;
    dueToday: number;
    next7Days: number;
    myOpen: number;
    recurring: number;
  };
  filters: {
    owners: string[];
    statuses: string[];
    priorities: string[];
    types: string[];
    linkedEntityTypes: string[];
    tags: string[];
    regions?: string[];
  };
};

export type TaskListItem = TaskListResult["tasks"][number];

export type TaskNote = {
  id: string;
  authorUserId: string;
  authorName: string;
  body: string;
  createdAt: string;
};

export function useTaskNotes(taskId: string | null, open: boolean) {
  return useQuery(
    api.tasks.listTaskNotes,
    taskId && open ? { taskId: taskId as never } : "skip",
  ) as { entries: TaskNote[]; hasMore: boolean } | undefined;
}

export function useTaskBulkEmailPreview(taskIds: string[], open: boolean) {
  return useQuery(
    api.bulkEmails.previewTaskBulkEmail,
    open && taskIds.length ? { taskIds: taskIds as never } : "skip",
  ) as BulkEmailPreview | undefined;
}

type OrganizationOption = {
  id: string;
  name: string;
};

export function useTasksPage() {
  const { can, isLoading: isSessionLoading, session } = useSession();
  const canView = can("tasks", "view");
  const canEdit = can("tasks", "edit");
  const canDelete = can("tasks", "delete");
  // The workspace (scope, archive scope, view mode, search, filters) lives in the active saved view.
  const viewsWorkspace = useSavedViewsWorkspace({
    module: "tasks",
    enabled: canView,
    createDefault: createDefaultTaskViewConfiguration,
    normalize: normalizeTaskViewConfiguration,
  });
  const viewCounts = useQuery(api.tasks.getSavedViewCounts, canView ? {} : "skip");
  const configuration = viewsWorkspace.activeConfiguration;
  const updateConfiguration = viewsWorkspace.updateActiveConfiguration;
  const view = configuration.displayMode;
  const scope = configuration.options.scope;
  const search = configuration.searchText;
  const status = taskViewFilter(configuration, "status");
  const priority = taskViewFilter(configuration, "priority");
  const type = taskViewFilter(configuration, "type");
  const ownerName = taskViewFilter(configuration, "ownerName");
  const linkedEntityType = taskViewFilter(configuration, "linkedEntityType");
  const tag = taskViewFilter(configuration, "tag");
  const regions = regionValues(configuration.filters);
  const due = taskViewFilter(configuration, "due");
  const recurring = taskViewFilter(configuration, "recurring");
  const archiveScope: ArchiveScope = configuration.options.archiveScope;
  const setFilter = (column: TaskViewFilterColumn) => (value: string) =>
    updateConfiguration((current) => withTaskViewFilter(current, column, value));
  const setView = (value: TaskDisplayMode) => updateConfiguration({ displayMode: value });
  const setScope = (value: TaskScope) =>
    updateConfiguration((current) => ({ ...current, options: { ...current.options, scope: value } }));
  const setSearch = (value: string) => updateConfiguration({ searchText: value });
  const setStatus = setFilter("status");
  const setPriority = setFilter("priority");
  const setType = setFilter("type");
  const setOwnerName = setFilter("ownerName");
  const setLinkedEntityType = setFilter("linkedEntityType");
  const setTag = setFilter("tag");
  // Several regions may be picked; a record in any of them matches.
  const setRegions = (next: string[]) =>
    updateConfiguration((current) => ({ ...current, filters: withRegionValues(current.filters, next) }));
  const setDue = setFilter("due");
  // Summary cards: one click shows those tasks, a second click clears it.
  const toggleDueCard = (value: "overdue" | "today" | "next_7_days") =>
    updateConfiguration((current) =>
      withTaskViewFilter(
        withTaskViewFilter(current, "recurring", "all"),
        "due",
        taskViewFilter(current, "due") === value ? "all" : value,
      ),
    );
  const toggleRecurringCard = () =>
    updateConfiguration((current) =>
      withTaskViewFilter(
        withTaskViewFilter(current, "due", "all"),
        "recurring",
        taskViewFilter(current, "recurring") === "yes" ? "all" : "yes",
      ),
    );
  const showMyOpenTasks = () =>
    updateConfiguration((current) => ({
      ...withTaskViewFilter(withTaskViewFilter(current, "due", "all"), "recurring", "all"),
      options: { ...current.options, scope: "mine", archiveScope: "active" },
    }));
  const setArchiveScope = (value: ArchiveScope) =>
    updateConfiguration((current) => ({ ...current, options: { ...current.options, archiveScope: value } }));
  const clearExactFilters = () => updateConfiguration({ filters: [] });
  // The sort is stored in the active view (sortKey/sortDir) and applied client-side below.
  const sort = taskViewSort(configuration);
  const setSort = (value: ListSort) => updateConfiguration((current) => withTaskViewSort(current, value));
  // One update so the reset is atomic (sequential setters would overwrite each other).
  const clearFilters = (nextScope?: TaskScope) =>
    updateConfiguration((current) => ({
      ...current,
      filters: [],
      searchText: "",
      options: { ...current.options, ...(nextScope ? { scope: nextScope } : {}) },
    }));
  const ensureSeedData = useMutation(api.organizations.ensureSeedData);

  const result = useQuery(
    api.tasks.listTasks,
    canView
      ? {
          search: search || undefined,
          scope,
          ownerName: ownerName === "all" ? undefined : ownerName,
          status: status === "all" ? undefined : status,
          priority: priority === "all" ? undefined : priority,
          type: type === "all" ? undefined : type,
          linkedEntityType: linkedEntityType === "all" ? undefined : linkedEntityType,
          tag: tag === "all" ? undefined : tag,
          regions: regions.length ? regions : undefined,
          due: due === "all" ? undefined : due,
          recurring: recurring === "all" ? undefined : recurring,
          archiveScope,
        }
      : "skip",
  ) as TaskListResult | undefined;

  const organizationOptions = useQuery(api.organizations.listOrganizationOptions, canEdit ? {} : "skip") as
    | OrganizationOption[]
    | undefined;
  const createTask = useMutation(api.tasks.createTask);
  const assignableOwners = useAssignableOwners(canEdit);
  const currentOwnerId = assignableOwners.find((owner) => owner.isCurrentUser)?.id ?? "";
  const importTasksMutation = useMutation(api.tasks.importTasks);
  const completeTaskMutation = useMutation(api.tasks.completeTask);
  const updateTaskStatusAndPriorityMutation = useMutation(api.tasks.updateTaskStatusAndPriority);
  const addTaskNoteMutation = useMutation(api.tasks.addTaskNote);
  const updateTasksStateMutation = useMutation(api.tasks.updateTasksState);
  const bulkUpdateTaskFieldsMutation = useMutation(api.tasks.bulkUpdateTaskFields);
  const createFollowUpTasksMutation = useMutation(api.tasks.createFollowUpTasks);
  const deleteTaskMutation = useMutation(api.tasks.deleteTask);
  const deleteTasksMutation = useMutation(api.tasks.deleteTasks);
  const sendTaskBulkEmailAction = useAction(api.bulkEmailActions.sendTaskBulkEmail);
  const setTasksArchivedMutation = useMutation(api.tasks.setTasksArchived);
  const archiveLinkedLeadsMutation = useMutation(api.recordArchives.archiveLinkedLeads);

  useEffect(() => {
    if (!canView) {
      return;
    }

    void ensureSeedData({}).catch(() => {});
  }, [canView, ensureSeedData]);

  const sortedTasks = useMemo(
    () => sortRecords(result?.tasks ?? [], sort, TASK_SORT_OPTIONS, TASK_SORT_ACCESSORS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result?.tasks, sort.key, sort.dir],
  );

  const organizationMap = useMemo(
    () => new Map((organizationOptions ?? []).map((organization) => [organization.id, organization.name])),
    [organizationOptions],
  );

  async function handleCreateTask(values: Record<string, string>) {
    const linkedOrganizationId = values.organizationId || "";
    const owner = ownerSelectionPayload(values.ownerUserId);
    await createTask({
      title: values.title,
      description: values.description || undefined,
      type: values.type || undefined,
      priority: values.priority || undefined,
      dueDate: values.dueDate || undefined,
      // A reminder only applies with a due date and time (the dialog defaults it to 5 min before).
      dueTime: values.dueDate && values.dueTime ? values.dueTime : undefined,
      reminderMinutesBefore:
        values.dueDate && values.dueTime && values.reminder && values.reminder !== NO_TASK_REMINDER
          ? Number(values.reminder)
          : undefined,
      ownerUserId: owner.ownerUserId as never,
      ownerName: owner.ownerName,
      linkedEntityType: linkedOrganizationId ? "organization" : "internal",
      linkedEntityId: linkedOrganizationId || undefined,
      linkedEntityLabel: linkedOrganizationId
        ? (organizationMap.get(linkedOrganizationId) ?? "Organization")
        : "Internal work",
      isRecurring: values.isRecurring === "Yes",
      recurrenceRule: values.recurrenceRule || undefined,
    });

    const isMine = !owner.ownerUserId || owner.ownerUserId === currentOwnerId;

    clearFilters(isMine ? "mine" : "all");
  }

  async function completeTask(taskId: string) {
    await completeTaskMutation({ taskId: taskId as never });
  }

  async function updateTaskStatusAndPriority(
    taskId: string,
    statusValue: string,
    priorityValue: string,
  ) {
    await updateTaskStatusAndPriorityMutation({
      taskId: taskId as never,
      status: statusValue,
      priority: priorityValue,
    });
  }

  async function addTaskNote(taskId: string, body: string) {
    return addTaskNoteMutation({ taskId: taskId as never, body });
  }

  async function importTasks(rows: Record<string, unknown>[]) {
    let created = 0;
    let duplicates = 0;
    let skipped = 0;

    for (let index = 0; index < rows.length; index += 100) {
      const result = await importTasksMutation({
        tasks: rows.slice(index, index + 100).map(mapTaskImportRow),
      });
      created += result.created;
      duplicates += result.duplicates;
      skipped += result.skipped;
    }

    clearFilters("all");
    return { created, updated: 0, duplicates, skipped, total: rows.length };
  }

  async function updateTasksState(taskIds: string[], change: BulkTaskStateChange) {
    return updateTaskStatesInBatches(taskIds, change, async (batchTaskIds, batchChange) => {
      const result = await updateTasksStateMutation({
        taskIds: batchTaskIds as never,
        status: batchChange.status,
        priority: batchChange.priority,
        dueDate: batchChange.dueDate,
      });
      return { ...result, completedTaskIds: result.completedTaskIds as string[] };
    });
  }

  async function createFollowUpTasks(
    sourceTaskIds: string[],
    dueDate: string,
    title?: string,
    schedule: { dueTime?: string; reminderMinutesBefore?: number | null } = {},
  ) {
    let created = 0;
    let skipped = 0;

    for (let index = 0; index < sourceTaskIds.length; index += 100) {
      const result = await createFollowUpTasksMutation({
        sourceTaskIds: sourceTaskIds.slice(index, index + 100) as never,
        dueDate,
        dueTime: schedule.dueTime,
        reminderMinutesBefore: schedule.reminderMinutesBefore ?? undefined,
        title: sourceTaskIds.length === 1 ? title : undefined,
      });
      created += result.created;
      skipped += result.skipped;
    }

    return { created, skipped };
  }

  async function sendTaskBulkEmail(input: {
    requestKey: string;
    taskIds: string[];
    subject: string;
    message: string;
    messageDocument?: string;
    attachmentIds: string[];
    templateId?: string;
  }): Promise<BulkEmailResult> {
    const { templateId, ...rest } = input;
    return sendTaskBulkEmailAction({
      ...rest,
      taskIds: input.taskIds as never,
      attachmentIds: input.attachmentIds as never,
      ...(templateId ? { templateId: templateId as never } : {}),
    });
  }

  async function setTasksArchived(taskIds: string[], archived: boolean) {
    const ids = Array.from(new Set(taskIds));
    const total = { affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < ids.length; index += MAX_ARCHIVE_BATCH) {
      const result = await setTasksArchivedMutation({
        taskIds: ids.slice(index, index + MAX_ARCHIVE_BATCH) as never,
        archived,
      });
      total.affected += result.affected;
      total.unchanged += result.unchanged;
      total.forbidden += result.forbidden;
    }
    return total;
  }

  async function archiveLinkedLeads(taskIds: string[]) {
    const ids = Array.from(new Set(taskIds));
    const total = { linked: 0, affected: 0, unchanged: 0, forbidden: 0 };
    for (let index = 0; index < ids.length; index += MAX_ARCHIVE_BATCH) {
      const result = await archiveLinkedLeadsMutation({
        source: "task",
        ids: ids.slice(index, index + MAX_ARCHIVE_BATCH),
      });
      total.linked += result.linked;
      total.affected += result.affected;
      total.unchanged += result.unchanged;
      total.forbidden += result.forbidden;
    }
    return total;
  }

  async function deleteTask(taskId: string) {
    await deleteTaskMutation({ taskId: taskId as never });
  }

  async function deleteTasks(taskIds: string[]) {
    let deleted = 0;

    for (let index = 0; index < taskIds.length; index += 100) {
      const result = await deleteTasksMutation({
        taskIds: taskIds.slice(index, index + 100) as never,
      });
      deleted += result.deleted;
    }

    return { deleted };
  }

  async function bulkUpdateTaskFields(taskIds: string[], updates: BulkFieldUpdate[]) {
    const completedTaskIds: string[] = [];
    const total = await runBulkUpdateInBatches(taskIds, async (batch) => {
      const result = await bulkUpdateTaskFieldsMutation({ taskIds: batch as never, updates });
      completedTaskIds.push(...(result.completedTaskIds as string[]));
      return result;
    });
    return { ...total, completedTaskIds };
  }

  return {
    canView,
    canEdit,
    canDelete,
    isSessionLoading,
    view,
    setView,
    scope,
    setScope,
    search,
    setSearch,
    status,
    setStatus,
    priority,
    setPriority,
    type,
    setType,
    ownerName,
    setOwnerName,
    linkedEntityType,
    setLinkedEntityType,
    tag,
    setTag,
    regions,
    setRegions,
    due,
    setDue,
    recurring,
    toggleDueCard,
    toggleRecurringCard,
    showMyOpenTasks,
    archiveScope,
    setArchiveScope,
    clearFilters,
    clearExactFilters,
    viewsWorkspace,
    viewCounts: {
      total: viewCounts?.total,
      byViewId: Object.fromEntries(
        (viewCounts?.views ?? []).map((item) => [String(item.viewId), item.total]),
      ) as Record<string, number | undefined>,
    },
    sort,
    setSort,
    sortOptions: TASK_SORT_OPTIONS,
    tasks: sortedTasks,
    summary: result?.summary ?? {
      totalTasks: 0,
      overdue: 0,
      dueToday: 0,
      next7Days: 0,
      myOpen: 0,
      recurring: 0,
    },
    filters: result?.filters ?? {
      owners: [],
      statuses: [],
      priorities: [],
      types: [],
      linkedEntityTypes: [],
      tags: [],
    },
    organizationOptions: organizationOptions ?? [],
    ownerOptions: ownerSelectOptions(assignableOwners),
    currentOwnerId,
    handleCreateTask,
    importTasks,
    completeTask,
    updateTaskStatusAndPriority,
    addTaskNote,
    updateTasksState,
    bulkUpdateTaskFields,
    createFollowUpTasks,
    sendTaskBulkEmail,
    setTasksArchived,
    archiveLinkedLeads,
    deleteTask,
    deleteTasks,
  };
}
