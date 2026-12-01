import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ClipboardList,
  Download,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { NoAccess } from "@/components/no-access";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/use-session";
import {
  TRACKER_DUE_FILTERS,
  TRACKER_DUE_TEXT_OPTIONS,
  TRACKER_PRIORITIES,
  TRACKER_PRIORITY_LABELS,
  TRACKER_STATUSES,
  TRACKER_STATUS_LABELS,
  formatTrackerDue,
  isTrackerDueDate,
  matchesTrackerDueFilter,
  trackerDueKey,
  type TrackerDueFilter,
} from "../../../../convex/tracker.lib";
import {
  TRACKER_PRIORITY_STYLES,
  TRACKER_STATUS_STYLES,
  type TrackerPriority,
  type TrackerStatus,
  type TrackerTask,
} from "@/features/tracker/domain/tracker";
import { TRACKER_SHEET_HINT } from "@/features/tracker/application/tracker-sheet";
import { exportTrackerFile, readTrackerFile } from "@/features/tracker/infrastructure/tracker-xlsx";
import {
  trackerErrorMessage,
  useTrackerPage,
  type TrackerTextField,
} from "@/features/tracker/ui/use-tracker-page";

export type TrackerSearch = { userId?: string };

const ALL = "all";

/** Local calendar day for a stored "YYYY-MM-DD" key (the Calendar works in local time). */
function dateFromDueKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function TrackerPage({
  search,
  onNavigate,
}: {
  search: TrackerSearch;
  onNavigate: (next: TrackerSearch) => void;
}) {
  const { can, isLoading } = useSession();
  const allowed = !isLoading && can("tracker");
  const page = useTrackerPage({ enabled: allowed, ownerUserId: search.userId });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>(ALL);
  const [priorityFilter, setPriorityFilter] = useState<string>(ALL);
  const [dueFilter, setDueFilter] = useState<TrackerDueFilter>("any");
  // The day chosen with "Pick a date…" (YYYY-MM-DD).
  const [dueDate, setDueDate] = useState("");
  const [dueDateOpen, setDueDateOpen] = useState(false);

  const tracker = page.tracker;
  const tasks = tracker?.tasks ?? [];
  const todayKey = trackerDueKey(new Date());
  const visibleTasks = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tasks.filter((task) => {
      if (statusFilter !== ALL && task.status !== statusFilter) return false;
      if (priorityFilter !== ALL && task.priority !== priorityFilter) return false;
      if (dueFilter === "date" && !dueDate) {
        // A date has not been picked yet: show everything.
      } else if (!matchesTrackerDueFilter(task, dueFilter, todayKey, dueDate)) {
        return false;
      }
      const haystack = [task.task, formatTrackerDue(task.due), task.nextStep, ...task.history.map((entry) => entry.text)]
        .join(" ")
        .toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [dueDate, dueFilter, priorityFilter, query, statusFilter, tasks, todayKey]);

  if (isLoading) {
    return (
      <AppShell>
        <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6">
          <div className="text-sm text-muted-foreground">Loading tracker...</div>
        </div>
      </AppShell>
    );
  }

  if (!can("tracker")) {
    return <NoAccess moduleName="Tracker" />;
  }

  const filtersActive =
    Boolean(query.trim()) || statusFilter !== ALL || priorityFilter !== ALL || dueFilter !== "any";
  const toggleStatus = (value: string) => setStatusFilter((current) => (current === value ? ALL : value));

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setIsImporting(true);
    try {
      const rows = await readTrackerFile(file);
      if (rows.length === 0) {
        toast.error("No tasks were found in that file.");
        return;
      }
      await page.importTasks(rows);
    } catch (error) {
      toast.error(trackerErrorMessage(error, "Could not read that file."));
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleExport = () => {
    if (!tracker?.owner) return;
    try {
      exportTrackerFile({ ownerName: tracker.owner.fullName, tasks: tracker.tasks, summary: tracker.summary });
    } catch (error) {
      toast.error(trackerErrorMessage(error, "Could not export the tracker."));
    }
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {tracker?.owner ? `${tracker.owner.fullName}  |  Simple Task Tracker` : "Simple Task Tracker"}
              </h1>
              <p className="text-sm text-muted-foreground">{TRACKER_SHEET_HINT}</p>
            </div>
            {tracker && !tracker.canEdit && tracker.owner ? (
              <Badge variant="secondary" className="mt-1 gap-1">
                <Eye className="h-3 w-3" /> Viewing only
              </Badge>
            ) : null}
            {tracker?.isAdmin && tracker.canEdit && tracker.owner ? (
              <Badge
                variant="outline"
                className="mt-1 gap-1"
                title={`Your changes show on ${tracker.owner.fullName}'s Tracker, marked with your name.`}
              >
                <Pencil className="h-3 w-3" /> Editing as admin
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tracker?.isAdmin ? (
              <Select
                value={tracker.owner?.id ?? ""}
                onValueChange={(value) => onNavigate({ userId: value })}
                disabled={tracker.owners.length === 0}
              >
                <SelectTrigger className="h-9 w-[200px]" aria-label="Sales manager">
                  <SelectValue placeholder="No sales managers" />
                </SelectTrigger>
                <SelectContent>
                  {tracker.owners.map((owner) => (
                    <SelectItem key={owner.id} value={owner.id}>
                      {owner.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {tracker?.canEdit ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={(event) => void handleImportFile(event.target.files?.[0])}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={isImporting}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" /> {isImporting ? "Importing..." : "Import Excel"}
                </Button>
              </>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={!tracker?.owner || tasks.length === 0}
              onClick={handleExport}
            >
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
          </div>
        </div>

        {tracker === undefined ? (
          <Card className="p-8 text-sm text-muted-foreground">Loading tracker...</Card>
        ) : !tracker.owner ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">No sales manager has a tracker yet.</Card>
        ) : (
          <>
            {/* TOTAL / DONE / IN PROGRESS, as in the sheet; a card click filters the list. */}
            <div className="grid grid-cols-3 gap-3 sm:max-w-xl">
              <SummaryCard
                label="Total"
                value={tracker.summary.total}
                active={statusFilter === ALL}
                onClick={() => setStatusFilter(ALL)}
              />
              <SummaryCard
                label="Done"
                value={tracker.summary.completed}
                hint={`${tracker.summary.percentDone}%`}
                active={statusFilter === "completed"}
                onClick={() => toggleStatus("completed")}
              />
              <SummaryCard
                label="In progress"
                value={tracker.summary.inProgress}
                active={statusFilter === "in_progress"}
                onClick={() => toggleStatus("in_progress")}
              />
            </div>

            <Card className="flex flex-wrap items-center gap-2 p-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-8"
                  placeholder="Search tasks, next steps and history..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[170px]" aria-label="Filter by status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {TRACKER_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {TRACKER_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger className="w-[160px]" aria-label="Filter by priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All priorities</SelectItem>
                  {TRACKER_PRIORITIES.map((priority) => (
                    <SelectItem key={priority} value={priority}>
                      {TRACKER_PRIORITY_LABELS[priority]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={dueFilter}
                onValueChange={(value) => {
                  const next = value as TrackerDueFilter;
                  setDueFilter(next);
                  if (next === "date") setDueDateOpen(true);
                }}
              >
                <SelectTrigger className="w-[170px]" aria-label="Filter by due date">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRACKER_DUE_FILTERS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {dueFilter === "date" ? (
                <Popover open={dueDateOpen} onOpenChange={setDueDateOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="h-9 gap-1.5 font-normal">
                      <CalendarDays className="h-4 w-4" />
                      {dueDate ? `Due ${formatTrackerDue(dueDate)}` : "Choose a day"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={dueDate ? dateFromDueKey(dueDate) : undefined}
                      defaultMonth={dueDate ? dateFromDueKey(dueDate) : new Date()}
                      onSelect={(date) => {
                        if (!date) return;
                        setDueDate(trackerDueKey(date));
                        setDueDateOpen(false);
                      }}
                      autoFocus
                    />
                  </PopoverContent>
                </Popover>
              ) : null}
              {filtersActive ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter(ALL);
                    setPriorityFilter(ALL);
                    setDueFilter("any");
                    setDueDate("");
                  }}
                >
                  Clear
                </Button>
              ) : null}
              <span className="ml-auto text-xs text-muted-foreground">
                {visibleTasks.length} of {tasks.length} tasks
              </span>
            </Card>

            {tasks.length === 0 ? (
              <Card className="p-8 text-center">
                <div className="text-lg font-semibold">No tasks yet</div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {tracker.canEdit
                    ? "Add your first task, or import your Easy Task Tracker spreadsheet."
                    : "Nothing has been tracked yet."}
                </p>
                {tracker.canEdit ? (
                  <Button className="mt-4" onClick={() => void page.addTask()}>
                    <Plus className="mr-1.5 h-4 w-4" /> Add task
                  </Button>
                ) : null}
              </Card>
            ) : (
              <Card className="overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <Table className="min-w-[1250px] table-fixed text-xs">
                    <colgroup>
                      <col className="w-10" />
                      <col className="w-72" />
                      <col className="w-28" />
                      <col className="w-36" />
                      <col className="w-32" />
                      <col className="w-72" />
                      <col className="w-80" />
                      {tracker.canEdit ? <col className="w-24" /> : null}
                    </colgroup>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="sticky left-0 z-20 bg-background">#</TableHead>
                        <TableHead className="sticky left-10 z-20 border-r bg-background">Task / Project</TableHead>
                        <TableHead>Priority</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Due Date / Day</TableHead>
                        <TableHead>Next Step / Latest Update</TableHead>
                        <TableHead>Notes / History</TableHead>
                        {tracker.canEdit ? <TableHead className="sr-only">Actions</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visibleTasks.map((task) => {
                        const index = tasks.findIndex((candidate) => candidate.id === task.id);
                        return (
                          <TrackerRow
                            key={task.id}
                            task={task}
                            number={index + 1}
                            isFirst={index === 0}
                            isLast={index === tasks.length - 1}
                            canEdit={tracker.canEdit}
                            canMove={!filtersActive}
                            onText={page.updateText}
                            onStatus={page.updateStatus}
                            onPriority={page.updatePriority}
                            onHistory={page.updateHistory}
                            onMove={page.moveTask}
                            onDelete={page.deleteTask}
                          />
                        );
                      })}
                      {visibleTasks.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={8} className="p-6 text-center text-sm text-muted-foreground">
                            No tasks match these filters.
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </TableBody>
                  </Table>
                </div>
                {tracker.canEdit ? (
                  <div className="border-t p-2">
                    <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => void page.addTask()}>
                      <Plus className="h-3.5 w-3.5" /> Add task
                    </Button>
                  </div>
                ) : null}
              </Card>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="text-left" aria-pressed={active} onClick={onClick}>
      <Card className={cn("p-3 transition hover:shadow-[var(--shadow-card)]", active && "border-primary ring-1 ring-primary")}>
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{value}</span>
          {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </div>
      </Card>
    </button>
  );
}

function TrackerRow({
  task,
  number,
  isFirst,
  isLast,
  canEdit,
  canMove,
  onText,
  onStatus,
  onPriority,
  onHistory,
  onMove,
  onDelete,
}: {
  task: TrackerTask;
  number: number;
  isFirst: boolean;
  isLast: boolean;
  canEdit: boolean;
  canMove: boolean;
  onText: (taskId: string, field: TrackerTextField, value: string) => unknown;
  onStatus: (taskId: string, status: TrackerStatus) => unknown;
  onPriority: (taskId: string, priority: TrackerPriority) => unknown;
  onHistory: (taskId: string, history: EditableHistoryEntry[]) => Promise<unknown>;
  onMove: (taskId: string, direction: "up" | "down") => unknown;
  onDelete: (taskId: string) => unknown;
}) {
  return (
    <TableRow className="align-top">
      <TableCell className="sticky left-0 z-10 bg-background pt-3 font-medium text-muted-foreground">{number}</TableCell>
      <TableCell className="sticky left-10 z-10 border-r bg-background">
        <EditableCell
          value={task.task}
          canEdit={canEdit}
          placeholder="Task / project"
          onSave={(value) => onText(task.id, "task", value)}
        />
        {task.updatedByName ? (
          <div
            className="mt-1 inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            title={`Last changed by ${task.updatedByName} on ${new Date(task.updatedAt).toLocaleString()}`}
          >
            <Pencil className="h-2.5 w-2.5" /> Updated by {task.updatedByName}
          </div>
        ) : null}
      </TableCell>
      <TableCell>
        {canEdit ? (
          <Select value={task.priority} onValueChange={(value) => onPriority(task.id, value as TrackerPriority)}>
            <SelectTrigger className={cn("h-8 text-xs font-medium", TRACKER_PRIORITY_STYLES[task.priority])} aria-label="Priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRACKER_PRIORITIES.map((priority) => (
                <SelectItem key={priority} value={priority}>
                  {TRACKER_PRIORITY_LABELS[priority]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="outline" className={cn("mt-1.5", TRACKER_PRIORITY_STYLES[task.priority])}>
            {TRACKER_PRIORITY_LABELS[task.priority]}
          </Badge>
        )}
      </TableCell>
      <TableCell>
        {canEdit ? (
          <Select value={task.status} onValueChange={(value) => onStatus(task.id, value as TrackerStatus)}>
            <SelectTrigger className={cn("h-8 text-xs font-medium", TRACKER_STATUS_STYLES[task.status])} aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TRACKER_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {TRACKER_STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="outline" className={cn("mt-1.5", TRACKER_STATUS_STYLES[task.status])}>
            {TRACKER_STATUS_LABELS[task.status]}
          </Badge>
        )}
      </TableCell>
      <TableCell>
        <DueDateCell
          value={task.due}
          overdue={matchesTrackerDueFilter(task, "overdue", trackerDueKey(new Date()))}
          canEdit={canEdit}
          onSave={(value) => onText(task.id, "due", value)}
        />
      </TableCell>
      <TableCell>
        <EditableCell
          value={task.nextStep}
          canEdit={canEdit}
          placeholder="Next step / latest update"
          onSave={(value) => onText(task.id, "nextStep", value)}
        />
      </TableCell>
      <TableCell>
        <HistoryCell
          history={task.history}
          canEdit={canEdit}
          taskName={task.task}
          onSave={(history) => onHistory(task.id, history)}
        />
      </TableCell>
      {canEdit ? (
        <TableCell>
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label="Move up"
              title={canMove ? "Move up" : "Clear the filters to reorder"}
              disabled={!canMove || isFirst}
              onClick={() => onMove(task.id, "up")}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label="Move down"
              title={canMove ? "Move down" : "Clear the filters to reorder"}
              disabled={!canMove || isLast}
              onClick={() => onMove(task.id, "down")}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              aria-label="Delete task"
              onClick={() => {
                if (window.confirm(`Delete "${task.task || "this task"}"?`)) onDelete(task.id);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}

type EditableHistoryEntry = { label: string; text: string; createdAt?: string };

/** The last two lines, with "Show all" for the rest; the owner edits the log in a dialog. */
function HistoryCell({
  history,
  canEdit,
  taskName,
  onSave,
}: {
  history: TrackerTask["history"];
  canEdit: boolean;
  taskName: string;
  onSave: (history: EditableHistoryEntry[]) => Promise<unknown>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const shown = expanded ? history : history.slice(-2);
  return (
    <div className="group relative py-1.5 pr-7">
      {history.length === 0 ? (
        <div className="text-muted-foreground">-</div>
      ) : (
        <div className="space-y-1">
          {shown.map((entry, index) => (
            <div key={`${entry.createdAt}-${index}`} className="leading-snug">
              <span className="font-medium text-muted-foreground">{entry.label}:</span>{" "}
              <span className="whitespace-pre-wrap break-words">{entry.text}</span>
            </div>
          ))}
          {history.length > 2 ? (
            <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => setExpanded((value) => !value)}>
              {expanded ? "Show less" : `Show all ${history.length}`}
            </button>
          ) : null}
        </div>
      )}
      {canEdit ? (
        <>
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-0 top-1 h-6 w-6 text-muted-foreground opacity-60 hover:opacity-100 group-hover:opacity-100"
            aria-label="Edit notes / history"
            title="Edit notes / history"
            onClick={() => setEditing(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          {editing ? (
            <HistoryEditor
              history={history}
              taskName={taskName}
              onClose={() => setEditing(false)}
              onSave={onSave}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function HistoryEditor({
  history,
  taskName,
  onClose,
  onSave,
}: {
  history: TrackerTask["history"];
  taskName: string;
  onClose: () => void;
  onSave: (history: EditableHistoryEntry[]) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<EditableHistoryEntry[]>(() =>
    history.length > 0 ? history.map((entry) => ({ ...entry })) : [{ label: "Note", text: "" }],
  );
  const [saving, setSaving] = useState(false);

  const change = (index: number, patch: Partial<EditableHistoryEntry>) =>
    setDraft((current) => current.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));

  const save = async () => {
    setSaving(true);
    const saved = await onSave(draft);
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit notes / history</DialogTitle>
          <DialogDescription>{taskName || "Untitled task"}. Lines left without text are removed.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
          {draft.map((entry, index) => (
            <div key={index} className="flex items-start gap-2">
              <Input
                className="h-9 w-32 shrink-0 text-xs"
                value={entry.label}
                placeholder="Label"
                aria-label={`Line ${index + 1} label`}
                onChange={(event) => change(index, { label: event.target.value })}
              />
              <Textarea
                className="min-h-[36px] flex-1 text-xs"
                rows={1}
                value={entry.text}
                placeholder="Note"
                aria-label={`Line ${index + 1} text`}
                onChange={(event) => change(index, { text: event.target.value })}
              />
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                aria-label={`Remove line ${index + 1}`}
                onClick={() => setDraft((current) => current.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDraft((current) => [...current, { label: "Note", text: "" }])}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add line
          </Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Due Date / Day: a calendar to pick the day, plus Ongoing / On Hold and Clear. Older free-text
// values ("Friday") are shown as they are until a new choice replaces them.
function DueDateCell({
  value,
  overdue,
  canEdit,
  onSave,
}: {
  value: string;
  overdue: boolean;
  canEdit: boolean;
  onSave: (value: string) => unknown;
}) {
  const [open, setOpen] = useState(false);
  const label = formatTrackerDue(value);
  const isDate = isTrackerDueDate(value);
  const labelClass = cn("truncate", overdue && "font-medium text-destructive");

  if (!canEdit) {
    return <div className={cn("py-1.5 leading-relaxed", labelClass)}>{label || "-"}</div>;
  }

  const choose = (next: string) => {
    setOpen(false);
    if (next.trim() !== value.trim()) onSave(next);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-8 w-full items-center gap-1.5 rounded-md border border-transparent px-2 text-left text-xs outline-none hover:border-input focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
          title={overdue ? "Overdue" : undefined}
        >
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          {label ? <span className={labelClass}>{label}</span> : <span className="text-muted-foreground">Pick a date</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={isDate ? dateFromDueKey(value.trim()) : undefined}
          defaultMonth={isDate ? dateFromDueKey(value.trim()) : new Date()}
          onSelect={(date) => {
            if (date) choose(trackerDueKey(date));
          }}
          autoFocus
        />
        <div className="flex flex-wrap gap-1.5 border-t p-2">
          {TRACKER_DUE_TEXT_OPTIONS.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={value.trim().toLowerCase() === option.toLowerCase() ? "secondary" : "outline"}
              className="h-7 text-xs"
              onClick={() => choose(option)}
            >
              {option}
            </Button>
          ))}
          {value.trim() ? (
            <Button type="button" size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => choose("")}>
              Clear
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function EditableCell({
  value,
  canEdit,
  singleLine,
  placeholder,
  onSave,
}: {
  value: string;
  canEdit: boolean;
  singleLine?: boolean;
  placeholder?: string;
  onSave: (value: string) => unknown;
}) {
  const [draft, setDraft] = useState(value);
  const [isFocused, setIsFocused] = useState(false);

  // Follow server updates while the cell is not being edited.
  useEffect(() => {
    if (!isFocused) setDraft(value);
  }, [value, isFocused]);

  if (!canEdit) {
    return <div className="whitespace-pre-wrap break-words py-1.5 leading-relaxed">{value || "-"}</div>;
  }

  const commit = () => {
    setIsFocused(false);
    if (draft.trim() !== value.trim()) {
      onSave(draft);
    }
  };

  if (singleLine) {
    return (
      <input
        className="h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-xs outline-none hover:border-input focus:border-ring focus:ring-1 focus:ring-ring"
        value={draft}
        placeholder={placeholder}
        onFocus={() => setIsFocused(true)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    );
  }

  return (
    <Textarea
      className="min-h-[56px] resize-y border-transparent bg-transparent px-2 py-1.5 text-xs shadow-none hover:border-input focus-visible:border-ring"
      value={draft}
      placeholder={placeholder}
      onFocus={() => setIsFocused(true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
    />
  );
}
