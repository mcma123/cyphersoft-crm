import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Route as SchoolsRoute } from "@/routes/schools";
import { MultiSearchSelect } from "@/components/multi-search-select";
import { RecordLink } from "@/components/record-link";
import {
  Archive,
  ArchiveRestore,
  Calendar as CalIcon,
  ChevronLeft,
  ChevronRight,
  Filter,
  Globe,
  Mail,
  MapPin,
  Maximize2,
  MoreHorizontal,
  PanelRightOpen,
  Pencil,
  PencilLine,
  Phone,
  School,
  Trash2,
  UserRoundCheck,
  Users as UsersIcon,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ArchiveScopeToggle } from "@/components/archive-scope-toggle";
import { SortMenu } from "@/components/sort-menu";
import {
  ownerSelectOptions,
  ownerSelectValue,
  useAssignableOwners,
  type AssignableOwner,
} from "@/hooks/use-assignable-owners";
import { archiveSummary } from "../../../../convex/recordArchive.lib";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EntityFormDialog, type FieldDef } from "@/components/entity-form-dialog";
import { ImportDataButton } from "@/components/import-data-button";
import { Input } from "@/components/ui/input";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SCHOOL_STATUSES, SCHOOL_TERMS, SCHOOL_TYPES } from "@/features/schools/domain/school";
import type { School as SchoolRecord } from "@/features/schools/domain/school";
import {
  schoolImportAcceptedHeaders,
  schoolImportExpectedColumns,
} from "@/features/schools/application/school-spreadsheet";
import { parseSchoolPageSize } from "@/features/schools/application/school-pagination";
import { formatCurrency } from "@/core/utils/money";
import { useSchoolsPage } from "./use-schools-page";
import { SchoolEngagementSheet } from "./school-engagement-sheet";
import { SchoolReassignmentDialog } from "./school-reassignment-dialog";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { bulkUpdateSummary } from "../../../../convex/bulkUpdate.lib";
import { SCHOOL_BULK_UPDATE_LABELS } from "../../../../convex/schoolBulkUpdate.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { toast } from "sonner";
import { showArchiveErrorToast } from "@/lib/archive-error-toast";

function statusColor(status: string) {
  switch (status) {
    case "Active customer":
      return "bg-emerald-100 text-emerald-700";
    case "Engaged":
      return "bg-primary/10 text-primary";
    case "Prospect":
      return "bg-amber-100 text-amber-700";
    case "At risk":
      return "bg-orange-100 text-orange-700";
    case "Lost":
      return "bg-slate-200 text-slate-700";
    default:
      return "bg-secondary";
  }
}

function formatOptional(value: string | null | undefined) {
  return value && value.trim() ? value : "-";
}

function formatDateLabel(value: string | null | undefined) {
  if (!value) {
    return "-";
  }

  return value.includes("T") ? value.slice(0, 10) : value;
}

function getInitials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

const baseSchoolFormFields: FieldDef[] = [
  { name: "name", label: "School name", required: true, placeholder: "e.g. Greenwood High School" },
  { name: "contactName", label: "Primary contact", placeholder: "Contact name" },
  { name: "type", label: "School type", type: "select", required: true, options: SCHOOL_TYPES },
  { name: "status", label: "Status", type: "select", options: SCHOOL_STATUSES },
  { name: "terms", label: "Terms", type: "select", options: SCHOOL_TERMS },
  { name: "location", label: "Location", placeholder: "Suburb, City", required: true },
  { name: "region", label: "Region / Province", placeholder: "e.g. Gauteng", required: true },
  { name: "city", label: "Account city", placeholder: "Johannesburg" },
  { name: "industry", label: "Industry", placeholder: "Education" },
  { name: "website", label: "Website", type: "url", placeholder: "schoolname.co.za" },
  { name: "phone", label: "Main phone", type: "tel", placeholder: "+27 ..." },
  { name: "email", label: "Main email", type: "email", placeholder: "info@school.co.za" },
  { name: "size", label: "School size", placeholder: "e.g. Large (1200+ learners)" },
  { name: "employeeBand", label: "Company size", placeholder: "e.g. 50-200" },
  { name: "learners", label: "Number of learners", type: "number" },
  { name: "owner", label: "Account owner", type: "select", placeholder: "Select an owner" },
  { name: "lastContactAt", label: "Last contact", placeholder: "YYYY-MM-DD or source label" },
  { name: "nextFollowUpAt", label: "Next follow-up", type: "date" },
  { name: "dealsCount", label: "Deals", type: "number" },
  { name: "openDeals", label: "Open deals", type: "number" },
  { name: "touchpoints", label: "Touchpoints", type: "number" },
  { name: "totalValueZar", label: "Total value (ZAR)", type: "number" },
  {
    name: "grades",
    label: "Grades offered",
    placeholder: "Comma-separated grade bands",
    colSpan: 2,
  },
  {
    name: "currentSolutions",
    label: "Current product solutions",
    placeholder: "Comma-separated solutions",
    colSpan: 2,
  },
  {
    name: "notes",
    label: "Notes",
    type: "textarea",
    placeholder: "Anything important about this school",
  },
];

