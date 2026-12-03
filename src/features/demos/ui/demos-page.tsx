import { MultiSearchSelect } from "@/components/multi-search-select";
import { RecordLink } from "@/components/record-link";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Trash2,
  Clock,
  Filter,
  MapPin,
  Monitor,
  Phone,
  Plus,
  Presentation,
  RefreshCw,
  Users as UsersIcon,
  XCircle,
  PencilLine,
  UserPlus,
} from "lucide-react";
import { ownerSelectOptions, ownerSelectValue, useAssignableOwners } from "@/hooks/use-assignable-owners";
import { useEffect, useMemo, useState } from "react";
import { useLastShownRecord } from "@/hooks/use-last-shown-record";
import { useNavigate } from "@tanstack/react-router";
import { Route as DemosRoute } from "@/routes/demos";
import { AppShell } from "@/components/app-shell";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { bulkUpdateSummary, type BulkUpdateResult } from "../../../../convex/bulkUpdate.lib";
import {
  DEMO_BULK_STATUSES,
  DEMO_BULK_TYPES,
  DEMO_BULK_UPDATE_LABELS,
} from "../../../../convex/demoBulkUpdate.lib";
import { Textarea } from "@/components/ui/textarea";
import { useDemosPage } from "./use-demos-page";
import { DemoDetailEditor } from "./demo-detail-editor";
import { DemoLeadDetails } from "./demo-lead-details";
import { ScheduleDemoDialog } from "./schedule-demo-dialog";
import {
  DemoChangeDateDialog,
  DemoCompleteDialog,
  UpcomingDemosList,
  todayDateKey,
  type UpcomingDemo,
} from "./demo-workflow";
import { DEMO_OUTCOMES } from "@/features/demos/domain/demo";
import { DemoMeetingPanel } from "./demo-online-meeting";
import { useRescheduleDemo } from "./use-reschedule-demo";
import { ManageAttendeesDialog } from "@/features/calendar/ui/manage-attendees-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { kanbanColumnClassName, useKanbanDrag } from "@/components/kanban-drag";
import { SortMenu } from "@/components/sort-menu";
import { canMoveDemoDirectly } from "@/features/demos/domain/demo";
import { toast } from "sonner";

const statusStyle: Record<string, { cls: string; icon: typeof Clock }> = {
  Scheduled: { cls: "bg-blue-100 text-blue-700", icon: Clock },
  Completed: { cls: "bg-emerald-100 text-emerald-700", icon: CheckCircle2 },
  Cancelled: { cls: "bg-slate-100 text-slate-600", icon: XCircle },
  Rescheduled: { cls: "bg-amber-100 text-amber-700", icon: RefreshCw },
  "No-show": { cls: "bg-primary/15 text-primary", icon: AlertCircle },
};

const outcomeStyle: Record<string, string> = {
  "Closed sale": "bg-emerald-100 text-emerald-700",
  "Requested proposal": "bg-blue-100 text-blue-700",
  Interested: "bg-teal-100 text-teal-700",
  "Needs more information": "bg-amber-100 text-amber-700",
  "Follow-up required": "bg-amber-100 text-amber-700",
  "Decision pending": "bg-slate-100 text-slate-700",
  "Budget issue": "bg-rose-100 text-rose-700",
  "Not interested": "bg-slate-200 text-slate-700",
};

