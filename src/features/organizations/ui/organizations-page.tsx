import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Route as OrganizationsRoute } from "@/routes/organizations";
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
  Building2,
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
import { ORGANIZATION_STATUSES, ORGANIZATION_TERMS, ORGANIZATION_TYPES } from "@/features/organizations/domain/organization";
import type { Organization as OrganizationRecord } from "@/features/organizations/domain/organization";
import {
  organizationImportAcceptedHeaders,
  organizationImportExpectedColumns,
} from "@/features/organizations/application/organization-spreadsheet";
import { parseOrganizationPageSize } from "@/features/organizations/application/organization-pagination";
import { formatCurrency } from "@/core/utils/money";
import { useOrganizationsPage } from "./use-organizations-page";
import { OrganizationEngagementSheet } from "./organization-engagement-sheet";
import { OrganizationReassignmentDialog } from "./organization-reassignment-dialog";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { bulkUpdateSummary } from "../../../../convex/bulkUpdate.lib";
import { ORGANIZATION_BULK_UPDATE_LABELS } from "../../../../convex/organizationBulkUpdate.lib";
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

const baseOrganizationFormFields: FieldDef[] = [
  { name: "name", label: "Organization name", required: true, placeholder: "e.g. Greenwood High Organization" },
  { name: "contactName", label: "Primary contact", placeholder: "Contact name" },
  { name: "type", label: "Organization type", type: "select", required: true, options: ORGANIZATION_TYPES },
  { name: "status", label: "Status", type: "select", options: ORGANIZATION_STATUSES },
  { name: "terms", label: "Terms", type: "select", options: ORGANIZATION_TERMS },
  { name: "location", label: "Location", placeholder: "Suburb, City", required: true },
  { name: "region", label: "Region / Province", placeholder: "e.g. Gauteng", required: true },
  { name: "city", label: "Account city", placeholder: "Johannesburg" },
  { name: "industry", label: "Industry", placeholder: "Education" },
  { name: "website", label: "Website", type: "url", placeholder: "organizationname.co.za" },
  { name: "phone", label: "Main phone", type: "tel", placeholder: "+27 ..." },
  { name: "email", label: "Main email", type: "email", placeholder: "info@organization.co.za" },
  { name: "size", label: "Organization size", placeholder: "e.g. Large (1200+ learners)" },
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
    placeholder: "Anything important about this organization",
  },
];

// Owner is chosen from CRM users; a legacy (non-user) owner stays visible but cannot be typed.
function organizationFormFields(owners: AssignableOwner[], legacyOwnerName?: string): FieldDef[] {
  const options = ownerSelectOptions(owners, legacyOwnerName);
  return baseOrganizationFormFields.map((field) => (field.name === "owner" ? { ...field, options } : field));
}

function organizationFormValues(organization: OrganizationRecord, owners: AssignableOwner[]) {
  return {
    name: organization.name,
    contactName: organization.contactName ?? "",
    type: organization.type,
    status: organization.status,
    location: organization.location,
    region: organization.region,
    city: organization.city ?? "",
    industry: organization.industry ?? "",
    website: organization.website ?? "",
    phone: organization.phone ?? "",
    email: organization.email ?? "",
    size: organization.sizeLabel ?? "",
    employeeBand: organization.employeeBand ?? "",
    terms: organization.terms ?? "",
    learners: String(organization.learnerCount),
    owner: ownerSelectValue(owners, organization.ownerUserId, organization.ownerName),
    lastContactAt: organization.lastContactAt ?? "",
    nextFollowUpAt: organization.nextFollowUpAt ?? "",
    dealsCount: String(organization.dealsCount),
    openDeals: String(organization.openDeals),
    touchpoints: String(organization.touchpoints),
    totalValueZar: String(organization.totalValueZar),
    grades: organization.gradeBands.join(", "),
    currentSolutions: organization.currentSolutions.join(", "),
    notes: organization.notes ?? "",
  };
}

// Radix selects cannot hold an empty value, so "clear terms" uses a sentinel mapped to "" on apply.
const NO_ORGANIZATION_TERM = "__none__";

