import { useEffect, useRef, useState } from "react";
import { useLastShownRecord } from "@/hooks/use-last-shown-record";
import { SearchSelect } from "@/components/search-select";
import { MultiSearchSelect } from "@/components/multi-search-select";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { RecordLink } from "@/components/record-link";
import {
  Archive,
  ArchiveRestore,
  Crosshair,
  Filter,
  GitMerge,
  Mail,
  PencilLine,
  Phone,
  Send,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { BulkFieldUpdateDialog, type BulkUpdateFieldDef } from "@/components/bulk-field-update-dialog";
import { RecordBulkEmailDialog } from "@/components/record-bulk-email-dialog";
import { bulkUpdateSummary } from "../../../../convex/bulkUpdate.lib";
import {
  CONTACT_BULK_COMMUNICATION_METHODS,
  CONTACT_BULK_DECISION_ROLES,
  CONTACT_BULK_INFLUENCE_LEVELS,
  CONTACT_BULK_RELATIONSHIP_STRENGTHS,
  CONTACT_BULK_ROLES,
  CONTACT_BULK_UPDATE_LABELS,
} from "../../../../convex/contactBulkUpdate.lib";
import type { BulkFieldUpdate } from "../../../../convex/bulkUpdate.lib";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { ContactLeftOrganizationDialog, type LeftOrganizationContact } from "./contact-left-organization-dialog";
import { AppShell } from "@/components/app-shell";
import { ArchiveScopeToggle } from "@/components/archive-scope-toggle";
import { archiveSummary } from "../../../../convex/recordArchive.lib";
import { contactLeadSummary } from "../../../../convex/contactLead.lib";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { BulkConfirmDialog } from "@/components/bulk-confirm-dialog";
import { SavedViewsBar } from "@/components/saved-views-bar";
import { SelectionToolbar, StartSelectionButton } from "@/components/selection-toolbar";
import { EntityFormDialog } from "@/components/entity-form-dialog";
import { ownerSelectOptions, useAssignableOwners } from "@/hooks/use-assignable-owners";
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
import { useContactsPage } from "./use-contacts-page";
import { toast } from "sonner";
import { showArchiveErrorToast } from "@/lib/archive-error-toast";
import { contactImportColumns } from "@/features/contacts/application/contact-spreadsheet";
import { Route as ContactsRoute } from "@/routes/contacts";
import {
  RecordMergeDialog,
  type MergeField,
  type MergePreview,
} from "@/components/record-merge-dialog";
import { useContactLinkOptions, useContactMerge } from "./use-contacts-page";
import { ContactDetailSheet } from "./contact-detail-sheet";
import { RecordMeetingAction } from "@/features/calendar/ui";
import { LeadTaskAction } from "@/features/tasks/ui";
import { ownerSelectValue } from "@/hooks/use-assignable-owners";
import { useSession } from "@/lib/use-session";
import { SortMenu } from "@/components/sort-menu";

const contactMergeFields: readonly MergeField[] = [
  { field: "fullName", label: "Full name" },
  { field: "firstName", label: "First name" },
  { field: "lastName", label: "Last name" },
  { field: "contactRole", label: "Contact role" },
  { field: "title", label: "Job title" },
  { field: "position", label: "Position" },
  { field: "department", label: "Department" },
  { field: "email", label: "Email" },
  { field: "phone", label: "Phone" },
  { field: "mobile", label: "Mobile" },
  { field: "whatsapp", label: "WhatsApp" },
  { field: "emailOptOut", label: "Email opt-out" },
  { field: "lastActivityAt", label: "Last activity" },
  { field: "mailingAddressLine1", label: "Address line" },
  { field: "mailingStreet", label: "Street" },
  { field: "mailingCity", label: "City" },
  { field: "mailingStateProvince", label: "State / province" },
  { field: "mailingPostalCode", label: "Postal code" },
  { field: "mailingCountry", label: "Country" },
  { field: "preferredCommunicationMethod", label: "Preferred communication" },
  { field: "relationshipStrength", label: "Relationship strength" },
  { field: "organizationId", label: "Linked organization" },
  { field: "accountId", label: "Linked account" },
  { field: "ownerName", label: "Owner" },
  { field: "decisionRole", label: "Decision role" },
  { field: "influenceLevel", label: "Influence level" },
  { field: "isPrimaryForOrganization", label: "Primary organization contact" },
  { field: "notes", label: "Notes" },
];

function getInitials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function linkedLabel(contact: ReturnType<typeof useContactsPage>["contacts"][number]) {
  if (contact.accountName && contact.organizationName) {
    return `${contact.accountName} / ${contact.organizationName}`;
  }

  return contact.accountName ?? contact.organizationName ?? "-";
}

// Keeps the contact's current organization/account selectable even if it is not in the option list.
function withCurrentOption(
  options: Array<{ id: string; name: string }>,
  id: string | null,
  name: string | null,
) {
  if (!id || options.some((option) => option.id === id)) return options;
  return [{ id, name: name ?? "Current link" }, ...options];
}

export function ContactsPage() {
  const navigate = useNavigate({ from: "/contacts" });
  const routeSearch = ContactsRoute.useSearch();
  const page = useContactsPage();
  const { can } = useSession();
  const [openContactId, setOpenContactId] = useState<string | null>(null);
  const listedOpenContact = openContactId
    ? (page.contacts.find((contact) => contact.id === openContactId) ?? null)
    : null;
  // A contact the list doesn't show (other view, filters, archived; e.g. opened in a new tab).
  const fetchedOpenContact = useQuery(
    api.contacts.getContactById,
    openContactId && !listedOpenContact ? { contactId: openContactId as never } : "skip",
  ) as (typeof page.contacts)[number] | null | undefined;
  // Stays open (last copy) if a save or refresh moves the contact out of the filtered list.
  const openContact = useLastShownRecord(
    openContactId,
    listedOpenContact ?? fetchedOpenContact ?? null,
  );
  const drawerOwners = useAssignableOwners(Boolean(openContact));
  const drawerLinkOptions = useContactLinkOptions(Boolean(openContact));
  // Organization-linked contacts are edited under Organization contacts permissions, others under Contacts.
  const canEditOpenContact = openContact
    ? openContact.organizationId
      ? can("organization-contacts", "edit")
      : page.canEdit
    : false;
  const owners = useAssignableOwners(page.canCreate);
  const setContactQuery = page.setQuery;
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isConvertOpen, setIsConvertOpen] = useState(false);
  const [isConverting, setIsConverting] = useState(false);
  const [convertContact, setConvertContact] = useState<{ id: string; fullName: string } | null>(null);
  const canSelect = page.canEdit || page.canDelete || page.canConvertToLead;
  const isArchivedView = page.archiveScope === "archived";
  // Send the whole selection: the server refuses mixed-ownership batches and names the blocked contacts.
  const archivableSelectedIds = page.contacts
    .filter((contact) => selectedContactIds.has(contact.id))
    .map((contact) => contact.id);
  const [isMergeOpen, setIsMergeOpen] = useState(false);
  const merge = useContactMerge(Array.from(selectedContactIds), isMergeOpen);
  const [isUpdateFieldOpen, setIsUpdateFieldOpen] = useState(false);
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const [leftOrganizationContact, setLeftOrganizationContact] = useState<LeftOrganizationContact | null>(null);
  const linkOptions = useContactLinkOptions(isUpdateFieldOpen);
  const bulkOwners = useAssignableOwners(page.canEdit && isUpdateFieldOpen);
  const NO_LINK = "__none__";
  const clearableSelect = (
    key: "decisionRole" | "influenceLevel" | "relationshipStrength" | "preferredCommunicationMethod",
    options: readonly string[],
  ): BulkUpdateFieldDef => ({
    key,
    label: CONTACT_BULK_UPDATE_LABELS[key],
    type: "select",
    options: [
      { value: NO_LINK, label: "None (clear)" },
      ...options.map((option) => ({ value: option, label: option })),
    ],
  });
  const bulkUpdateFields: BulkUpdateFieldDef[] = [
    { key: "role", label: "Contact role", type: "select", options: CONTACT_BULK_ROLES.map((role) => ({ value: role, label: role })) },
    {
      key: "organization",
      label: "Organization",
      type: "select",
      options: [{ value: NO_LINK, label: "No organization (remove link)" }, ...linkOptions.organizations.map((organization) => ({ value: organization.id, label: organization.name }))],
    },
    {
      key: "account",
      label: "Account",
      type: "select",
      options: [{ value: NO_LINK, label: "No account (remove link)" }, ...linkOptions.accounts.map((account) => ({ value: account.id, label: account.name }))],
    },
    { key: "owner", label: "Owner", type: "select", options: ownerSelectOptions(bulkOwners) },
    {
      key: "department",
      label: CONTACT_BULK_UPDATE_LABELS.department,
      type: "text",
      placeholder: "e.g. Finance (leave empty to clear)",
      allowEmpty: true,
    },
    clearableSelect("decisionRole", CONTACT_BULK_DECISION_ROLES),
    clearableSelect("influenceLevel", CONTACT_BULK_INFLUENCE_LEVELS),
    clearableSelect("relationshipStrength", CONTACT_BULK_RELATIONSHIP_STRENGTHS),
    clearableSelect("preferredCommunicationMethod", CONTACT_BULK_COMMUNICATION_METHODS),
  ];

  const applyBulkFieldUpdate = async (updates: BulkFieldUpdate[]) => {
    try {
      const result = await page.handleBulkUpdateContactFields(
        Array.from(selectedContactIds),
        // NO_LINK is the "clear" sentinel for every select (Radix selects cannot hold "").
        updates.map((update) => (update.value === NO_LINK ? { ...update, value: "" } : update)),
      );
      toast.success("Contacts updated", { description: bulkUpdateSummary(result) });
    } catch (error) {
      toast.error("Update failed", { description: readableErrorMessage(error, "Failed to update the selected contacts.") });
      throw error;
    }
  };
  const allContactsSelected =
    page.contacts.length > 0 && selectedContactIds.size === page.contacts.length;

  // Apply the route `q` only when it changes, so switching saved views keeps each view's own search.
  const setContactQueryRef = useRef(setContactQuery);
  setContactQueryRef.current = setContactQuery;
  useEffect(() => {
    setContactQueryRef.current(routeSearch.q ?? "");
  }, [routeSearch.q]);

  // `?contact=<id>` opens that contact's drawer (deep links from search or other modules).
  useEffect(() => {
    if (routeSearch.contact) setOpenContactId(routeSearch.contact);
  }, [routeSearch.contact]);

  function closeContactDrawer() {
    setOpenContactId(null);
    if (routeSearch.contact) {
      void navigate({ search: (current) => ({ ...current, contact: undefined }), replace: true });
    }
  }

  // Switching saved views resets selection.
  useEffect(() => {
    setSelectionMode(false);
    setSelectedContactIds(new Set());
  }, [page.views.activeViewId]);

  const handleSearchChange = (value: string) => {
    setContactQuery(value);
    void navigate({ search: { q: value.trim() ? value : undefined }, replace: true });
  };

  const toggleContactSelection = (contactId: string) => {
    setSelectedContactIds((current) => {
      const next = new Set(current);
      if (next.has(contactId)) next.delete(contactId);
      else next.add(contactId);
      return next;
    });
  };

  const startSelection = () => {
    setSelectionMode(true);
    setSelectedContactIds(new Set(page.contacts.map((contact) => contact.id)));
  };

  const cancelSelection = () => {
    setSelectionMode(false);
    setSelectedContactIds(new Set());
  };

  const changeArchiveScope = (scope: typeof page.archiveScope) => {
    cancelSelection();
    page.setArchiveScope(scope);
  };

  const applyConvertToLeads = async () => {
    setIsConverting(true);
    try {
      const result = await page.handleConvertContactsToLeads(Array.from(selectedContactIds));
      const notify = result.created ? toast.success : toast.info;
      notify(result.created ? "Contacts converted to leads" : "No new leads created", {
        description: contactLeadSummary(result),
      });
      setIsConvertOpen(false);
      cancelSelection();
    } catch (error) {
      toast.error("Convert to lead failed", {
        description: normalizeError(error, "Failed to convert the selected contacts.").message,
      });
    } finally {
      setIsConverting(false);
    }
  };

  const applyConvertOneToLead = async () => {
    if (!convertContact) return;
    setIsConverting(true);
    try {
      const result = await page.handleConvertContactToLead(convertContact.id);
      const openLead =
        result.status === "skipped"
          ? undefined
          : { label: "Open lead", onClick: () => window.open(`/leads?lead=${result.leadId}`, "_blank") };
      if (result.status === "created") {
        toast.success("Lead created", { description: `${convertContact.fullName} is now a lead.`, action: openLead });
      } else if (result.status === "existing") {
        toast.info("Already a lead", {
          description: `${convertContact.fullName} already has an open lead, so no new lead was created.`,
          action: openLead,
        });
      } else {
        toast.error("Not converted", {
          description:
            result.reason === "no-email"
              ? "Add an email address to this contact first."
              : "Restore this contact before converting it.",
        });
      }
      setConvertContact(null);
    } catch (error) {
      toast.error("Convert to lead failed", {
        description: normalizeError(error, "Failed to convert this contact.").message,
      });
    } finally {
      setIsConverting(false);
    }
  };

  const applyArchive = async () => {
    const archived = !isArchivedView;
    setIsArchiving(true);
    try {
      const result = await page.handleSetContactsArchived(archivableSelectedIds, archived);
      toast.success(archived ? "Contacts archived" : "Contacts restored", {
        description: archiveSummary(result, archived),
      });
      setIsArchiveOpen(false);
      cancelSelection();
    } catch (error) {
      showArchiveErrorToast(error, { archived, fallback: "Failed to update the selected contacts." });
    } finally {
      setIsArchiving(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1400px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Contacts</h1>
              <p className="text-sm text-muted-foreground">
                Shared CRM contacts linked to organizations, accounts, or both.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Filter
            </Button>
            <SortMenu options={page.sortOptions} value={page.sort} onChange={page.setSort} />
            <ArchiveScopeToggle value={page.archiveScope} onChange={changeArchiveScope} />
            {canSelect && !selectionMode ? (
              <StartSelectionButton
                label="Select contacts"
                onClick={startSelection}
                disabled={!page.contacts.length}
              />
            ) : null}
            {selectionMode ? (
              <SelectionToolbar
                noun="contact"
                selectedCount={selectedContactIds.size}
                selectableCount={page.contacts.length}
                allSelected={allContactsSelected}
                onToggleAll={() =>
                  setSelectedContactIds(
                    allContactsSelected ? new Set() : new Set(page.contacts.map((contact) => contact.id)),
                  )
                }
                onCancel={cancelSelection}
              >
                {page.canEdit ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsArchiveOpen(true)}
                    disabled={archivableSelectedIds.length === 0}
                    title="Only contacts you own, unless you are a manager"
                  >
                    {isArchivedView ? (
                      <ArchiveRestore className="h-3.5 w-3.5" />
                    ) : (
                      <Archive className="h-3.5 w-3.5" />
                    )}
                    {isArchivedView ? "Restore" : "Archive"} ({archivableSelectedIds.length})
                  </Button>
                ) : null}
                {page.canEdit && !isArchivedView ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setIsUpdateFieldOpen(true)}
                      disabled={selectedContactIds.size === 0}
                    >
                      <PencilLine className="h-3.5 w-3.5" />
                      Bulk update
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => setIsEmailOpen(true)}
                      disabled={selectedContactIds.size === 0}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Email selected ({selectedContactIds.size})
                    </Button>
                  </>
                ) : null}
                {page.canConvertToLead && !isArchivedView ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsConvertOpen(true)}
                    disabled={selectedContactIds.size === 0}
                    title="Create a lead from each selected contact"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Convert to lead ({selectedContactIds.size})
                  </Button>
                ) : null}
                {page.canCreate && !isArchivedView ? (
                  <Button
                    variant="default"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsMergeOpen(true)}
                    disabled={selectedContactIds.size < 2 || selectedContactIds.size > 3}
                    title="Select two or three contacts"
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    Merge selected ({selectedContactIds.size})
                  </Button>
                ) : null}
                {page.canDelete ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => setIsBulkDeleteOpen(true)}
                    disabled={selectedContactIds.size === 0}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete selected ({selectedContactIds.size})
                  </Button>
                ) : null}
              </SelectionToolbar>
            ) : null}
            {page.canCreate ? (
              <ImportDataButton
                entityLabel="contacts"
                expectedColumns={[...contactImportColumns]}
                onImport={page.handleImportContacts}
              />
            ) : null}
            {page.canCreate ? (
              <EntityFormDialog
                title="New contact"
                description="Add a person inside one of your accounts or organizations."
                triggerLabel="New contact"
                successDescription="Saved to the contacts backend."
                onSubmit={page.handleCreateContact}
                initialValues={{ ownerUserId: owners.find((owner) => owner.isCurrentUser)?.id ?? "" }}
                fields={[
                  { name: "fullName", label: "Full name", required: true },
                  {
                    name: "contactRole",
                    label: "Contact role",
                    type: "select",
                    options: page.filters.contactRoles,
                  },
                  { name: "title", label: "Job title", placeholder: "e.g. Head of Procurement" },
                  {
                    name: "position",
                    label: "Position",
                    type: "select",
                    options: page.constants.contactPositions,
                    required: true,
                  },
                  {
                    name: "accountId",
                    label: "Account",
                    type: "select",
                    options: page.filters.accounts.map((account) => ({
                      label: account.name,
                      value: account.id,
                    })),
                  },
                  {
                    name: "organizationId",
                    label: "Organization",
                    type: "select",
                    options: page.filters.organizations.map((organization) => ({
                      label: organization.name,
                      value: organization.id,
                    })),
                  },
                  { name: "email", label: "Email", type: "email" },
                  { name: "phone", label: "Phone", type: "tel" },
                  {
                    name: "ownerUserId",
                    label: "Owner",
                    type: "select",
                    options: ownerSelectOptions(owners),
                  },
                  {
                    name: "preferredCommunicationMethod",
                    label: "Preferred communication",
                    type: "select",
                    options: page.constants.preferredCommunicationMethods,
                  },
                  { name: "notes", label: "Notes", type: "textarea" },
                ]}
              />
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view contacts.
          </Card>
        ) : null}

        {page.canView ? (
          <SavedViewsBar
            workspace={page.views}
            noun={{ singular: "contact", plural: "contacts" }}
            totalCount={page.viewCounts.total}
            viewCounts={page.viewCounts.byViewId}
          />
        ) : null}

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <Input
            placeholder="Search contacts..."
            value={page.query}
            onChange={(event) => handleSearchChange(event.target.value)}
            className="h-9 w-60"
          />
          <Select value={page.accountFilter} onValueChange={page.setAccountFilter}>
            <SelectTrigger className="h-9 w-56">
              <SelectValue placeholder="Account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All accounts</SelectItem>
              {page.filters.accounts.map((account) => (
                <SelectItem key={account.id} value={account.id}>
                  {account.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={page.organizationFilter} onValueChange={page.setOrganizationFilter}>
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
          <Select value={page.contactRoleFilter} onValueChange={page.setContactRoleFilter}>
            <SelectTrigger className="h-9 w-48">
              <SelectValue placeholder="Contact role" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {page.filters.contactRoles.map((role) => (
                <SelectItem key={role} value={role}>
                  {role}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Owner (salesperson): type a name to narrow the list, then pick one. */}
          <SearchSelect
            value={page.ownerFilter}
            onChange={page.setOwnerFilter}
            options={page.filters.owners}
            placeholder="All owners"
            searchPlaceholder="Type an owner…"
            emptyText="No owner matches."
            clearLabel="All owners"
            clearValue="all"
            aria-label="Filter contacts by owner"
            className="w-48"
          />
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
            aria-label="Filter contacts by region"
            className="w-48"
          />
        </Card>

        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {selectionMode ? (
                  <TableHead className="w-12">
                    <Checkbox
                      checked={
                        allContactsSelected
                          ? true
                          : selectedContactIds.size > 0
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={(checked) => {
                        setSelectedContactIds(
                          checked ? new Set(page.contacts.map((contact) => contact.id)) : new Set(),
                        );
                      }}
                      aria-label="Select all contacts"
                    />
                  </TableHead>
                ) : null}
                <TableHead>Name</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Linked to</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.contacts.map((contact) => (
                <TableRow
                  key={contact.id}
                  className={`cursor-pointer transition-colors ${selectedContactIds.has(contact.id) ? "bg-primary/10 hover:bg-primary/15" : ""}`}
                  onClick={() =>
                    selectionMode ? toggleContactSelection(contact.id) : setOpenContactId(contact.id)
                  }
                >
                  {selectionMode ? (
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        checked={selectedContactIds.has(contact.id)}
                        onCheckedChange={() => toggleContactSelection(contact.id)}
                        aria-label={`Select ${contact.fullName}`}
                      />
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <Avatar className="h-8 w-8">
                        <AvatarFallback className="bg-primary/10 text-xs text-primary">
                          {getInitials(contact.fullName)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="flex items-center gap-1.5 font-medium">
                          <RecordLink
                            kind="contact"
                            id={contact.id}
                            onOpen={() =>
                              selectionMode ? toggleContactSelection(contact.id) : setOpenContactId(contact.id)
                            }
                          >
                            {contact.fullName}
                          </RecordLink>
                          {contact.archivedAt ? (
                            <Badge variant="outline" className="text-[10px]">
                              Archived
                            </Badge>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted-foreground">{contact.contactRole}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {contact.title ?? contact.position}
                  </TableCell>
                  <TableCell className="text-sm">
                    <Badge variant="secondary">{linkedLabel(contact)}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Mail className="h-3 w-3" />
                      {contact.email ?? "-"}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {contact.phone ?? "-"}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">{contact.ownerName}</TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <div className="flex items-center">
                    {page.canEdit && contact.organizationId && !contact.archivedAt ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="Contact left the organization"
                        onClick={() =>
                          setLeftOrganizationContact({
                            id: contact.id,
                            fullName: contact.fullName,
                            email: contact.email,
                            organizationName: contact.organizationName,
                            accountId: contact.accountId,
                          })
                        }
                      >
                        <UserMinus className="h-4 w-4" />
                        <span className="sr-only">{contact.fullName} left the organization</span>
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      asChild
                      title="Add to Forecast"
                    >
                      <a
                        href={`/forecast?importSource=contact&sourceId=${encodeURIComponent(contact.id)}`}
                      >
                        <Crosshair className="h-4 w-4" />
                        <span className="sr-only">Add {contact.fullName} to Forecast</span>
                      </a>
                    </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!page.contacts.length ? (
                <TableRow>
                  <TableCell
                    colSpan={selectionMode ? 8 : 7}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    {!page.canView
                      ? "Contacts are unavailable."
                      : isArchivedView
                        ? "No archived contacts match the current filters."
                        : "No contacts match the current filters."}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>

        <BulkConfirmDialog
          open={isBulkDeleteOpen}
          onOpenChange={setIsBulkDeleteOpen}
          title={`Delete ${selectedContactIds.size} selected contacts?`}
          description="The selected contact records will be permanently removed. Existing demos will keep their organization and lose only the deleted contact link."
          confirmLabel="Delete contacts"
          busyLabel="Deleting..."
          busy={isDeleting}
          destructive
          onConfirm={async () => {
                  setIsDeleting(true);
                  try {
                    const result = await page.handleDeleteContacts(Array.from(selectedContactIds));
                    toast.success(`${result.deleted} contacts deleted`, {
                      description: result.detachedDemos
                        ? `${result.detachedDemos} demos were detached from deleted contacts.`
                        : undefined,
                    });
                    setIsBulkDeleteOpen(false);
                    cancelSelection();
                  } catch (error) {
                    toast.error("Bulk delete failed", {
                      description: normalizeError(error, "Failed to delete the selected contacts.")
                        .message,
                    });
                  } finally {
                    setIsDeleting(false);
                  }
                }}
        />
        <BulkConfirmDialog
          open={isArchiveOpen}
          onOpenChange={setIsArchiveOpen}
          title={`${isArchivedView ? "Restore" : "Archive"} ${archivableSelectedIds.length} contact${
            archivableSelectedIds.length === 1 ? "" : "s"
          }?`}
          confirmLabel={isArchivedView ? "Restore contacts" : "Archive contacts"}
          busyLabel="Updating..."
          busy={isArchiving}
          confirmDisabled={archivableSelectedIds.length === 0}
          onConfirm={applyArchive}
          description={
            <>
                {isArchivedView
                  ? "Restored contacts return to the active list, search, and email recipients."
                  : "Archived contacts leave the active list, search, and email recipients. Nothing is deleted and they can be restored from the Archived view."}
                {page.contacts.some((contact) => selectedContactIds.has(contact.id) && !contact.canArchive)
                  ? " Some selected contacts belong to someone else, so this will be refused. Deselect them first."
                  : ""}
            </>
          }
        />
        <BulkConfirmDialog
          open={isConvertOpen}
          onOpenChange={setIsConvertOpen}
          title={`Convert ${selectedContactIds.size} contact${selectedContactIds.size === 1 ? "" : "s"} to leads?`}
          description="Each contact becomes a New lead (source: Existing Contact) owned by the contact's owner and linked to its organization. Contacts with no email, and contacts that already have an open lead, are skipped. The contacts themselves are not changed."
          confirmLabel="Convert to leads"
          busyLabel="Converting..."
          busy={isConverting}
          confirmDisabled={selectedContactIds.size === 0}
          onConfirm={applyConvertToLeads}
        />
        <BulkConfirmDialog
          open={Boolean(convertContact)}
          onOpenChange={(open) => {
            if (!open) setConvertContact(null);
          }}
          title={`Convert ${convertContact?.fullName ?? "this contact"} to a lead?`}
          description="A New lead (source: Existing Contact) is created with this contact's name, email, phone, title, and organization or account, owned by the contact's owner. If the contact already has an open lead, no new lead is created. The contact itself is not changed."
          confirmLabel="Convert to lead"
          busyLabel="Converting..."
          busy={isConverting}
          onConfirm={applyConvertOneToLead}
        />
        <BulkFieldUpdateDialog
          open={isUpdateFieldOpen}
          onOpenChange={setIsUpdateFieldOpen}
          fields={bulkUpdateFields}
          selectedCount={selectedContactIds.size}
          noun={{ singular: "contact", plural: "contacts" }}
          onApply={applyBulkFieldUpdate}
        />
        <RecordBulkEmailDialog
          module="contacts"
          noun="contact"
          ids={Array.from(selectedContactIds)}
          open={isEmailOpen}
          onOpenChange={setIsEmailOpen}
        />
        {openContact ? (
          <ContactDetailSheet
            contact={openContact}
            open
            onOpenChange={(open) => {
              if (!open) closeContactDrawer();
            }}
            canEdit={canEditOpenContact}
            canBookDemo={can("demos", "edit")}
            ownerOptions={ownerSelectOptions(drawerOwners, openContact.ownerName)}
            ownerValue={ownerSelectValue(drawerOwners, openContact.ownerUserId, openContact.ownerName)}
            organizationOptions={withCurrentOption(drawerLinkOptions.organizations, openContact.organizationId, openContact.organizationName)}
            accountOptions={withCurrentOption(drawerLinkOptions.accounts, openContact.accountId, openContact.accountName)}
            meetingAction={
              can("calendar", "edit") ? (
                <RecordMeetingAction
                  recordKind="contact"
                  recordId={openContact.id}
                  company={openContact.organizationName ?? openContact.accountName ?? openContact.fullName}
                  firstName={openContact.fullName}
                  lastName=""
                  email={openContact.email ?? ""}
                />
              ) : undefined
            }
            taskAction={
              can("tasks", "create") ? (
                <LeadTaskAction
                  lead={{
                    id: openContact.id,
                    name: openContact.fullName,
                    company: openContact.organizationName ?? openContact.accountName ?? "",
                    contactName: openContact.fullName,
                    linkedEntityType: "contact",
                  }}
                />
              ) : undefined
            }
            onSave={(values) => page.handleUpdateContact(openContact.id, values)}
            onLogActivity={(values) => page.handleLogContactActivity(openContact.id, values)}
            onWhatsApp={() => page.handleContactWhatsApp(openContact.id)}
            onSendEmail={(values) => page.handleSendContactEmail(openContact.id, values)}
            onConvertToLead={
              page.canConvertToLead
                ? () => setConvertContact({ id: openContact.id, fullName: openContact.fullName })
                : undefined
            }
            onContactLeft={() =>
              setLeftOrganizationContact({
                id: openContact.id,
                fullName: openContact.fullName,
                email: openContact.email,
                organizationName: openContact.organizationName,
                accountId: openContact.accountId,
              })
            }
          />
        ) : null}
        <ContactLeftOrganizationDialog
          contact={leftOrganizationContact}
          onClose={() => setLeftOrganizationContact(null)}
          onSubmit={page.handleContactLeftOrganization}
        />
        <RecordMergeDialog
          open={isMergeOpen}
          onOpenChange={setIsMergeOpen}
          entityLabel="contacts"
          preview={merge.preview as MergePreview | undefined}
          fields={contactMergeFields}
          onMerge={async (input) => {
            try {
              const result = await merge.merge(input);
              toast.success(`${result.mergedIds.length + 1} contacts merged`, {
                description: "Related history was moved to the master contact.",
              });
              cancelSelection();
            } catch (error) {
              toast.error("Contact merge failed", {
                description: normalizeError(error, "Failed to merge the selected contacts.")
                  .message,
              });
              throw error;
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