// Owner is chosen from CRM users; a legacy (non-user) owner stays visible but cannot be typed.
function schoolFormFields(owners: AssignableOwner[], legacyOwnerName?: string): FieldDef[] {
  const options = ownerSelectOptions(owners, legacyOwnerName);
  return baseSchoolFormFields.map((field) => (field.name === "owner" ? { ...field, options } : field));
}

function schoolFormValues(school: SchoolRecord, owners: AssignableOwner[]) {
  return {
    name: school.name,
    contactName: school.contactName ?? "",
    type: school.type,
    status: school.status,
    location: school.location,
    region: school.region,
    city: school.city ?? "",
    industry: school.industry ?? "",
    website: school.website ?? "",
    phone: school.phone ?? "",
    email: school.email ?? "",
    size: school.sizeLabel ?? "",
    employeeBand: school.employeeBand ?? "",
    terms: school.terms ?? "",
    learners: String(school.learnerCount),
    owner: ownerSelectValue(owners, school.ownerUserId, school.ownerName),
    lastContactAt: school.lastContactAt ?? "",
    nextFollowUpAt: school.nextFollowUpAt ?? "",
    dealsCount: String(school.dealsCount),
    openDeals: String(school.openDeals),
    touchpoints: String(school.touchpoints),
    totalValueZar: String(school.totalValueZar),
    grades: school.gradeBands.join(", "),
    currentSolutions: school.currentSolutions.join(", "),
    notes: school.notes ?? "",
  };
}

// Radix selects cannot hold an empty value, so "clear terms" uses a sentinel mapped to "" on apply.
const NO_SCHOOL_TERM = "__none__";