const typeIcon: Record<string, typeof Monitor> = {
  Online: Monitor,
  Onsite: MapPin,
  Phone,
  "Group demo": UsersIcon,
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

export function DemosPage() {
  const page = useDemosPage();
  const routeSearch = DemosRoute.useSearch();
  const navigate = useNavigate();
  const [selectedDemoId, setSelectedDemoId] = useState<string | null>(null);
  const [peopleDemoId, setPeopleDemoId] = useState<string | null>(null);
  // A `?demo=<id>` link waiting for the list (and, if needed, for its filters to be cleared).
  const [pendingDemoId, setPendingDemoId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedDemoIds, setSelectedDemoIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isFieldUpdateOpen, setIsFieldUpdateOpen] = useState(false);
  const [emailDemoIds, setEmailDemoIds] = useState<string[]>([]);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [isLogCompletedOpen, setIsLogCompletedOpen] = useState(false);
  // Demos being marked completed (one from a row, or the bulk selection) and the one being moved.
  const [completingDemos, setCompletingDemos] = useState<UpcomingDemo[] | null>(null);
  const [changingDemo, setChangingDemo] = useState<UpcomingDemo | null>(null);
  // Memoized: the shared dialog resets its form when the field list identity changes.
  const assignableOwners = page.assignableOwners;
  const demoUpdateFields = useMemo<BulkUpdateFieldDef[]>(() => [
    {
      key: "salesperson",
      label: DEMO_BULK_UPDATE_LABELS.salesperson,
      type: "select",
      options: assignableOwners.map((owner) => ({
        value: owner.id,
        label: owner.isCurrentUser ? `${owner.fullName} (me)` : owner.fullName,
      })),
    },
    {
      key: "status",
      label: DEMO_BULK_UPDATE_LABELS.status,
      type: "select",
      options: DEMO_BULK_STATUSES.map((status) => ({ value: status, label: status })),
    },
    {
      key: "type",
      label: DEMO_BULK_UPDATE_LABELS.type,
      type: "select",
      options: DEMO_BULK_TYPES.map((type) => ({ value: type, label: type })),
    },
    {
      key: "nextAction",
      label: DEMO_BULK_UPDATE_LABELS.nextAction,
      type: "text",
      placeholder: "For example: Send the proposal",
      allowEmpty: true,
    },
    { key: "followUpDate", label: DEMO_BULK_UPDATE_LABELS.followUpDate, type: "date", allowEmpty: true },
  ], [assignableOwners]);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [deletingContactId, setDeletingContactId] = useState<string | null>(null);
  // Stays open (last copy) if a save or refresh moves the demo out of the current view.
  const selectedDemo = useLastShownRecord(
    selectedDemoId,
    useMemo(() => page.demos.find((demo) => demo.id === selectedDemoId) ?? null, [page.demos, selectedDemoId]),
  );
  const selectedContact = useMemo(
    () =>
      selectedDemo?.contactId
        ? page.organizationContacts.find((contact) => contact.id === selectedDemo.contactId) ?? null
        : null,
    [page.organizationContacts, selectedDemo],
  );

  const boardDrag = useKanbanDrag<(typeof page.demos)[number], string>({
    enabled: page.canEdit && !selectionMode,
    getId: (demo) => demo.id,
    getColumn: (demo) => demo.status,
    canDrop: (demo, status) => canMoveDemoDirectly(demo.status, status),
    onMove: async (demo, status) => {
      try {
        await page.updateDemoStatus(demo.id, status);
        toast.success("Demo status updated", { description: `${demo.organizationName} moved to ${status}.` });
      } catch (error) {
        toast.error("Status update failed", {
          description: readableErrorMessage(error, "Failed to update the demo status."),
        });
        throw error;
      }
    },
  });

  const rescheduleDemo = useRescheduleDemo(page.canEdit);

  // Rescheduling cancels the old online meeting; the shared hook books a new one for the new time
  // with the same provider, duration, and recipients (the server emails everyone the new time).
  async function rescheduleWithMeeting(demoId: string, scheduledDate: string, scheduledTime: string) {
    await rescheduleDemo(
      page.demos.find((item) => item.id === demoId),
      demoId,
      scheduledDate,
      scheduledTime,
    );
  }

  useEffect(() => {
    if (selectedDemoId && !selectedDemo) {
      setSelectedDemoId(null);
    }
  }, [selectedDemo, selectedDemoId]);

  // Switching saved views starts a fresh selection and closes the open demo.
  useEffect(() => {
    setSelectionMode(false);
    setSelectedDemoIds(new Set());
    setSelectedDemoId(null);
  }, [page.viewsWorkspace.activeViewId]);

  // `?demo=<id>` opens that demo. If the current view or filters hide it, show all demos once.
  useEffect(() => {
    if (routeSearch.demo) setPendingDemoId(routeSearch.demo);
  }, [routeSearch.demo]);
  useEffect(() => {
    if (!pendingDemoId || !page.isLoaded) return;
    if (page.demos.some((demo) => demo.id === pendingDemoId)) {
      setSelectedDemoId(pendingDemoId);
      setPendingDemoId(null);
      return;
    }
    const workspace = page.viewsWorkspace;
    if (workspace.activeViewId !== null) {
      workspace.activateView(null);
      return;
    }
    const config = workspace.activeConfiguration;
    if (config.filters.length || config.searchText) {
      workspace.updateActiveConfiguration({ ...config, filters: [], searchText: "" });
      return;
    }
    setPendingDemoId(null);
  }, [pendingDemoId, page.isLoaded, page.demos, page.viewsWorkspace]);

  useEffect(() => {
    setSelectedDemoIds((current) => {
      const visibleIds = new Set(page.demos.map((demo) => demo.id));
      const next = new Set(Array.from(current).filter((demoId) => visibleIds.has(demoId)));
      return next.size === current.size ? current : next;
    });
  }, [page.demos]);

  const allDemosSelected = page.demos.length > 0 && selectedDemoIds.size === page.demos.length;
  const selectedCount = selectedDemoIds.size;
  const selectedDemoNames = page.demos
    .filter((demo) => selectedDemoIds.has(demo.id))
    .slice(0, 3)
    .map((demo) => demo.organizationName);

  function startSelection() {
    setSelectionMode(true);
    setSelectedDemoId(null);
    setSelectedDemoIds(new Set(page.demos.map((demo) => demo.id)));
  }

  function cancelSelection() {
    setSelectionMode(false);
    setSelectedDemoIds(new Set());
    setIsBulkDeleteOpen(false);
  }

  function toggleDemoSelection(demoId: string) {
    setSelectedDemoIds((current) => {
      const next = new Set(current);
      if (next.has(demoId)) {
        next.delete(demoId);
      } else {
        next.add(demoId);
      }
      return next;
    });
  }

  function toggleAllDemos() {
    setSelectedDemoIds(allDemosSelected ? new Set() : new Set(page.demos.map((demo) => demo.id)));
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-5 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Presentation className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Demo Management</h1>
              <p className="text-sm text-muted-foreground">
                Schedule, track, and follow up on organization demos from the backend.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {page.canDelete || page.canEdit ? (
              selectionMode ? (
                <SelectionToolbar
                  noun="demo"
                  selectedCount={selectedCount}
                  selectableCount={page.demos.length}
                  allSelected={allDemosSelected}
                  onToggleAll={toggleAllDemos}
                  onCancel={cancelSelection}
                >
                  {page.canEdit ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0}
                        onClick={() => setIsFieldUpdateOpen(true)}
                      >
                        <PencilLine className="h-3.5 w-3.5" />
                        Bulk update
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0}
                        onClick={() =>
                          setCompletingDemos(page.demos.filter((demo) => selectedDemoIds.has(demo.id)))
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark completed ({selectedCount})
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        disabled={selectedCount === 0}
                        onClick={() => setEmailDemoIds(Array.from(selectedDemoIds))}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Email selected ({selectedCount})
                      </Button>
                    </>
                  ) : null}
                  {page.canDelete ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      className="gap-1.5"
                      disabled={selectedCount === 0}
                      onClick={() => setIsBulkDeleteOpen(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete selected ({selectedCount})
                    </Button>
                  ) : null}
                </SelectionToolbar>
              ) : (
                <StartSelectionButton disabled={!page.demos.length} onClick={startSelection} />
              )
            ) : null}
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Filter
            </Button>
            {page.canEdit ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => setIsLogCompletedOpen(true)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Log completed demo
                </Button>
                <Button size="sm" className="gap-1.5" onClick={() => setIsScheduleOpen(true)} data-assistant-target="demos-schedule">
                  <Plus className="h-3.5 w-3.5" /> Schedule demo
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view demos.
          </Card>
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Scheduled</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.scheduled}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Completed</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.completed}</div>
          </Card>
          <Card className="border-primary/30 bg-primary/5 p-4">
            <div className="text-xs font-medium text-primary">Closed from demo</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.closedSales}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Follow-ups</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.followUps}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Conversion</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.conversion}%</div>
          </Card>
        </div>

        <SavedViewsBar
          workspace={page.viewsWorkspace}
          noun={{ singular: "demo", plural: "demos" }}
          totalCount={page.viewCounts.total}
          viewCounts={page.viewCounts.byViewId}
        />

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <Input
            placeholder="Search demos..."
            value={page.search}
            onChange={(event) => page.setSearch(event.target.value)}
            className="h-9 w-60"
          />
          <Select value={page.organizationId} onValueChange={page.setOrganizationId}>
            <SelectTrigger className="h-9 w-56">
              <SelectValue placeholder="Organization" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All organizations</SelectItem>
              {page.filters.organizations.map((organization) => (
                <SelectItem key={organization.id} value={organization.id}>
                  {organization.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.status} onValueChange={page.setStatus}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {page.filters.statuses.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.outcome} onValueChange={page.setOutcome}>
            <SelectTrigger className="h-9 w-52">
              <SelectValue placeholder="Outcome" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All outcomes</SelectItem>
              {page.filters.outcomes.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.type} onValueChange={page.setType}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {page.filters.types.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.salespersonName} onValueChange={page.setSalespersonName}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Salesperson" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All salespeople</SelectItem>
              {page.filters.salespeople.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Tick several regions (e.g. every way "Vaal" was typed); a record in any of them matches. */}
          <MultiSearchSelect
            values={page.regions}
            onChange={page.setRegions}
            options={page.filters.regions}
            placeholder="All regions"
            searchPlaceholder="Type a region…"
            emptyText="No region matches."
            noun="regions"
            clearLabel="All regions"
            aria-label="Filter demos by region"
            className="w-48"
          />
          <SortMenu options={page.sortOptions} value={page.sort} onChange={page.setSort} className="h-9" />
        </Card>

        <div className="flex justify-end">
          <Tabs value={page.view} onValueChange={(value) => page.setView(value as typeof page.view)}>
            <TabsList>
              <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
              <TabsTrigger value="board">Board</TabsTrigger>
              <TabsTrigger value="list">List</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {page.view === "upcoming" ? (
          <UpcomingDemosList
            demos={page.demos}
            canEdit={page.canEdit}
            selectionMode={selectionMode}
            selectedIds={selectedDemoIds}
            onToggle={toggleDemoSelection}
            onOpen={setSelectedDemoId}
            onChangeDate={setChangingDemo}
            onComplete={(demo) => setCompletingDemos([demo])}
            onAddPeople={setPeopleDemoId}
          />
        ) : page.view === "board" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {page.filters.statuses.map((demoStatus) => {
              const column = page.demos.filter((demo) => boardDrag.columnOf(demo) === demoStatus);
              const StatusIcon = statusStyle[demoStatus]?.icon ?? Clock;
              return (
                <div
                  key={demoStatus}
                  className={`min-h-[200px] rounded-lg bg-muted/40 p-2 transition ${kanbanColumnClassName(
                    boardDrag.columnState(demoStatus),
                  )}`}
                  {...boardDrag.columnProps(demoStatus)}
                >
                  <div className="mb-2 flex items-center justify-between px-2 py-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <StatusIcon className="h-3.5 w-3.5" />
                      {demoStatus}
                    </div>
                    <Badge variant="secondary" className="text-[10px]">
                      {column.length}
                    </Badge>
                  </div>
                  <div className="space-y-2">
                    {column.map((demo) => (
                      <DemoCard
                        key={demo.id}
                        demo={demo}
                        selectionMode={selectionMode}
                        selected={selectedDemoIds.has(demo.id)}
                        dragProps={boardDrag.cardProps(demo)}
                        dimmed={boardDrag.isDragging(demo) || boardDrag.isPending(demo)}
                        onSelect={() =>
                          selectionMode ? toggleDemoSelection(demo.id) : setSelectedDemoId(demo.id)
                        }
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Card className="overflow-hidden">
            <div
              className={`grid ${
                selectionMode
                  ? "grid-cols-[36px_1fr_140px_120px_110px_140px_140px_32px]"
                  : "grid-cols-[1fr_140px_120px_110px_140px_140px_32px]"
              } gap-3 border-b border-border bg-muted/40 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground`}
            >
              {selectionMode ? (
                <div>
                  <Checkbox checked={allDemosSelected} onCheckedChange={toggleAllDemos} aria-label="Select all demos" />
                </div>
              ) : null}
              <div>Organization / Contact</div>
              <div>Date</div>
              <div>Type</div>
              <div>Status</div>
              <div>Outcome</div>
              <div>Next action</div>
              <div>Rep</div>
            </div>
            <div className="divide-y divide-border">
              {page.demos.map((demo) => (
                <DemoRow
                  key={demo.id}
                  demo={demo}
                  selectionMode={selectionMode}
                  selected={selectedDemoIds.has(demo.id)}
                  onSelect={() => (selectionMode ? toggleDemoSelection(demo.id) : setSelectedDemoId(demo.id))}
                />
              ))}
              {!page.demos.length ? (
                <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                  No demos match the current filters.
                </div>
              ) : null}
            </div>
          </Card>
        )}

        <ManageAttendeesDialog
          meetingId={peopleDemoId ? `demo:${peopleDemoId}` : null}
          open={Boolean(peopleDemoId)}
          onOpenChange={(open) => {
            if (!open) setPeopleDemoId(null);
          }}
        />

        <Sheet
          open={!!selectedDemo}
          onOpenChange={(open) => {
            if (open) return;
            setSelectedDemoId(null);
            if (routeSearch.demo) void navigate({ to: "/demos", search: {}, replace: true });
          }}
        >
          <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
            <SheetHeader>
              <SheetTitle>{selectedDemo?.organizationName ?? "Demo details"}</SheetTitle>
              <SheetDescription>
                Demo and linked contact information from the Convex database.
              </SheetDescription>
            </SheetHeader>

            {selectedDemo ? (
              <div className="mt-6 space-y-6">
                <section className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">{selectedDemo.productLabel}</div>
                      <div className="text-xs text-muted-foreground">
                        {selectedDemo.scheduledDate} at {selectedDemo.scheduledTime}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className={`gap-1 text-[10px] ${statusStyle[selectedDemo.status]?.cls ?? ""}`}>
                        {selectedDemo.status}
                      </Badge>
                      {page.canEdit ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="h-7 gap-1 px-2" aria-label="Demo options">
                              <MoreHorizontal className="h-4 w-4" />
                              Options
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setPeopleDemoId(selectedDemo.id)}>
                              <UserPlus className="mr-2 h-4 w-4" />
                              Add people
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid gap-3 rounded-lg border border-border/70 p-3 text-sm">
                    <DetailRow label="Type" value={selectedDemo.type} />
                    <DetailRow label="Salesperson" value={selectedDemo.salespersonName} />
                    <DetailRow label="Next action" value={selectedDemo.nextAction ?? "None"} />
                    <DetailRow label="Follow-up date" value={selectedDemo.followUpDate ?? "Not set"} />
                    <div className="grid gap-1 sm:grid-cols-[140px_1fr] sm:items-start">
                      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">People</div>
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>
                          {selectedDemo.attendeeLabels.length ? selectedDemo.attendeeLabels.join(", ") : "No one added"}
                        </span>
                        {page.canEdit ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2"
                            onClick={() => setPeopleDemoId(selectedDemo.id)}
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Add people
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </section>

                <DemoMeetingPanel
                  demo={selectedDemo}
                  canEdit={page.canEdit}
                  defaultEmails={selectedContact?.email ? [selectedContact.email.toLowerCase()] : []}
                />

                <DemoDetailEditor
                  demo={selectedDemo}
                  canEdit={page.canEdit}
                  actions={{
                    updateDemoStatus: page.updateDemoStatus,
                    completeDemo: page.completeDemo,
                    rescheduleDemo: rescheduleWithMeeting,
                    updateDemoNotes: page.updateDemoNotes,
                  }}
                />

                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">Linked contact</h3>
                      <p className="text-xs text-muted-foreground">
                        Contact details are loaded from the organization contacts database.
                      </p>
                    </div>
                    {selectedContact ? (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1.5"
                          onClick={() => setEditingContactId(selectedContact.id)}
                          disabled={!page.canEditContacts}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-1.5 text-destructive hover:text-destructive"
                          onClick={() => setDeletingContactId(selectedContact.id)}
                          disabled={!page.canDeleteContacts}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {selectedContact ? (
                    <div className="space-y-4 rounded-lg border border-border/70 p-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="h-12 w-12">
                          <AvatarFallback className="bg-primary/10 text-sm text-primary">
                            {initials(selectedContact.fullName)}
                          </AvatarFallback>
                        </Avatar>
                        <div>
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-semibold">{selectedContact.fullName}</div>
                            {selectedContact.isPrimaryForOrganization ? (
                              <Badge variant="secondary" className="text-[10px]">
                                Primary contact
                              </Badge>
                            ) : null}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {selectedContact.position}
                            {selectedContact.department ? ` • ${selectedContact.department}` : ""}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-3 text-sm">
                        <DetailRow label="Organization" value={selectedContact.organizationName ?? selectedDemo.organizationName} />
                        <DetailRow label="Owner" value={selectedContact.ownerName} />
                        <DetailRow label="Decision role" value={selectedContact.decisionRole ?? "Not set"} />
                        <DetailRow label="Influence" value={selectedContact.influenceLevel ?? "Not rated"} />
                        <DetailRow
                          label="Preferred communication"
                          value={selectedContact.preferredCommunicationMethod ?? "Not set"}
                        />
                        <DetailRow label="Relationship" value={selectedContact.relationshipStrength ?? "Not set"} />
                      </div>

                      <div className="grid gap-2 rounded-md bg-muted/40 p-3 text-sm">
                        <ContactLine
                          icon={<Mail className="h-3.5 w-3.5" />}
                          label="Email"
                          value={selectedContact.email ?? "No email"}
                        />
                        <ContactLine
                          icon={<Phone className="h-3.5 w-3.5" />}
                          label="Phone"
                          value={selectedContact.phone ?? "No phone"}
                        />
                        <ContactLine
                          icon={<MessageCircle className="h-3.5 w-3.5" />}
                          label="WhatsApp"
                          value={selectedContact.whatsapp ?? "No WhatsApp"}
                        />
                      </div>

                      <div className="rounded-md border border-border/70 p-3 text-sm">
                        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Notes
                        </div>
                        <div>{selectedContact.notes ?? "No notes recorded."}</div>
                      </div>
                    </div>
                  ) : (
                    <Card className="p-4 text-sm text-muted-foreground">
                      {selectedDemo.contactId
                        ? "The linked contact record was not found. It may have been deleted."
                        : "This demo does not have a linked contact yet."}
                    </Card>
                  )}
                </section>

                <DemoLeadDetails demoId={selectedDemo.id} />
              </div>
            ) : null}
          </SheetContent>
        </Sheet>

        <EditDemoContactDialog
          open={!!selectedContact && editingContactId === selectedContact.id}
          contact={selectedContact}
          positions={page.constants.positions}
          decisionRoles={page.constants.decisionRoles}
          influenceLevels={page.constants.influenceLevels}
          preferredCommunicationMethods={page.constants.preferredCommunicationMethods}
          relationshipStrengths={page.constants.relationshipStrengths}
          onOpenChange={(open) => {
            if (!open) {
              setEditingContactId(null);
            }
          }}
          onSubmit={async (values) => {
            if (!selectedContact) {
              return;
            }

            try {
              await page.handleUpdateContact(selectedContact.id, values);
              toast.success("Contact updated", {
                description: `${values.fullName.trim()} was updated in the database.`,
              });
              setEditingContactId(null);
            } catch (error) {
              throw normalizeError(error, "Failed to update contact.");
            }
          }}
        />

        {page.canEdit ? (
          <>
            <ScheduleDemoDialog
              open={isScheduleOpen}
              onOpenChange={setIsScheduleOpen}
              organizations={page.filters.bookingOrganizations}
              types={page.filters.types}
              ownerOptions={page.ownerOptions}
              currentOwnerId={page.currentOwnerId}
              onSchedule={page.handleScheduleDemo}
            />
            <ScheduleDemoDialog
              mode="completed"
              open={isLogCompletedOpen}
              onOpenChange={setIsLogCompletedOpen}
              organizations={page.filters.bookingOrganizations}
              types={page.filters.types}
              ownerOptions={page.ownerOptions}
              currentOwnerId={page.currentOwnerId}
              onSchedule={page.handleScheduleDemo}
              outcomes={DEMO_OUTCOMES}
              today={todayDateKey()}
              onRecordCompleted={page.recordCompletedDemo}
            />
          </>
        ) : null}

        <DemoCompleteDialog
          open={!!completingDemos}
          count={completingDemos?.length ?? 0}
          defaultDate={
            completingDemos?.length === 1 ? completingDemos[0].scheduledDate : todayDateKey()
          }
          onOpenChange={(open) => (!open ? setCompletingDemos(null) : undefined)}
          onSubmit={async ({ outcome, completedDate }) => {
            if (!completingDemos) return;
            try {
              const result = await page.completeDemos(
                completingDemos.map((demo) => demo.id),
                outcome,
                completedDate,
              );
              toast.success(
                `${result.completed} demo${result.completed === 1 ? "" : "s"} marked completed`,
                {
                  description: result.skipped
                    ? `${result.skipped} skipped (already completed or cancelled).`
                    : `Counted in Demos completed for ${completedDate}.`,
                },
              );
              setCompletingDemos(null);
              if (selectionMode) cancelSelection();
            } catch (error) {
              toast.error("Could not mark the demo completed", {
                description: readableErrorMessage(error, "Failed to complete the demo."),
              });
            }
          }}
        />
        <DemoChangeDateDialog
          demo={changingDemo}
          onOpenChange={(open) => (!open ? setChangingDemo(null) : undefined)}
          onSubmit={async (demoId, scheduledDate, scheduledTime) => {
            try {
              await rescheduleWithMeeting(demoId, scheduledDate, scheduledTime);
              toast.success("Demo date changed", {
                description: `Now on ${scheduledDate} at ${scheduledTime}. The lead and everyone on the demo are emailed the new time.`,
              });
              setChangingDemo(null);
            } catch (error) {
              toast.error("Could not change the date", {
                description: readableErrorMessage(error, "Failed to reschedule the demo."),
              });
            }
          }}
        />

        <BulkFieldUpdateDialog
          open={isFieldUpdateOpen}
          onOpenChange={setIsFieldUpdateOpen}
          fields={demoUpdateFields}
          selectedCount={selectedCount}
          noun={{ singular: "demo", plural: "demos" }}
          onApply={async (updates) => {
            try {
              const result: BulkUpdateResult = await page.bulkUpdateDemoFields(
                Array.from(selectedDemoIds),
                updates,
              );
              toast.success("Demos updated", { description: bulkUpdateSummary(result) });
              cancelSelection();
            } catch (error) {
              toast.error("Update failed", {
                description: readableErrorMessage(error, "Failed to update the selected demos."),
              });
              throw error;
            }
          }}
        />
        <RecordBulkEmailDialog
          module="demos"
          noun="demo"
          ids={emailDemoIds}
          open={emailDemoIds.length > 0}
          onOpenChange={(open) => {
            if (!open) setEmailDemoIds([]);
          }}
        />
        <BulkConfirmDialog
          open={isBulkDeleteOpen}
          onOpenChange={setIsBulkDeleteOpen}
          title="Delete selected demos?"
          description={
            selectedCount
              ? `${selectedCount} demo${selectedCount === 1 ? "" : "s"} will be permanently removed${
                  selectedDemoNames.length ? `, including ${selectedDemoNames.join(", ")}` : ""
                }. Linked demo calendar events will also be removed.`
              : "Select at least one demo before deleting."
          }
          confirmLabel="Delete demos"
          busyLabel="Deleting..."
          busy={isBulkDeleting}
          destructive
          confirmDisabled={selectedCount === 0}
          onConfirm={async () => {
            const demoIds = Array.from(selectedDemoIds);
            if (!demoIds.length) return;
            setIsBulkDeleting(true);
            try {
              const result = await page.handleDeleteDemos(demoIds);
              toast.success("Demos deleted", {
                description: `${result.deleted} demo${result.deleted === 1 ? "" : "s"} removed from the database.`,
              });
              setSelectedDemoId(null);
              cancelSelection();
            } catch (error) {
              toast.error("Delete failed", {
                description: normalizeError(error, "Failed to delete selected demos.").message,
              });
            } finally {
              setIsBulkDeleting(false);
            }
          }}
        />

        <AlertDialog
          open={!!selectedContact && deletingContactId === selectedContact.id}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingContactId(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete linked contact?</AlertDialogTitle>
              <AlertDialogDescription>
                {selectedContact
                  ? `${selectedContact.fullName} will be removed from the database and the demo will no longer show that contact.`
                  : "This contact will be removed from the database."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (!selectedContact) {
                    return;
                  }

                  try {
                    await page.handleDeleteContact(selectedContact.id);
                    toast.success("Contact deleted", {
                      description: `${selectedContact.fullName} was removed from the database.`,
                    });
                    setDeletingContactId(null);
                  } catch (error) {
                    toast.error("Delete failed", {
                      description: normalizeError(error, "Failed to delete contact.").message,
                    });
                  }
                }}
              >
                Delete contact
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppShell>
  );
}

function DemoCard({
  demo,
  selectionMode,
  selected,
  dragProps,
  dimmed,
  onSelect,
}: {
  demo: ReturnType<typeof useDemosPage>["demos"][number];
  selectionMode?: boolean;
  selected?: boolean;
  dragProps?: ReturnType<ReturnType<typeof useKanbanDrag>["cardProps"]>;
  dimmed?: boolean;
  onSelect: () => void;
}) {
  const TIcon = typeIcon[demo.type] ?? Monitor;

  return (
    <Card
      className={`cursor-pointer space-y-2 p-3 transition hover:shadow-sm ${
        selected ? "border-primary bg-primary/5 ring-1 ring-primary/40" : ""
      } ${dragProps?.draggable ? "active:cursor-grabbing" : ""} ${dimmed ? "opacity-60" : ""}`}
      onClick={onSelect}
      {...dragProps}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {selectionMode ? (
              <Checkbox
                checked={selected}
                onClick={(event) => event.stopPropagation()}
                onCheckedChange={onSelect}
                aria-label={`Select ${demo.organizationName}`}
              />
            ) : null}
            <div className="truncate text-sm font-semibold">
              <RecordLink kind="demo" id={demo.id} onOpen={onSelect}>
                {demo.organizationName}
              </RecordLink>
            </div>
          </div>
          <div className="text-[11px] text-muted-foreground">{demo.contactName ?? "No contact linked"}</div>
        </div>
        <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/10 text-primary">
          <TIcon className="h-3.5 w-3.5" />
        </div>
      </div>
      <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
        <Calendar className="h-3 w-3" />
        {demo.scheduledDate} - {demo.scheduledTime}
      </div>
      <div className="truncate text-[11px]">
        <span className="text-muted-foreground">Product: </span>
        {demo.productLabel}
      </div>
      {demo.outcome ? (
        <Badge variant="outline" className={`text-[10px] ${outcomeStyle[demo.outcome] ?? ""}`}>
          {demo.outcome}
        </Badge>
      ) : null}
      <div className="flex items-center justify-between border-t border-border/60 pt-1">
        <Avatar className="h-6 w-6">
          <AvatarFallback className="bg-primary/10 text-[9px] text-primary">
            {initials(demo.salespersonName)}
          </AvatarFallback>
        </Avatar>
        <span className="truncate text-[10px] text-muted-foreground">
          {demo.nextAction ? `-> ${demo.nextAction}` : "No next action"}
        </span>
      </div>
    </Card>
  );
}

function DemoRow({
  demo,
  selectionMode,
  selected,
  onSelect,
}: {
  demo: ReturnType<typeof useDemosPage>["demos"][number];
  selectionMode?: boolean;
  selected?: boolean;
  onSelect: () => void;
}) {
  const S = statusStyle[demo.status] ?? statusStyle.Scheduled;
  const TIcon = typeIcon[demo.type] ?? Monitor;

  return (
    <div
      className={`grid cursor-pointer ${
        selectionMode
          ? "grid-cols-[36px_1fr_140px_120px_110px_140px_140px_32px]"
          : "grid-cols-[1fr_140px_120px_110px_140px_140px_32px]"
      } items-center gap-3 px-4 py-3 hover:bg-muted/30 ${
        selected ? "bg-primary/5 ring-1 ring-inset ring-primary/30" : ""
      }`}
      onClick={onSelect}
    >
      {selectionMode ? (
        <div>
          <Checkbox
            checked={selected}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={onSelect}
            aria-label={`Select ${demo.organizationName}`}
          />
        </div>
      ) : null}
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">
          <RecordLink kind="demo" id={demo.id} onOpen={onSelect}>
            {demo.organizationName}
          </RecordLink>
        </div>
        <div className="truncate text-[11px] text-muted-foreground">
          {demo.contactName ?? "No contact"} - {demo.productLabel}
        </div>
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <Calendar className="h-3 w-3" />
        {demo.scheduledDate} {demo.scheduledTime}
      </div>
      <Badge variant="outline" className="gap-1 text-[10px]">
        <TIcon className="h-3 w-3" />
        {demo.type}
      </Badge>
      <Badge variant="outline" className={`gap-1 text-[10px] ${S.cls}`}>
        <S.icon className="h-3 w-3" />
        {demo.status}
      </Badge>
      <Badge variant="outline" className={`text-[10px] ${demo.outcome ? outcomeStyle[demo.outcome] ?? "" : ""}`}>
        {demo.outcome ?? "-"}
      </Badge>
      <div className="flex items-center gap-1 truncate text-xs text-muted-foreground">
        <ArrowRight className="h-3 w-3" />
        {demo.nextAction ?? "-"}
      </div>
      <Avatar className="h-7 w-7">
        <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
          {initials(demo.salespersonName)}
        </AvatarFallback>
      </Avatar>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_1fr] sm:items-start">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm">{value}</div>
    </div>
  );
}

function ContactLine({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground">{icon}</span>
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  );
}

type DemoContact = ReturnType<typeof useDemosPage>["organizationContacts"][number] | null;

type ContactFormValues = {
  fullName: string;
  title: string;
  position: string;
  department: string;
  organizationId: string;
  ownerName: string;
  email: string;
  phone: string;
  whatsapp: string;
  decisionRole: string;
  influenceLevel: string;
  preferredCommunicationMethod: string;
  relationshipStrength: string;
  isPrimaryForOrganization: string;
  notes: string;
};

function EditDemoContactDialog({
  open,
  contact,
  positions,
  decisionRoles,
  influenceLevels,
  preferredCommunicationMethods,
  relationshipStrengths,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  contact: DemoContact;
  positions: readonly string[];
  decisionRoles: readonly string[];
  influenceLevels: readonly string[];
  preferredCommunicationMethods: readonly string[];
  relationshipStrengths: readonly string[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = useState<ContactFormValues>(emptyContactForm());
  const owners = useAssignableOwners(open);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !contact) {
      return;
    }

    setValues({
      fullName: contact.fullName,
      title: contact.title ?? "",
      position: contact.position,
      department: contact.department ?? "",
      organizationId: contact.organizationId ?? "",
      ownerName: ownerSelectValue(
        owners,
        (contact as { ownerUserId?: string | null }).ownerUserId,
        contact.ownerName,
      ),
      email: contact.email ?? "",
      phone: contact.phone ?? "",
      whatsapp: contact.whatsapp ?? "",
      decisionRole: contact.decisionRole ?? "",
      influenceLevel: contact.influenceLevel ?? "",
      preferredCommunicationMethod: contact.preferredCommunicationMethod ?? "",
      relationshipStrength: contact.relationshipStrength ?? "",
      isPrimaryForOrganization: contact.isPrimaryForOrganization ? "Yes" : "No",
      notes: contact.notes ?? "",
    });
    setError(null);
  }, [contact, open]);

  function setField(name: keyof ContactFormValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!values.fullName.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!values.position.trim()) {
      setError("Position is required.");
      return;
    }
    if (!values.organizationId.trim()) {
      setError("Organization is required.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await onSubmit(values);
    } catch (submitError) {
      setError(normalizeError(submitError, "Failed to update contact.").message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Edit linked contact</SheetTitle>
          <SheetDescription>Update the contact record stored in the database.</SheetDescription>
        </SheetHeader>

        {contact ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Full name">
                <Input value={values.fullName} onChange={(event) => setField("fullName", event.target.value)} />
              </FormField>
              <FormField label="Title">
                <Input value={values.title} onChange={(event) => setField("title", event.target.value)} />
              </FormField>
              <FormField label="Position">
                <Select value={values.position} onValueChange={(value) => setField("position", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select position" />
                  </SelectTrigger>
                  <SelectContent>
                    {positions.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Department">
                <Input value={values.department} onChange={(event) => setField("department", event.target.value)} />
              </FormField>
              <FormField label="Owner">
                <Select value={values.ownerName} onValueChange={(value) => setField("ownerName", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select owner" />
                  </SelectTrigger>
                  <SelectContent>
                    {ownerSelectOptions(owners, values.ownerName.startsWith("legacy:") ? values.ownerName.slice(7) : null).map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Primary contact">
                <Select value={values.isPrimaryForOrganization} onValueChange={(value) => setField("isPrimaryForOrganization", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select option" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Yes">Yes</SelectItem>
                    <SelectItem value="No">No</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Email">
                <Input type="email" value={values.email} onChange={(event) => setField("email", event.target.value)} />
              </FormField>
              <FormField label="Phone">
                <Input value={values.phone} onChange={(event) => setField("phone", event.target.value)} />
              </FormField>
              <FormField label="WhatsApp">
                <Input value={values.whatsapp} onChange={(event) => setField("whatsapp", event.target.value)} />
              </FormField>
              <FormField label="Decision role">
                <Select value={values.decisionRole} onValueChange={(value) => setField("decisionRole", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {decisionRoles.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Influence level">
                <Select value={values.influenceLevel} onValueChange={(value) => setField("influenceLevel", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select level" />
                  </SelectTrigger>
                  <SelectContent>
                    {influenceLevels.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Preferred communication">
                <Select
                  value={values.preferredCommunicationMethod}
                  onValueChange={(value) => setField("preferredCommunicationMethod", value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select method" />
                  </SelectTrigger>
                  <SelectContent>
                    {preferredCommunicationMethods.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Relationship strength">
                <Select value={values.relationshipStrength} onValueChange={(value) => setField("relationshipStrength", value)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select strength" />
                  </SelectTrigger>
                  <SelectContent>
                    {relationshipStrengths.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <div className="md:col-span-2">
                <FormField label="Notes">
                  <Textarea value={values.notes} onChange={(event) => setField("notes", event.target.value)} rows={4} />
                </FormField>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                Save contact
              </Button>
            </div>
          </form>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function emptyContactForm(): ContactFormValues {
  return {
    fullName: "",
    title: "",
    position: "",
    department: "",
    organizationId: "",
    ownerName: "",
    email: "",
    phone: "",
    whatsapp: "",
    decisionRole: "",
    influenceLevel: "",
    preferredCommunicationMethod: "",
    relationshipStrength: "",
    isPrimaryForOrganization: "No",
    notes: "",
  };
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof Error) {
    return new Error(error.message);
  }

  return new Error(fallbackMessage);
}