export function OrganizationsPage() {
  const linkedOrganizationId = OrganizationsRoute.useSearch().organization;
  const page = useOrganizationsPage(linkedOrganizationId);
  const owners = useAssignableOwners(page.canCreate || page.canEdit);
  const currentOwnerId = owners.find((owner) => owner.isCurrentUser)?.id ?? "";
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedOrganizationIds, setSelectedOrganizationIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isReassignOpen, setIsReassignOpen] = useState(false);
  const [isUpdateFieldOpen, setIsUpdateFieldOpen] = useState(false);
  const [emailOrganizationIds, setEmailOrganizationIds] = useState<string[]>([]);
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
      options: ORGANIZATION_STATUSES.map((status) => ({ value: status, label: status })),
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
      label: ORGANIZATION_BULK_UPDATE_LABELS.type,
      type: "select",
      options: ORGANIZATION_TYPES.map((type) => ({ value: type, label: type })),
    },
    {
      key: "terms",
      label: ORGANIZATION_BULK_UPDATE_LABELS.terms,
      type: "select",
      options: [
        { value: NO_ORGANIZATION_TERM, label: "No term (clear)" },
        ...ORGANIZATION_TERMS.map((term) => ({ value: term, label: term })),
      ],
    },
    {
      key: "city",
      label: ORGANIZATION_BULK_UPDATE_LABELS.city,
      type: "text",
      placeholder: "e.g. Johannesburg (leave empty to clear)",
      allowEmpty: true,
    },
    {
      key: "nextFollowUpAt",
      label: ORGANIZATION_BULK_UPDATE_LABELS.nextFollowUpAt,
      type: "date",
      allowEmpty: true,
    },
  ];
  const [isReassigningOrganizations, setIsReassigningOrganizations] = useState(false);
  const [isListExpanded, setIsListExpanded] = useState(false);
  const [isOrganizationSheetOpen, setIsOrganizationSheetOpen] = useState(false);
  // `?organization=<id>` opens that organization's panel, the same as clicking it in the list.
  useEffect(() => {
    if (linkedOrganizationId) setIsOrganizationSheetOpen(true);
  }, [linkedOrganizationId]);
  const [pendingArchiveAction, setPendingArchiveAction] = useState<
    "archive" | "restore" | "linked-leads" | null
  >(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeletingOrganizations, setIsDeletingOrganizations] = useState(false);
  const isArchivedScope = page.archiveScope === "archived";
  const canSelectOrganizations = page.canAssign || page.canDelete || page.canEdit;
  const allOrganizationsSelected =
    page.organizations.length > 0 && page.organizations.every((organization) => selectedOrganizationIds.has(organization.id));

  useEffect(() => {
    setSelectionMode(false);
    setSelectedOrganizationIds(new Set());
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
  const setSelectedOrganization = page.setSelectedId;
  // Switching saved views closes the open organization. Not on first load, so a `?organization=` link (e.g.
  // opened in a new tab) keeps its organization open.
  const shownViewId = useRef(activeViewId);
  useEffect(() => {
    if (shownViewId.current === activeViewId) return;
    shownViewId.current = activeViewId;
    setIsOrganizationSheetOpen(false);
    setSelectedOrganization(null);
  }, [activeViewId, setSelectedOrganization]);

  const navigate = useNavigate({ from: "/organizations" });
  function setOrganizationSheetOpen(open: boolean) {
    setIsOrganizationSheetOpen(open);
    // Closing clears the deep link so a refresh doesn't reopen it.
    if (!open && linkedOrganizationId) void navigate({ search: {}, replace: true });
  }

  const allFilteredOrganizationsSelected =
    page.selectableOrganizationTotal > 0 && selectedOrganizationIds.size === page.selectableOrganizationTotal;

  async function confirmArchiveAction() {
    const action = pendingArchiveAction;
    const organizationIds = Array.from(selectedOrganizationIds);
    if (!action || !organizationIds.length) return;
    setIsArchiving(true);
    try {
      if (action === "linked-leads") {
        const result = await page.handleArchiveLinkedLeads(organizationIds);
        toast.success(`${result.affected} linked leads archived`, {
          description: result.linked
            ? archiveSummary(result, true)
            : "The selected organizations have no linked leads.",
        });
      } else {
        const archived = action === "archive";
        const result = await page.handleSetOrganizationsArchived(organizationIds, archived);
        toast.success(archived ? "Organizations archived" : "Organizations restored", {
          description: archiveSummary(result, archived),
        });
      }
      setPendingArchiveAction(null);
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, {
        archived: action !== "restore",
        fallback: "Failed to update the selected organizations.",
      });
    } finally {
      setIsArchiving(false);
    }
  }

  async function handleDetailArchive(organizationId: string, archived: boolean) {
    try {
      const result = await page.handleSetOrganizationsArchived([organizationId], archived);
      toast.success(archived ? "Organization archived" : "Organization restored", {
        description: archiveSummary(result, archived),
      });
    } catch (error) {
      showArchiveErrorToast(error, { archived, fallback: "Failed to update the organization." });
    }
  }

  const toggleOrganizationSelection = (organizationId: string) => {
    setSelectedOrganizationIds((current) => {
      const next = new Set(current);
      if (next.has(organizationId)) next.delete(organizationId);
      else next.add(organizationId);
      return next;
    });
  };

  const startSelection = () => {
    setSelectionMode(true);
    setSelectedOrganizationIds(new Set());
    page.setSelectedId(null);
    setIsOrganizationSheetOpen(false);
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedOrganizationIds(new Set());
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Organizations</h1>
              <p className="text-sm text-muted-foreground">
                Manage every organization you work with - full profile, contacts, demos and pipeline.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Export
            </Button>
            {canSelectOrganizations && !selectionMode ? (
              <StartSelectionButton
                label="Select organizations"
                onClick={startSelection}
                disabled={page.isSelectableOrganizationsLoading || page.selectableOrganizationTotal === 0}
              />
            ) : null}
            <ImportDataButton
              entityLabel="organizations"
              expectedColumns={[...organizationImportExpectedColumns]}
              acceptedHeaders={[...organizationImportAcceptedHeaders]}
              minimumHeaderMatches={2}
              onImport={page.handleImportOrganizations}
            />
            {page.canCreate ? (
              <EntityFormDialog
                title="New organization"
                description="Add a new organization profile. Required fields are marked with *."
                triggerLabel="New organization"
                successDescription="Saved to the organization management backend."
                onSubmit={page.handleCreateOrganization}
                initialValues={{ owner: currentOwnerId }}
                fields={organizationFormFields(owners)}
              />
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view organization management records.
          </Card>
        ) : null}

        {page.canView ? (
          <SavedViewsBar
            workspace={page.viewsWorkspace}
            noun={{ singular: "organization", plural: "organizations" }}
            totalCount={page.savedViewTotal}
            viewCounts={page.savedViewCounts}
          />
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Total organizations</div>
            <div className="mt-1 text-2xl font-semibold">{page.summary.totalOrganizations}</div>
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
            placeholder="Search organizations or main contacts..."
            value={page.query}
            onChange={(event) => page.setQuery(event.target.value)}
            className="h-9 w-60"
          />
          {/* Several regions may be ticked (e.g. every way "Vaal" was typed); an organization in any matches. */}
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
              <SelectValue placeholder="Organization type" />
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
              noun="organization"
              selectedCount={selectedOrganizationIds.size}
              selectableCount={page.selectableOrganizationTotal}
              allSelected={allFilteredOrganizationsSelected}
              onToggleAll={() =>
                setSelectedOrganizationIds(
                  allFilteredOrganizationsSelected ? new Set() : new Set(page.selectableOrganizationIds),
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
                  disabled={selectedOrganizationIds.size === 0}
                >
                  {isArchivedScope ? (
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                  {isArchivedScope ? "Restore" : "Archive"} ({selectedOrganizationIds.size})
                </Button>
              ) : null}
              {page.canEdit && !isArchivedScope ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setPendingArchiveAction("linked-leads")}
                  disabled={selectedOrganizationIds.size === 0}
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
                    disabled={selectedOrganizationIds.size === 0}
                  >
                    <PencilLine className="h-3.5 w-3.5" />
                    Bulk update
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setEmailOrganizationIds(Array.from(selectedOrganizationIds))}
                    disabled={selectedOrganizationIds.size === 0}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Email selected ({selectedOrganizationIds.size})
                  </Button>
                </>
              ) : null}
              {page.canAssign && !isArchivedScope ? (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setIsReassignOpen(true)}
                  disabled={selectedOrganizationIds.size === 0}
                >
                  <UserRoundCheck className="h-3.5 w-3.5" />
                  Reassign ({selectedOrganizationIds.size})
                </Button>
              ) : null}
              {page.canDelete ? (
                <Button
                  variant="destructive"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setIsBulkDeleteOpen(true)}
                  disabled={selectedOrganizationIds.size === 0}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete selected ({selectedOrganizationIds.size})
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
                <div className="text-sm font-medium">Organization directory</div>
                <div className="text-xs text-muted-foreground">
                  {isListExpanded ? "Full-width list view" : "Select an organization to view its profile"}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5"
                onClick={() => setIsListExpanded((current) => !current)}
                aria-label={isListExpanded ? "Restore organization details pane" : "Expand organization list"}
                title={isListExpanded ? "Restore organization details pane" : "Expand organization list"}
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
                            allOrganizationsSelected
                              ? true
                              : selectedOrganizationIds.size > 0
                                ? "indeterminate"
                                : false
                          }
                          onCheckedChange={(checked) => {
                            setSelectedOrganizationIds(
                              checked
                                ? new Set(page.organizations.map((organization) => organization.id))
                                : new Set(),
                            );
                          }}
                          aria-label="Select all organizations on this page"
                        />
                      </TableHead>
                    ) : null}
                    <TableHead>Organization</TableHead>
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
                  {page.organizations.map((organization) => (
                    <TableRow
                      key={organization.id}
                      className={`cursor-pointer transition-colors ${
                        selectedOrganizationIds.has(organization.id)
                          ? "bg-primary/10 hover:bg-primary/15"
                          : page.selectedId === organization.id
                            ? "bg-primary/5"
                            : ""
                      }`}
                      onClick={() => {
                        if (selectionMode) {
                          toggleOrganizationSelection(organization.id);
                          return;
                        }
                        page.setSelectedId(organization.id);
                        setIsOrganizationSheetOpen(true);
                      }}
                    >
                      {selectionMode ? (
                        <TableCell onClick={(event) => event.stopPropagation()}>
                          <Checkbox
                            checked={selectedOrganizationIds.has(organization.id)}
                            onCheckedChange={() => toggleOrganizationSelection(organization.id)}
                            aria-label={`Select ${organization.name}`}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        <div className="font-medium">
                          <RecordLink
                            kind="organization"
                            id={organization.id}
                            onOpen={() => {
                              if (selectionMode) {
                                toggleOrganizationSelection(organization.id);
                                return;
                              }
                              page.setSelectedId(organization.id);
                              setIsOrganizationSheetOpen(true);
                            }}
                          >
                            {organization.name}
                          </RecordLink>
                        </div>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          {organization.location}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {formatOptional(organization.contactName)}
                      </TableCell>
                      <TableCell className="text-sm">{organization.dealsCount}</TableCell>
                      <TableCell className="text-sm">{organization.openDeals}</TableCell>
                      <TableCell className="text-sm">{organization.touchpoints}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDateLabel(organization.lastContactAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold">
                        {formatCurrency(organization.totalValueZar)}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="h-6 w-6">
                            <AvatarFallback className="bg-primary text-[10px] text-primary-foreground">
                              {getInitials(organization.ownerName)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-sm">{organization.ownerName}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{formatOptional(organization.industry)}</TableCell>
                      <TableCell className="text-sm">{formatOptional(organization.city)}</TableCell>
                      <TableCell className="max-w-48 truncate text-sm">
                        {formatOptional(organization.website)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {formatOptional(organization.employeeBand)}
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" className="h-7 w-7">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!page.organizations.length ? (
                    <TableRow>
                      <TableCell
                        colSpan={selectionMode ? 14 : 13}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {page.canView
                          ? "No organizations match the current filters."
                          : "Organization data is unavailable."}
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
              <span className="text-sm text-muted-foreground">
                {page.totalCount > 0
                  ? `Showing ${page.pageStart}-${page.pageEnd} of ${page.totalCount} organizations`
                  : "No organizations to display"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Organizations per page</span>
                <Select
                  value={String(page.pageSize)}
                  onValueChange={(value) => page.changePageSize(parseOrganizationPageSize(value))}
                >
                  <SelectTrigger className="h-9 w-20" aria-label="Organizations per page">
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
                <OrganizationDetail
                  detail={page.organizationDetail}
                  owners={owners}
                  canEdit={page.canEdit}
                  onSetArchived={handleDetailArchive}
                  onUpdate={page.handleUpdateOrganization}
                />
              ) : (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  <Building2 className="mx-auto mb-3 h-8 w-8 opacity-40" />
                  Select an organization to see its full profile, contacts, demos and decision process.
                </div>
              )}
            </Card>
          ) : null}
        </div>

        <OrganizationEngagementSheet
          detail={page.organizationDetail}
          open={isOrganizationSheetOpen && Boolean(page.selectedId)}
          onOpenChange={setOrganizationSheetOpen}
        />

        <BulkFieldUpdateDialog
          open={isUpdateFieldOpen}
          onOpenChange={setIsUpdateFieldOpen}
          fields={bulkUpdateFields}
          selectedCount={selectedOrganizationIds.size}
          noun={{ singular: "organization", plural: "organizations" }}
          onApply={async (updates) => {
            try {
              const result = await page.handleBulkUpdateOrganizationFields(
                Array.from(selectedOrganizationIds),
                updates.map((update) =>
                  update.field === "terms" && update.value === NO_ORGANIZATION_TERM ? { ...update, value: "" } : update,
                ),
              );
              toast.success("Organizations updated", { description: bulkUpdateSummary(result) });
            } catch (error) {
              toast.error("Update failed", {
                description: readableErrorMessage(error, "Failed to update the selected organizations."),
              });
              throw error;
            }
          }}
        />

        <RecordBulkEmailDialog
          module="organizations"
          ids={emailOrganizationIds}
          noun="organization"
          open={emailOrganizationIds.length > 0}
          onOpenChange={(open) => {
            if (!open) setEmailOrganizationIds([]);
          }}
        />

        <OrganizationReassignmentDialog
          open={isReassignOpen}
          selectedCount={selectedOrganizationIds.size}
          owners={page.assignableOwners.map((owner) => ({ ...owner, id: String(owner.id) }))}
          isLoading={page.isAssignableOwnersLoading}
          isSubmitting={isReassigningOrganizations}
          onOpenChange={setIsReassignOpen}
          onConfirm={async (owner) => {
            try {
              setIsReassigningOrganizations(true);
              const result = await page.handleReassignOrganizations(
                Array.from(selectedOrganizationIds),
                owner.id,
              );
              toast.success(`${result.reassigned} organizations reassigned to ${owner.fullName}`, {
                description:
                  result.unchanged > 0
                    ? `${result.unchanged} selected organizations were already assigned to this owner.`
                    : "Organization ownership was updated successfully.",
              });
              setIsReassignOpen(false);
              cancelSelection();
            } catch (error) {
              toast.error("Organization reassignment failed", {
                description: normalizeError(error, "Failed to reassign the selected organizations.")
                  .message,
              });
            } finally {
              setIsReassigningOrganizations(false);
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
          confirmDisabled={selectedOrganizationIds.size === 0}
          title={
            pendingArchiveAction === "linked-leads"
              ? `Archive leads linked to ${selectedOrganizationIds.size} organizations?`
              : pendingArchiveAction === "restore"
                ? `Restore ${selectedOrganizationIds.size} selected organizations?`
                : `Archive ${selectedOrganizationIds.size} selected organizations?`
          }
          description={
            pendingArchiveAction === "linked-leads"
              ? "This archives ALL leads linked to the selected organizations. Leads you do not own are skipped unless you are a sales manager or administrator. The organizations themselves are not archived."
              : pendingArchiveAction === "restore"
                ? "Restored organizations return to the active list, organization options, and search."
                : "Archived organizations keep their status and history but are hidden from the active list, organization options, and search until restored. You can only archive organizations you own unless you are a sales manager or administrator."
          }
          confirmLabel={
            pendingArchiveAction === "restore"
              ? "Restore organizations"
              : pendingArchiveAction === "linked-leads"
                ? "Archive linked leads"
                : "Archive organizations"
          }
          onConfirm={confirmArchiveAction}
        />

        <BulkConfirmDialog
          open={isBulkDeleteOpen}
          onOpenChange={setIsBulkDeleteOpen}
          destructive
          busy={isDeletingOrganizations}
          busyLabel="Deleting..."
          title={`Delete ${selectedOrganizationIds.size} selected organizations?`}
          description="This removes the selected organization records, their organization-only contacts, demos, and decision-process records. Sales records linked to those organizations will be kept and unlinked."
          confirmLabel="Delete organizations"
          onConfirm={async () => {
            setIsDeletingOrganizations(true);
            try {
              const result = await page.handleDeleteOrganizations(Array.from(selectedOrganizationIds));
              toast.success(`${result.deleted} organizations deleted`, {
                description: `${result.deletedContacts} contacts and ${result.deletedDemos} demos removed.`,
              });
              setIsBulkDeleteOpen(false);
              cancelSelection();
            } catch (error) {
              toast.error("Bulk delete failed", {
                description: normalizeError(error, "Failed to delete the selected organizations.").message,
              });
            } finally {
              setIsDeletingOrganizations(false);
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

function OrganizationDetail({
  detail,
  owners,
  canEdit,
  onSetArchived,
  onUpdate,
}: {
  detail: ReturnType<typeof useOrganizationsPage>["organizationDetail"];
  owners: AssignableOwner[];
  canEdit: boolean;
  onSetArchived: (organizationId: string, archived: boolean) => Promise<void>;
  onUpdate: (organizationId: string, values: Record<string, string>) => Promise<void>;
}) {
  if (!detail) {
    return <div className="py-8 text-sm text-muted-foreground">Loading organization profile...</div>;
  }

  const { organization, contacts, demos, deals, decisionProcess } = detail;
  const decisionMakers = contacts.filter(
    (contact) =>
      contact.decisionRole === "Final decision maker" ||
      contact.decisionRole === "Finance approver",
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-lg font-semibold">{organization.name}</h3>
          <div className="flex shrink-0 items-center gap-1">
            {organization.archivedAt ? <Badge variant="outline">Archived</Badge> : null}
            <Badge className={statusColor(organization.status)}>{organization.status}</Badge>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {organization.type} - {formatOptional(organization.sizeLabel)}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Metric label="Deals" value={organization.dealsCount.toLocaleString()} />
        <Metric label="Open deals" value={organization.openDeals.toLocaleString()} />
        <Metric label="Touchpoints" value={organization.touchpoints.toLocaleString()} />
        <Metric label="Total value" value={formatCurrency(organization.totalValueZar)} />
      </div>

      <DetailSection title="Organization profile">
        <DetailField label="Organization type" value={organization.type} />
        <DetailField label="Industry" value={organization.industry} />
        <DetailField
          label="Location"
          value={organization.location}
          icon={<MapPin className="h-3.5 w-3.5" />}
        />
        <DetailField label="City" value={organization.city} />
        <DetailField label="Region / province" value={organization.region} />
        <DetailField label="Organization size" value={organization.sizeLabel} />
        <DetailField label="Company size" value={organization.employeeBand} />
        <DetailField label="Terms" value={organization.terms} />
        <DetailField
          label="Learners"
          value={organization.learnerCount.toLocaleString()}
          icon={<UsersIcon className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <DetailSection title="Contact and ownership">
        <DetailField label="Primary contact" value={organization.contactName} />
        <DetailField label="Owner" value={organization.ownerName} />
        <DetailField label="Phone" value={organization.phone} icon={<Phone className="h-3.5 w-3.5" />} />
        <DetailField label="Email" value={organization.email} icon={<Mail className="h-3.5 w-3.5" />} />
        <DetailField
          label="Website"
          value={organization.website}
          icon={<Globe className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <DetailSection title="Activity">
        <DetailField
          label="Last contact"
          value={formatDateLabel(organization.lastContactAt)}
          icon={<CalIcon className="h-3.5 w-3.5" />}
        />
        <DetailField
          label="Next follow-up"
          value={formatDateLabel(organization.nextFollowUpAt)}
          icon={<CalIcon className="h-3.5 w-3.5" />}
        />
      </DetailSection>

      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">Grades offered</div>
        <div className="flex flex-wrap gap-1.5">
          {organization.gradeBands.length ? (
            organization.gradeBands.map((gradeBand) => (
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
          {organization.currentSolutions.length ? (
            organization.currentSolutions.map((solution) => (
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
                      {contact.isPrimaryForOrganization ? (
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
        <p className="text-sm">{formatOptional(organization.notes)}</p>
      </div>

      {canEdit ? (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {organization.archivedAt ? null : (
          <EntityFormDialog
            title="Edit organization"
            description="Update the organization profile and migrated account information."
            triggerLabel="Edit organization"
            triggerIcon={<Pencil className="h-3.5 w-3.5" />}
            successTitle="Organization updated"
            successDescription="The organization and account information was saved."
            initialValues={organizationFormValues(organization, owners)}
            fields={organizationFormFields(owners, organization.ownerName)}
            onSubmit={(values) => onUpdate(organization.id, values)}
          />
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => void onSetArchived(organization.id, !organization.archivedAt)}
          >
            {organization.archivedAt ? (
              <ArchiveRestore className="h-3.5 w-3.5" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            {organization.archivedAt ? "Restore organization" : "Archive organization"}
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