export function SchoolsPage() {
  const linkedSchoolId = SchoolsRoute.useSearch().school;
  const page = useSchoolsPage(linkedSchoolId);
  const owners = useAssignableOwners(page.canCreate || page.canEdit);
  const currentOwnerId = owners.find((owner) => owner.isCurrentUser)?.id ?? "";
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedSchoolIds, setSelectedSchoolIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isReassignOpen, setIsReassignOpen] = useState(false);
  const [isUpdateFieldOpen, setIsUpdateFieldOpen] = useState(false);
  const [emailSchoolIds, setEmailSchoolIds] = useState<string[]>([]);
  const bulkUpdateFields: BulkUpdateFieldDef[] = [
    ...(page.canAssign
      ? [
          {
            key: "owner",
            label: "Owner",
            type: "select" as const,
            options: page.assignableOwners.map((owner) => ({
              value: String(owner.id),
              label: owner.fullName,
            })),
          },
        ]
      : []),
    {
      key: "status",
      label: "Status",
      type: "select",
      options: SCHOOL_STATUSES.map((status) => ({ value: status, label: status })),
    },
    {
      key: "region",
      label: "Region",
      type: "text",
      placeholder: page.filters.regions.length
        ? `e.g. ${page.filters.regions.slice(0, 3).join(", ")}`
        : "e.g. Gauteng",
    },
    {
      key: "type",
      label: SCHOOL_BULK_UPDATE_LABELS.type,
      type: "select",
      options: SCHOOL_TYPES.map((type) => ({ value: type, label: type })),
    },
    {
      key: "terms",
      label: SCHOOL_BULK_UPDATE_LABELS.terms,
      type: "select",
      options: [
        { value: NO_SCHOOL_TERM, label: "No term (clear)" },
        ...SCHOOL_TERMS.map((term) => ({ value: term, label: term })),
      ],
    },
    {
      key: "city",
      label: SCHOOL_BULK_UPDATE_LABELS.city,
      type: "text",
      placeholder: "e.g. Johannesburg (leave empty to clear)",
      allowEmpty: true,
    },
    {
      key: "nextFollowUpAt",
      label: SCHOOL_BULK_UPDATE_LABELS.nextFollowUpAt,
      type: "date",
      allowEmpty: true,
    },
  ];
  const [isReassigningSchools, setIsReassigningSchools] = useState(false);
  const [isListExpanded, setIsListExpanded] = useState(false);
  const [isSchoolSheetOpen, setIsSchoolSheetOpen] = useState(false);
  // `?school=<id>` opens that school's panel, the same as clicking it in the list.
  useEffect(() => {
    if (linkedSchoolId) setIsSchoolSheetOpen(true);
  }, [linkedSchoolId]);
  const [pendingArchiveAction, setPendingArchiveAction] = useState<
    "archive" | "restore" | "linked-leads" | null
  >(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeletingSchools, setIsDeletingSchools] = useState(false);
  const isArchivedScope = page.archiveScope === "archived";
  const canSelectSchools = page.canAssign || page.canDelete || page.canEdit;
  const allSchoolsSelected =
    page.schools.length > 0 && page.schools.every((school) => selectedSchoolIds.has(school.id));

  useEffect(() => {
    setSelectionMode(false);
    setSelectedSchoolIds(new Set());
    setIsBulkDeleteOpen(false);
    setIsReassignOpen(false);
    setPendingArchiveAction(null);
  }, [
    page.archiveScope,
    page.ownerName,
    page.pageSize,
    page.query,
    page.regionsKey,
    page.status,
    page.type,
    page.viewsWorkspace.activeViewId,
  ]);

  const activeViewId = page.viewsWorkspace.activeViewId;
  const setSelectedSchool = page.setSelectedId;
  // Switching saved views closes the open school. Not on first load, so a `?school=` link (e.g.
  // opened in a new tab) keeps its school open.
  const shownViewId = useRef(activeViewId);
  useEffect(() => {
    if (shownViewId.current === activeViewId) return;
    shownViewId.current = activeViewId;
    setIsSchoolSheetOpen(false);
    setSelectedSchool(null);
  }, [activeViewId, setSelectedSchool]);

  const navigate = useNavigate({ from: "/schools" });
  function setSchoolSheetOpen(open: boolean) {
    setIsSchoolSheetOpen(open);
    // Closing clears the deep link so a refresh doesn't reopen it.
    if (!open && linkedSchoolId) void navigate({ search: {}, replace: true });
  }

  const allFilteredSchoolsSelected =
    page.selectableSchoolTotal > 0 && selectedSchoolIds.size === page.selectableSchoolTotal;

  async function confirmArchiveAction() {
    const action = pendingArchiveAction;
    const schoolIds = Array.from(selectedSchoolIds);
    if (!action || !schoolIds.length) return;
    setIsArchiving(true);
    try {
      if (action === "linked-leads") {
        const result = await page.handleArchiveLinkedLeads(schoolIds);
        toast.success(`${result.affected} linked leads archived`, {
          description: result.linked
            ? archiveSummary(result, true)
            : "The selected schools have no linked leads.",
        });
      } else {
        const archived = action === "archive";
        const result = await page.handleSetSchoolsArchived(schoolIds, archived);
        toast.success(archived ? "Schools archived" : "Schools restored", {
          description: archiveSummary(result, archived),
        });
      }
      setPendingArchiveAction(null);
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, {
        archived: action !== "restore",
        fallback: "Failed to update the selected schools.",
      });
    } finally {
      setIsArchiving(false);
    }
  }

  async function handleDetailArchive(schoolId: string, archived: boolean) {
    try {
      const result = await page.handleSetSchoolsArchived([schoolId], archived);
      toast.success(archived ? "School archived" : "School restored", {
        description: archiveSummary(result, archived),
      });
    } catch (error) {
      showArchiveErrorToast(error, { archived, fallback: "Failed to update the school." });
    }
  }

  const toggleSchoolSelection = (schoolId: string) => {
    setSelectedSchoolIds((current) => {
      const next = new Set(current);
      if (next.has(schoolId)) next.delete(schoolId);
      else next.add(schoolId);
      return next;
    });
  };

  const startSelection = () => {
    setSelectionMode(true);
    setSelectedSchoolIds(new Set());
    page.setSelectedId(null);
    setIsSchoolSheetOpen(false);
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedSchoolIds(new Set());
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <School className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Schools</h1>
              <p className="text-sm text-muted-foreground">
                Manage every school you work with - full profile, contacts, demos and pipeline.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Export
            </Button>
            {canSelectSchools && !selectionMode ? (
              <StartSelectionButton
                label="Select schools"
                onClick={startSelection}
                disabled={page.isSelectableSchoolsLoading || page.selectableSchoolTotal === 0}
              />
            ) : null}
            <ImportDataButton
              entityLabel="schools"
              expectedColumns={[...schoolImportExpectedColumns]}
              acceptedHeaders={[...schoolImportAcceptedHeaders]}
              minimumHeaderMatches={2}
              onImport={page.handleImportSchools}
            />
            {page.canCreate ? (
              <EntityFormDialog
                title="New school"
                description="Add a new school profile. Required fields are marked with *."
                triggerLabel="New school"
                successDescription="Saved to the school management backend."
                onSubmit={page.handleCreateSchool}
                initialValues={{ owner: currentOwnerId }}
                fields={schoolFormFields(owners)}
              />
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view school management records.
          </Card>
        ) : null}

        {page.canView ? (
          <SavedViewsBar
            workspace={page.viewsWorkspace}
            noun={{ singular: "school", plural: "schools" }}
            totalCount={page.savedViewTotal}
            viewCounts={page.savedViewCounts}
          />
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Total schools</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.totalSchools}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Active customers</div>
            <div className="mt-1 text-2xl font-semibold text-emerald-600">
              {page.summary.activeCustomers}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Engaged</div>
            <div className="mt-1 text-2xl font-semibold text-primary">{page.summary.engaged}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">At risk</div>
            <div className="mt-1 text-2xl font-semibold text-orange-600">{page.summary.atRisk}</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Total learners</div>
            <div className="mt-1 text-2xl font-semibold">
              {page.summary.totalLearners.toLocaleString()}
            </div>
          </Card>
        </div>

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <ArchiveScopeToggle value={page.archiveScope} onChange={page.setArchiveScope} />
          <Input
            placeholder="Search schools or main contacts..."
            value={page.query}
            onChange={(event) => page.setQuery(event.target.value)}
            className="h-9 w-60"
          />
          {/* Several regions may be ticked (e.g. every way "Vaal" was typed); a school in any matches. */}
          <MultiSearchSelect
            values={page.regions}
            onChange={page.setRegions}
            options={page.filters.regions}
            placeholder="All regions"
            searchPlaceholder="Type a region…"
            emptyText="No region matches."
            noun="regions"
            clearLabel="All regions"
            aria-label="Filter by region"
            className="w-44"
          />
          <Select value={page.type} onValueChange={page.setType}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="School type" />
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
          <Select value={page.ownerName} onValueChange={page.setOwnerName}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue placeholder="Owner" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All owners</SelectItem>
              {page.filters.owners.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SortMenu options={page.sortOptions} value={page.sort} onChange={page.setSort} className="h-9" />
        </Card>

        {selectionMode ? (
          <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
            <SelectionToolbar
              noun="school"
              selectedCount={selectedSchoolIds.size}
              selectableCount={page.selectableSchoolTotal}
              allSelected={allFilteredSchoolsSelected}
              onToggleAll={() =>
                setSelectedSchoolIds(
                  allFilteredSchoolsSelected ? new Set() : new Set(page.selectableSchoolIds),
                )
              }
              onCancel={cancelSelection}
            >
              {page.canEdit ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setPendingArchiveAction(isArchivedScope ? "restore" : "archive")}
                  disabled={selectedSchoolIds.size === 0}
                >
                  {isArchivedScope ? (
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                  {isArchivedScope ? "Restore" : "Archive"} ({selectedSchoolIds.size})
                </Button>
              ) : null}
              {page.canEdit && !isArchivedScope ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setPendingArchiveAction("linked-leads")}
                  disabled={selectedSchoolIds.size === 0}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive linked leads
                </Button>
              ) : null}
              {page.canEdit && !isArchivedScope ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsUpdateFieldOpen(true)}
                    disabled={selectedSchoolIds.size === 0}
                  >
                    <PencilLine className="h-3.5 w-3.5" />
                    Bulk update
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setEmailSchoolIds(Array.from(selectedSchoolIds))}
                    disabled={selectedSchoolIds.size === 0}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Email selected ({selectedSchoolIds.size})
                  </Button>
                </>
              ) : null}
              {page.canAssign && !isArchivedScope ? (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setIsReassignOpen(true)}
                  disabled={selectedSchoolIds.size === 0}
                >
                  <UserRoundCheck className="h-3.5 w-3.5" />
                  Reassign ({selectedSchoolIds.size})
                </Button>
              ) : null}
              {page.canDelete ? (
                <Button
                  variant="destructive"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setIsBulkDeleteOpen(true)}
                  disabled={selectedSchoolIds.size === 0}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete selected ({selectedSchoolIds.size})
                </Button>
              ) : null}
            </SelectionToolbar>
          </div>
        ) : null}

        <div
          className={
            isListExpanded ? "grid gap-4" : "grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]"
          }
        >
          <Card className="min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <div>
                <div className="text-sm font-medium">School directory</div>
                <div className="text-xs text-muted-foreground">
                  {isListExpanded ? "Full-width list view" : "Select a school to view its profile"}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => setIsListExpanded((current) => !current)}
                aria-label={isListExpanded ? "Restore school details pane" : "Expand school list"}
                title={isListExpanded ? "Restore school details pane" : "Expand school list"}
              >
                {isListExpanded ? (
                  <PanelRightOpen className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
                {isListExpanded ? "Show details" : "Expand list"}
              </Button>
            </div>
            <div className="overflow-x-auto">
              <Table className="min-w-max">
                <TableHeader>
                  <TableRow>
                    {selectionMode ? (
                      <TableHead className="w-12">
                        <Checkbox
                          checked={
                            allSchoolsSelected
                              ? true
                              : selectedSchoolIds.size > 0
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={(checked) => {
                            setSelectedSchoolIds(
                              checked
                                ? new Set(page.schools.map((school) => school.id))
                                : new Set(),
                            );
                          }}
                          aria-label="Select all schools on this page"
                        />
                      </TableHead>
                    ) : null}
                    <TableHead>School</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Deals</TableHead>
                    <TableHead>Open Deals</TableHead>
                    <TableHead>Touchpoints</TableHead>
                    <TableHead>Last Contact</TableHead>
                    <TableHead>Total Value</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Industry</TableHead>
                    <TableHead>City</TableHead>
                    <TableHead>Website</TableHead>
                    <TableHead>Company Size</TableHead>
                    <TableHead className="w-10"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.schools.map((school) => (
                    <TableRow
                      key={school.id}
                      className={`cursor-pointer transition-colors ${
                        selectedSchoolIds.has(school.id)
                          ? "bg-primary/10 hover:bg-primary/15"
                          : page.selectedId === school.id
                            ? "bg-primary/5"
                            : ""
                      }`}
                      onClick={() => {
                        if (selectionMode) {
                          toggleSchoolSelection(school.id);
                          return;
                        }
                        page.setSelectedId(school.id);
                        setIsSchoolSheetOpen(true);
                      }}
                    >
                      {selectionMode ? (
                        <TableCell onClick={(event) => event.stopPropagation()}>
                          <Checkbox
                            checked={selectedSchoolIds.has(school.id)}
                            onCheckedChange={() => toggleSchoolSelection(school.id)}
                            aria-label={`Select ${school.name}`}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        <div className="font-medium">
                          <RecordLink
                            kind="school"
                            id={school.id}
                            onOpen={() => {
                              if (selectionMode) {
                                toggleSchoolSelection(school.id);
                                return;
                              }
                              page.setSelectedId(school.id);
                              setIsSchoolSheetOpen(true);
                            }}
                          >
                            {school.name}
                          </RecordLink>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {school.location}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {formatOptional(school.contactName)}
                      </TableCell>
                      <TableCell className="text-sm">{school.dealsCount}</TableCell>
                      <TableCell className="text-sm">{school.openDeals}</TableCell>
                      <TableCell className="text-sm">{school.touchpoints}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDateLabel(school.lastContactAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold">
                        {formatCurrency(school.totalValueZar)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="h-6 w-6">
                            <AvatarFallback className="bg-primary text-[10px] text-primary-foreground">
                              {getInitials(school.ownerName)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-sm">{school.ownerName}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{formatOptional(school.industry)}</TableCell>
                      <TableCell className="text-sm">{formatOptional(school.city)}</TableCell>
                      <TableCell className="max-w-48 truncate text-sm">
                        {formatOptional(school.website)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {formatOptional(school.employeeBand)}
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" className="h-7 w-7">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!page.schools.length ? (
                    <TableRow>
                      <TableCell
                        colSpan={selectionMode ? 14 : 13}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {page.canView
                          ? "No schools match the current filters."
                          : "School data is unavailable."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
              <span className="text-sm text-muted-foreground">
                {page.totalCount > 0
                  ? `Showing ${page.pageStart}-${page.pageEnd} of ${page.totalCount} schools`
                  : "No schools to display"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Schools per page</span>
                <Select
                  value={String(page.pageSize)}
                  onValueChange={(value) => page.changePageSize(parseSchoolPageSize(value))}
                >
                  <SelectTrigger className="h-9 w-20" aria-label="Schools per page">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {page.pageSizeOptions.map((option) => (
                      <SelectItem key={option} value={String(option)}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  onClick={page.goToPreviousPage}
                  disabled={!page.canGoPrevious}
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Previous
                </Button>
                <span className="min-w-16 text-center text-sm text-muted-foreground">
                  Page {page.pageNumber}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  onClick={page.goToNextPage}
                  disabled={!page.canGoNext}
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </Card>

          {!isListExpanded ? (
            <Card className="h-fit max-h-[calc(100vh-2rem)] overflow-y-auto p-5 lg:sticky lg:top-4">
              {page.selectedId ? (
                <SchoolDetail
                  detail={page.schoolDetail}
                  owners={owners}
                  canEdit={page.canEdit}
                  onSetArchived={handleDetailArchive}
                  onUpdate={page.handleUpdateSchool}
                />
              ) : (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  <School className="mx-auto mb-3 h-8 w-8 opacity-40" />
                  Select a school to see its full profile, contacts, demos and decision process.
                </div>
              )}
            </Card>
          ) : null}
        </div>

        <SchoolEngagementSheet
          detail={page.schoolDetail}
          open={isSchoolSheetOpen && Boolean(page.selectedId)}
          onOpenChange={setSchoolSheetOpen}
        />

        <BulkFieldUpdateDialog
          open={isUpdateFieldOpen}
          onOpenChange={setIsUpdateFieldOpen}
          fields={bulkUpdateFields}
          selectedCount={selectedSchoolIds.size}
          noun={{ singular: "school", plural: "schools" }}
          onApply={async (updates) => {
            try {
              const result = await page.handleBulkUpdateSchoolFields(
                Array.from(selectedSchoolIds),
                updates.map((update) =>
                  update.field === "terms" && update.value === NO_SCHOOL_TERM ? { ...update, value: "" } : update,
                ),
              );
              toast.success("Schools updated", { description: bulkUpdateSummary(result) });
            } catch (error) {
              toast.error("Update failed", {
                description: readableErrorMessage(error, "Failed to update the selected schools."),
              });
              throw error;
            }
          }}
        />

        <RecordBulkEmailDialog
          module="schools"
          ids={emailSchoolIds}
          noun="school"
          open={emailSchoolIds.length > 0}
          onOpenChange={(open) => {
            if (!open) setEmailSchoolIds([]);
          }}
        />

        <SchoolReassignmentDialog
          open={isReassignOpen}
          selectedCount={selectedSchoolIds.size}
          owners={page.assignableOwners.map((owner) => ({ ...owner, id: String(owner.id) }))}
          isLoading={page.isAssignableOwnersLoading}
          isSubmitting={isReassigningSchools}
          onOpenChange={setIsReassignOpen}
          onConfirm={async (owner) => {
            try {
              setIsReassigningSchools(true);
              const result = await page.handleReassignSchools(
                Array.from(selectedSchoolIds),
                owner.id,
              );
              toast.success(`${result.reassigned} schools reassigned to ${owner.fullName}`, {
                description:
                  result.unchanged > 0
                    ? `${result.unchanged} selected schools were already assigned to this owner.`
                    : "School ownership was updated successfully.",
              });
              setIsReassignOpen(false);
              cancelSelection();
            } catch (error) {
              toast.error("School reassignment failed", {
                description: normalizeError(error, "Failed to reassign the selected schools.")
                  .message,
              });
            } finally {
              setIsReassigningSchools(false);
            }
          }}
        />

        <BulkConfirmDialog
          open={pendingArchiveAction !== null}
          onOpenChange={(open) => {
            if (!open) setPendingArchiveAction(null);
          }}
          busy={isArchiving}
          busyLabel="Updating..."
          confirmDisabled={selectedSchoolIds.size === 0}
          title={
            pendingArchiveAction === "linked-leads"
              ? `Archive leads linked to ${selectedSchoolIds.size} schools?`
              : pendingArchiveAction === "restore"
                ? `Restore ${selectedSchoolIds.size} selected schools?`
                : `Archive ${selectedSchoolIds.size} selected schools?`
          }
          description={
            pendingArchiveAction === "linked-leads"
              ? "This archives ALL leads linked to the selected schools. Leads you do not own are skipped unless you are a sales manager or administrator. The schools themselves are not archived."
              : pendingArchiveAction === "restore"
                ? "Restored schools return to the active list, school options, and search."
                : "Archived schools keep their status and history but are hidden from the active list, school options, and search until restored. You can only archive schools you own unless you are a sales manager or administrator."
          }
          confirmLabel={
            pendingArchiveAction === "restore"
              ? "Restore schools"
              : pendingArchiveAction === "linked-leads"
                ? "Archive linked leads"
                : "Archive schools"
          }
          onConfirm={confirmArchiveAction}
        />

        <BulkConfirmDialog
          open={isBulkDeleteOpen}
          onOpenChange={setIsBulkDeleteOpen}
          destructive
          busy={isDeletingSchools}
          busyLabel="Deleting..."
          title={`Delete ${selectedSchoolIds.size} selected schools?`}
          description="This removes the selected school records, their school-only contacts, demos, and decision-process records. Sales records linked to those schools will be kept and unlinked."
          confirmLabel="Delete schools"
          onConfirm={async () => {
            setIsDeletingSchools(true);
            try {
              const result = await page.handleDeleteSchools(Array.from(selectedSchoolIds));
              toast.success(`${result.deleted} schools deleted`, {
                description: `${result.deletedContacts} contacts and ${result.deletedDemos} demos removed.`,
              });
              setIsBulkDeleteOpen(false);
              cancelSelection();
            } catch (error) {
              toast.error("Bulk delete failed", {
                description: normalizeError(error, "Failed to delete the selected schools.").message,
              });
            } finally {
              setIsDeletingSchools(false);
            }
          }}
        />
      </div>
    </AppShell>
  );
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof Error && error.message) {
    return error;
  }

  return new Error(fallbackMessage);
}

function SchoolDetail({
  detail,
  owners,
  canEdit,
  onSetArchived,
  onUpdate,
}: {
  detail: ReturnType<typeof useSchoolsPage>["schoolDetail"];
  owners: AssignableOwner[];
  canEdit: boolean;
  onSetArchived: (schoolId: string, archived: boolean) => Promise<void>;
  onUpdate: (schoolId: string, values: Record<string, string>) => Promise<void>;
}) {
  if (!detail) {
    return <div className="py-8 text-sm text-muted-foreground">Loading school profile...</div>;
  }

  const { school, contacts, demos, deals, decisionProcess } = detail;
  const decisionMakers = contacts.filter(
    (contact) =>
      contact.decisionRole === "Final decision maker" ||
      contact.decisionRole === "Finance approver",
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold">{school.name}</h3>
          <div className="flex shrink-0 items-center gap-1">
            {school.archivedAt ? <Badge variant="outline">Archived</Badge> : null}
            <Badge className={statusColor(school.status)}>{school.status}</Badge>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {school.type} - {formatOptional(school.sizeLabel)}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric label="Deals" value={school.dealsCount.toLocaleString()} />
        <Metric label="Open deals" value={school.openDeals.toLocaleString()} />
        <Metric label="Touchpoints" value={school.touchpoints.toLocaleString()} />
        <Metric label="Total value" value={formatCurrency(school.totalValueZar)} />
      </div>

      <DetailSection title="School profile">
        <DetailField label="School type" value={school.type} />
        <DetailField label="Industry" value={school.industry} />
        <DetailField
          label="Location"
          value={school.location}
          icon={<MapPin className="h-3.5 w-3.5" />}
        />
        <DetailField label="City" value={school.city} />
        <DetailField label="Region / province" value={school.region} />
        <DetailField label="School size" value={school.sizeLabel} />
        <DetailField label="Company size" value={school.employeeBand} />
        <DetailField label="Terms" value={school.terms} />
        <DetailField
          label="Learners"
          value={school.learnerCount.toLocaleString()}
          icon={<UsersIcon className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <DetailSection title="Contact and ownership">
        <DetailField label="Primary contact" value={school.contactName} />
        <DetailField label="Owner" value={school.ownerName} />
        <DetailField label="Phone" value={school.phone} icon={<Phone className="h-3.5 w-3.5" />} />
        <DetailField label="Email" value={school.email} icon={<Mail className="h-3.5 w-3.5" />} />
        <DetailField
          label="Website"
          value={school.website}
          icon={<Globe className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <DetailSection title="Activity">
        <DetailField
          label="Last contact"
          value={formatDateLabel(school.lastContactAt)}
          icon={<CalIcon className="h-3.5 w-3.5" />}
        />
        <DetailField
          label="Next follow-up"
          value={formatDateLabel(school.nextFollowUpAt)}
          icon={<CalIcon className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">Grades offered</div>
        <div className="flex flex-wrap gap-1.5">
          {school.gradeBands.length ? (
            school.gradeBands.map((gradeBand) => (
              <Badge key={gradeBand} variant="outline" className="text-xs">
                {gradeBand}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">None recorded</span>
          )}
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">Current solutions</div>
        <div className="flex flex-wrap gap-1.5">
          {school.currentSolutions.length ? (
            school.currentSolutions.map((solution) => (
              <Badge key={solution} variant="secondary" className="text-xs">
                {solution}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-muted-foreground">None recorded</span>
          )}
        </div>
      </div>

      <Tabs defaultValue="contacts">
        <TabsList className="grid h-8 grid-cols-4">
          <TabsTrigger value="contacts" className="text-xs">
            Contacts
          </TabsTrigger>
          <TabsTrigger value="demos" className="text-xs">
            Demos
          </TabsTrigger>
          <TabsTrigger value="deals" className="text-xs">
            Deals
          </TabsTrigger>
          <TabsTrigger value="process" className="text-xs">
            Process
          </TabsTrigger>
        </TabsList>
        <div className="pt-3">
          <TabsContent value="contacts">
            <div className="space-y-1.5">
              {contacts.map((contact) => (
                <div
                  key={contact.id}
                  className="flex items-center gap-2 border-b py-1.5 text-sm last:border-0"
                >
                  <Avatar className="h-7 w-7">
                    <AvatarFallback className="bg-primary/10 text-[10px] text-primary">
                      {getInitials(contact.fullName)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {contact.fullName}
                      {contact.isPrimaryForSchool ? (
                        <Badge variant="outline" className="ml-1 py-0 text-[10px]">
                          Primary
                        </Badge>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted-foreground">{contact.position}</div>
                  </div>
                  <Badge variant="secondary" className="text-[10px]">
                    {contact.decisionRole ?? "Stakeholder"}
                  </Badge>
                </div>
              ))}
              {!contacts.length ? (
                <div className="text-xs text-muted-foreground">No contacts yet.</div>
              ) : null}
            </div>
            {decisionMakers.length > 0 ? (
              <div className="mt-3 rounded-md bg-primary/5 p-2.5 text-xs">
                <span className="font-medium">Decision makers: </span>
                {decisionMakers.map((contact) => contact.fullName).join(", ")}
              </div>
            ) : null}
          </TabsContent>
          <TabsContent value="demos">
            <div className="space-y-1.5">
              {demos.map((demo) => (
                <div
                  key={demo.id}
                  className="flex items-center justify-between border-b py-1.5 text-sm last:border-0"
                >
                  <div>
                    <div className="font-medium">{demo.productLabel}</div>
                    <div className="text-xs text-muted-foreground">
                      {demo.scheduledDate} {demo.scheduledTime} - {demo.type}
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px]">
                    {demo.status}
                  </Badge>
                </div>
              ))}
              {!demos.length ? (
                <div className="text-xs text-muted-foreground">No demos linked.</div>
              ) : null}
            </div>
          </TabsContent>
          <TabsContent value="deals">
            <div className="space-y-1.5">
              {deals.map((deal) => (
                <div
                  key={deal.id}
                  className="flex items-center justify-between border-b py-1.5 text-sm last:border-0"
                >
                  <div>
                    <div className="truncate font-medium">{deal.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {deal.stage} - {deal.probability}%
                    </div>
                  </div>
                  <span className="text-sm font-medium">R {(deal.value / 1000).toFixed(0)}k</span>
                </div>
              ))}
              {!deals.length ? (
                <div className="text-xs text-muted-foreground">No deals linked yet.</div>
              ) : null}
            </div>
          </TabsContent>
          <TabsContent value="process">
            {decisionProcess ? (
              <div className="space-y-2 text-sm">
                <Row label="Initiates need" value={decisionProcess.initiator} />
                <Row label="Evaluates" value={decisionProcess.evaluator} />
                <Row label="Controls budget" value={decisionProcess.budgetOwner} />
                <Row label="Signs off" value={decisionProcess.signOff} />
                <Row label="Key influencer" value={decisionProcess.influencer} />
                <Row
                  label="Expected decision"
                  value={formatDateLabel(decisionProcess.expectedDecisionAt)}
                />
                <div className="border-t pt-2">
                  <div className="mb-1 text-xs text-muted-foreground">Procurement process</div>
                  <div className="text-sm">{decisionProcess.process}</div>
                </div>
                <div className="pt-1">
                  <div className="mb-1 text-xs text-muted-foreground">Risks / blockers</div>
                  <div className="text-sm text-orange-700">
                    {formatOptional(decisionProcess.risks)}
                  </div>
                </div>
                <Link
                  to="/organogram"
                  className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  Open organogram <ChevronRight className="h-3 w-3" />
                </Link>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">No process recorded.</div>
            )}
          </TabsContent>
        </div>
      </Tabs>

      <div className="border-t pt-2">
        <div className="mb-1 text-xs font-medium text-muted-foreground">Notes</div>
        <p className="text-sm">{formatOptional(school.notes)}</p>
      </div>

      {canEdit ? (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {school.archivedAt ? null : (
          <EntityFormDialog
            title="Edit school"
            description="Update the school profile and migrated account information."
            triggerLabel="Edit school"
            triggerIcon={<Pencil className="h-3.5 w-3.5" />}
            successTitle="School updated"
            successDescription="The school and account information was saved."
            initialValues={schoolFormValues(school, owners)}
            fields={schoolFormFields(owners, school.ownerName)}
            onSubmit={(values) => onUpdate(school.id, values)}
          />
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void onSetArchived(school.id, !school.archivedAt)}
          >
            {school.archivedAt ? (
              <ArchiveRestore className="h-3.5 w-3.5" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            {school.archivedAt ? "Restore school" : "Archive school"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-secondary/20 p-2.5">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-semibold">{value}</div>
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</div>
    </div>
  );
}

function DetailField({
  label,
  value,
  icon,
}: {
  label: string;
  value: string | null | undefined;
  icon?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[11px] text-muted-foreground">{label}</div>
      <div className="flex min-w-0 items-start gap-1.5 text-sm">
        {icon ? <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span> : null}
        <span className="min-w-0 break-words">{formatOptional(value)}</span>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{value}</span>
    </div>
  );
}
