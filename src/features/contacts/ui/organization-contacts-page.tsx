import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  CheckSquare,
  Filter,
  GraduationCap,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  Star,
  Trash2,
  X,
} from "lucide-react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useOrganizationContactsPage } from "./use-organization-contacts-page";
import { toast } from "sonner";

function influenceColor(value: string | null) {
  switch (value) {
    case "Critical":
      return "bg-primary/10 text-primary";
    case "High":
      return "bg-orange-100 text-orange-700";
    case "Medium":
      return "bg-amber-100 text-amber-700";
    case "Low":
      return "bg-slate-100 text-slate-600";
    default:
      return "bg-secondary";
  }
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

type OrganizationContact = ReturnType<typeof useOrganizationContactsPage>["contacts"][number];

export function OrganizationContactsPage() {
  const page = useOrganizationContactsPage();
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(() => new Set());
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<OrganizationContact | null>(null);
  const [deletingContact, setDeletingContact] = useState<OrganizationContact | null>(null);
  const allContactsSelected = page.contacts.length > 0 && selectedContactIds.size === page.contacts.length;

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

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Organization Contacts</h1>
              <p className="text-sm text-muted-foreground">
                Every contact person, role and decision-making power across your organizations.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Export
            </Button>
            {page.canDelete ? (
              <Button
                variant={selectionMode ? "secondary" : "outline"}
                size="sm"
                className="gap-1.5"
                onClick={selectionMode ? cancelSelection : startSelection}
                disabled={!page.contacts.length}
              >
                {selectionMode ? <X className="h-3.5 w-3.5" /> : <CheckSquare className="h-3.5 w-3.5" />}
                {selectionMode ? "Cancel selection" : "Select all"}
              </Button>
            ) : null}
            {selectionMode ? (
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
            <ImportDataButton
              entityLabel="organization contacts"
              expectedColumns={["name", "position", "organization", "email", "phone", "whatsapp", "decisionRole", "influence", "isPrimary", "notes"]}
              onImport={page.handleImportContacts}
            />
            {page.canCreate ? (
              <EntityFormDialog
                title="New organization contact"
                description="Capture a person tied to an organization, including their decision-making role."
                triggerLabel="New contact"
                successDescription="Saved to the organization contacts backend."
                onSubmit={page.handleCreateContact}
                fields={[
                  { name: "fullName", label: "Full name", required: true, placeholder: "Jane Doe" },
                  { name: "title", label: "Title", placeholder: "Finance Admin Officer" },
                  { name: "position", label: "Position", type: "select", options: page.filters.positions, required: true },
                  {
                    name: "organizationId",
                    label: "Organization",
                    type: "select",
                    options: page.filters.organizations.map((organization) => ({ label: organization.name, value: organization.id })),
                    required: true,
                  },
                  { name: "department", label: "Department", placeholder: "Leadership, IT, Finance..." },
                  { name: "email", label: "Email", type: "email", placeholder: "name@organization.co.za" },
                  { name: "phone", label: "Phone", type: "tel", placeholder: "+27 ..." },
                  { name: "whatsapp", label: "WhatsApp", type: "tel", placeholder: "+27 ..." },
                  { name: "decisionRole", label: "Decision role", type: "select", options: page.filters.decisionRoles },
                  { name: "influenceLevel", label: "Influence level", type: "select", options: page.constants.influenceLevels },
                  { name: "preferredCommunicationMethod", label: "Preferred communication", type: "select", options: page.constants.preferredCommunicationMethods },
                  { name: "relationshipStrength", label: "Relationship strength", type: "select", options: page.constants.relationshipStrengths },
                  { name: "isPrimaryForOrganization", label: "Primary contact?", type: "select", options: ["Yes", "No"] },
                  { name: "notes", label: "Notes", type: "textarea", placeholder: "Context, preferences, blockers..." },
                ]}
              />
            ) : null}
          </div>
        </div>

        {!page.canView && !page.isSessionLoading ? (
          <Card className="p-6 text-sm text-muted-foreground">
            You do not have permission to view organization contacts.
          </Card>
        ) : null}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card className="p-4"><div className="text-xs text-muted-foreground">Contacts</div><div className="mt-1 text-2xl font-semibold">{page.summary.totalContacts}</div></Card>
          <Card className="p-4"><div className="text-xs text-muted-foreground">Primary contacts</div><div className="mt-1 text-2xl font-semibold">{page.summary.primaryContacts}</div></Card>
          <Card className="p-4"><div className="text-xs text-muted-foreground">Decision makers</div><div className="mt-1 text-2xl font-semibold text-primary">{page.summary.decisionMakers}</div></Card>
          <Card className="p-4"><div className="text-xs text-muted-foreground">Critical influence</div><div className="mt-1 text-2xl font-semibold">{page.summary.criticalInfluence}</div></Card>
        </div>

        <Card className="flex flex-wrap items-center gap-2 p-3">
          <Input placeholder="Search contacts..." value={page.query} onChange={(event) => page.setQuery(event.target.value)} className="h-9 w-60" />
          <Select value={page.organizationFilter} onValueChange={page.setOrganizationFilter}>
            <SelectTrigger className="h-9 w-56"><SelectValue placeholder="Organization" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All organizations</SelectItem>
              {page.filters.organizations.map((organization) => <SelectItem key={organization.id} value={organization.id}>{organization.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={page.positionFilter} onValueChange={page.setPositionFilter}>
            <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Position" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All positions</SelectItem>
              {page.filters.positions.map((position) => <SelectItem key={position} value={position}>{position}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={page.roleFilter} onValueChange={page.setRoleFilter}>
            <SelectTrigger className="h-9 w-48"><SelectValue placeholder="Decision role" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All roles</SelectItem>
              {page.filters.decisionRoles.map((role) => <SelectItem key={role} value={role}>{role}</SelectItem>)}
            </SelectContent>
          </Select>
        </Card>

        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                {selectionMode ? (
                  <TableHead className="w-12">
                    <Checkbox
                      checked={allContactsSelected ? true : selectedContactIds.size > 0 ? "indeterminate" : false}
                      onCheckedChange={(checked) => {
                        setSelectedContactIds(checked ? new Set(page.contacts.map((contact) => contact.id)) : new Set());
                      }}
                      aria-label="Select all organization contacts"
                    />
                  </TableHead>
                ) : null}
                <TableHead>Contact</TableHead>
                <TableHead>Position</TableHead>
                <TableHead>Organization</TableHead>
                <TableHead>Decision role</TableHead>
                <TableHead>Influence</TableHead>
                <TableHead>Channels</TableHead>
                <TableHead>Preferred</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.contacts.map((contact) => (
                <TableRow
                  key={contact.id}
                  className={`cursor-pointer transition-colors ${selectedContactIds.has(contact.id) ? "bg-primary/10 hover:bg-primary/15" : ""}`}
                  onClick={() => selectionMode ? toggleContactSelection(contact.id) : undefined}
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
                      <Avatar className="h-8 w-8"><AvatarFallback className="bg-primary/10 text-xs text-primary">{getInitials(contact.fullName)}</AvatarFallback></Avatar>
                      <div>
                        <div className="flex items-center gap-1.5 font-medium">{contact.fullName}{contact.isPrimaryForOrganization ? <Star className="h-3 w-3 fill-primary text-primary" /> : null}</div>
                        <div className="text-xs text-muted-foreground">{contact.department ?? "-"}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{contact.position}</TableCell>
                  <TableCell className="text-sm">{contact.organizationName ?? "-"}</TableCell>
                  <TableCell><Badge variant="secondary" className="text-xs">{contact.decisionRole ?? "Stakeholder"}</Badge></TableCell>
                  <TableCell><Badge className={`text-xs ${influenceColor(contact.influenceLevel)}`}>{contact.influenceLevel ?? "Unrated"}</Badge></TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <div className="flex items-center gap-2.5">
                      <span className={contact.email ? "flex items-center gap-1" : "hidden"}><Mail className="h-3 w-3" /></span>
                      <span className={contact.phone ? "flex items-center gap-1" : "hidden"}><Phone className="h-3 w-3" /></span>
                      <span className={contact.whatsapp ? "flex items-center gap-1" : "hidden"}><MessageCircle className="h-3 w-3" /></span>
                      {!contact.email && !contact.phone && !contact.whatsapp ? "-" : null}
                    </div>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="text-xs">{contact.preferredCommunicationMethod ?? "-"}</Badge></TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={() => setEditingContact(contact)}>
                          <Pencil className="h-4 w-4" />
                          Edit contact
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => setDeletingContact(contact)}
                        >
                          <Trash2 className="h-4 w-4" />
                          Delete contact
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
              {!page.contacts.length ? (
                <TableRow>
                  <TableCell colSpan={selectionMode ? 9 : 8} className="py-8 text-center text-sm text-muted-foreground">
                    {page.canView ? "No organization contacts match the current filters." : "Organization contacts are unavailable."}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </Card>

        <div className="text-[11px] text-muted-foreground">Influence scale: {page.constants.influenceLevels.join(" - ")}</div>

        <AlertDialog open={isBulkDeleteOpen} onOpenChange={setIsBulkDeleteOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {selectedContactIds.size} selected organization contacts?</AlertDialogTitle>
              <AlertDialogDescription>
                The selected organization-contact records will be permanently removed. Existing demos will keep their organization and lose only the deleted contact link.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  try {
                    const result = await page.handleDeleteContacts(Array.from(selectedContactIds));
                    toast.success(`${result.deleted} organization contacts deleted`);
                    setIsBulkDeleteOpen(false);
                    cancelSelection();
                  } catch (error) {
                    toast.error("Bulk delete failed", {
                      description: normalizeError(error, "Failed to delete the selected organization contacts.").message,
                    });
                  }
                }}
              >
                Delete contacts
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <OrganizationContactEditorDialog
          open={!!editingContact}
          contact={editingContact}
          organizations={page.filters.organizations}
          positions={page.filters.positions}
          decisionRoles={page.filters.decisionRoles}
          influenceLevels={page.constants.influenceLevels}
          preferredCommunicationMethods={page.constants.preferredCommunicationMethods}
          relationshipStrengths={page.constants.relationshipStrengths}
          onOpenChange={(open) => {
            if (!open) {
              setEditingContact(null);
            }
          }}
          onSubmit={async (values) => {
            if (!editingContact) {
              return;
            }

            await page.handleUpdateContact(editingContact.id, values);
            toast.success("Organization contact updated", {
              description: `${values.fullName.trim()} was updated.`,
            });
            setEditingContact(null);
          }}
        />

        <AlertDialog
          open={!!deletingContact}
          onOpenChange={(open) => {
            if (!open) {
              setDeletingContact(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete contact?</AlertDialogTitle>
              <AlertDialogDescription>
                {deletingContact
                  ? `${deletingContact.fullName} will be permanently removed from the organization contacts list.`
                  : "This contact will be permanently removed from the organization contacts list."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={async () => {
                  if (!deletingContact) {
                    return;
                  }

                  try {
                    await page.handleDeleteContact(deletingContact.id);
                    toast.success("Organization contact deleted", {
                      description: `${deletingContact.fullName} was removed.`,
                    });
                    setDeletingContact(null);
                  } catch (error) {
                    toast.error("Delete failed", {
                      description: normalizeError(error, "Failed to delete the contact.").message,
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

function OrganizationContactEditorDialog({
  open,
  contact,
  organizations,
  positions,
  decisionRoles,
  influenceLevels,
  preferredCommunicationMethods,
  relationshipStrengths,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  contact: OrganizationContact | null;
  organizations: Array<{ id: string; name: string }>;
  positions: readonly string[];
  decisionRoles: readonly string[];
  influenceLevels: readonly string[];
  preferredCommunicationMethods: readonly string[];
  relationshipStrengths: readonly string[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: Record<string, string>) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open || !contact) {
      setValues({});
      setErrors({});
      return;
    }

    setValues({
      fullName: contact.fullName,
      title: contact.title ?? "",
      position: contact.position,
      organizationId: contact.organizationId ?? "",
      department: contact.department ?? "",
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
  }, [contact, open]);

  function setField(name: string, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) {
      setErrors((current) => ({ ...current, [name]: "" }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors: Record<string, string> = {};
    if (!(values.fullName ?? "").trim()) {
      nextErrors.fullName = "Full name is required";
    }
    if (!(values.position ?? "").trim()) {
      nextErrors.position = "Position is required";
    }
    if (!(values.organizationId ?? "").trim()) {
      nextErrors.organizationId = "Organization is required";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    await onSubmit(values);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) {
          setValues({});
          setErrors({});
        }
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit organization contact</DialogTitle>
          <DialogDescription>Update the contact details and organization link.</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field>
              <Label htmlFor="fullName">Full name</Label>
              <Input id="fullName" value={values.fullName ?? ""} onChange={(event) => setField("fullName", event.target.value)} />
              {errors.fullName ? <p className="text-xs text-destructive">{errors.fullName}</p> : null}
            </Field>

            <Field>
              <Label htmlFor="title">Title</Label>
              <Input id="title" value={values.title ?? ""} onChange={(event) => setField("title", event.target.value)} />
            </Field>

            <Field>
              <Label htmlFor="position">Position</Label>
              <Select value={values.position ?? ""} onValueChange={(value) => setField("position", value)}>
                <SelectTrigger id="position">
                  <SelectValue placeholder="Select position" />
                </SelectTrigger>
                <SelectContent>
                  {positions.map((position) => (
                    <SelectItem key={position} value={position}>
                      {position}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.position ? <p className="text-xs text-destructive">{errors.position}</p> : null}
            </Field>

            <Field>
              <Label htmlFor="organizationId">Organization</Label>
              <Select value={values.organizationId ?? ""} onValueChange={(value) => setField("organizationId", value)}>
                <SelectTrigger id="organizationId">
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  {organizations.map((organization) => (
                    <SelectItem key={organization.id} value={organization.id}>
                      {organization.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.organizationId ? <p className="text-xs text-destructive">{errors.organizationId}</p> : null}
            </Field>

            <Field>
              <Label htmlFor="department">Department</Label>
              <Input id="department" value={values.department ?? ""} onChange={(event) => setField("department", event.target.value)} />
            </Field>

            <Field>
              <Label htmlFor="decisionRole">Decision role</Label>
              <Select value={values.decisionRole ?? ""} onValueChange={(value) => setField("decisionRole", value)}>
                <SelectTrigger id="decisionRole">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {decisionRoles.map((role) => (
                    <SelectItem key={role} value={role}>
                      {role}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor="influenceLevel">Influence level</Label>
              <Select value={values.influenceLevel ?? ""} onValueChange={(value) => setField("influenceLevel", value)}>
                <SelectTrigger id="influenceLevel">
                  <SelectValue placeholder="Select influence" />
                </SelectTrigger>
                <SelectContent>
                  {influenceLevels.map((level) => (
                    <SelectItem key={level} value={level}>
                      {level}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor="preferredCommunicationMethod">Preferred communication</Label>
              <Select
                value={values.preferredCommunicationMethod ?? ""}
                onValueChange={(value) => setField("preferredCommunicationMethod", value)}
              >
                <SelectTrigger id="preferredCommunicationMethod">
                  <SelectValue placeholder="Select channel" />
                </SelectTrigger>
                <SelectContent>
                  {preferredCommunicationMethods.map((method) => (
                    <SelectItem key={method} value={method}>
                      {method}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor="relationshipStrength">Relationship strength</Label>
              <Select
                value={values.relationshipStrength ?? ""}
                onValueChange={(value) => setField("relationshipStrength", value)}
              >
                <SelectTrigger id="relationshipStrength">
                  <SelectValue placeholder="Select strength" />
                </SelectTrigger>
                <SelectContent>
                  {relationshipStrengths.map((strength) => (
                    <SelectItem key={strength} value={strength}>
                      {strength}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={values.email ?? ""} onChange={(event) => setField("email", event.target.value)} />
            </Field>

            <Field>
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" type="tel" value={values.phone ?? ""} onChange={(event) => setField("phone", event.target.value)} />
            </Field>

            <Field>
              <Label htmlFor="whatsapp">WhatsApp</Label>
              <Input id="whatsapp" type="tel" value={values.whatsapp ?? ""} onChange={(event) => setField("whatsapp", event.target.value)} />
            </Field>

            <Field>
              <Label htmlFor="isPrimaryForOrganization">Primary contact?</Label>
              <Select value={values.isPrimaryForOrganization ?? "No"} onValueChange={(value) => setField("isPrimaryForOrganization", value)}>
                <SelectTrigger id="isPrimaryForOrganization">
                  <SelectValue placeholder="Select value" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Yes">Yes</SelectItem>
                  <SelectItem value="No">No</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field className="md:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={values.notes ?? ""}
                onChange={(event) => setField("notes", event.target.value)}
                rows={4}
              />
            </Field>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Save changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className}>{children}</div>;
}

function normalizeError(error: unknown, fallbackMessage: string) {
  if (error instanceof Error && error.message) {
    return error;
  }

  return new Error(fallbackMessage);
}
