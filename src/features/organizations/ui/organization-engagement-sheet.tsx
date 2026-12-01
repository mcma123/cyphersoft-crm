import { LOSS_REASONS } from "../../../../convex/lossReasons.lib";
import { LEAD_SOURCES } from "../../../../convex/leadSources.lib";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ClipboardPlus, Loader2, Mail, Phone, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { ORGANIZATION_TERMS } from "@/features/organizations/domain/organization";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RecordEmailDialog } from "@/features/emails/ui/record-email-dialog";
import { EntityFormDialog, type FieldDef } from "@/components/entity-form-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { DEMO_TYPES } from "@/features/demos/domain/demo";
import { TASK_PRIORITIES, TASK_TYPES } from "@/features/tasks/domain/task";
import { useSession } from "@/lib/use-session";
import type { OrganizationDetailResult } from "./use-organizations-page";

const leadFields: FieldDef[] = [
  { name: "firstName", label: "First Name", required: true },
  { name: "lastName", label: "Last Name", required: true },
  { name: "contactName", label: "Contact's Name" },
  { name: "company", label: "Organization", required: true, disabled: true },
  { name: "title", label: "Title" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "mobile", label: "Mobile", type: "tel" },
  { name: "email", label: "Email", type: "email", required: true },
  { name: "leadSource", label: "Lead Source", type: "select", options: LEAD_SOURCES },
  { name: "leadStatus", label: "Lead Status" },
  { name: "annualRevenue", label: "Annual Revenue (R)", type: "number" },
  { name: "rating", label: "Rating" },
  { name: "firstContactDate", label: "First Contact Date", type: "date" },
  { name: "numberOfTimesContacted", label: "No. of Times Contacted", type: "number" },
  { name: "organizationType", label: "Organization Type" },
  { name: "terms", label: "Terms", type: "select", options: ORGANIZATION_TERMS },
  { name: "dataSource", label: "Data Source" },
  { name: "leadConversionTime", label: "Lead Conversion Time", type: "number" },
  { name: "overallSalesDuration", label: "Overall Sales Duration", type: "number" },
  { name: "lossReason", label: "Reason for Loss", type: "select", options: LOSS_REASONS },
  { name: "description", label: "Description", type: "textarea", colSpan: 2 },
];

const taskFields: FieldDef[] = [
  { name: "title", label: "Title", required: true },
  { name: "type", label: "Type", type: "select", options: TASK_TYPES },
  { name: "priority", label: "Priority", type: "select", options: TASK_PRIORITIES },
  { name: "dueDate", label: "Due date", type: "date" },
  { name: "description", label: "Description", type: "textarea", colSpan: 2 },
];

function numberValue(value?: string) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function OrganizationEngagementSheet({
  detail,
  open,
  onOpenChange,
}: {
  detail: OrganizationDetailResult | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { can, session } = useSession();
  const organization = detail?.organization;
  const contacts = detail?.contacts ?? [];
  const primary = contacts.find((contact) => contact.isPrimaryForOrganization) ?? contacts[0];
  const [contactKey, setContactKey] = useState("organization");
  // Lead Source and Reason for Loss come from Settings > Dropdown fields (constants while loading).
  const leadSourceOptions = useDropdownOptions("leadSource");
  const lossReasonOptions = useDropdownOptions("lossReason");
  const managedLeadFields = useMemo(
    () =>
      leadFields.map((field) =>
        field.name === "leadSource"
          ? { ...field, options: leadSourceOptions ?? LEAD_SOURCES }
          : field.name === "lossReason"
            ? { ...field, options: lossReasonOptions ?? LOSS_REASONS }
            : field,
      ),
    [leadSourceOptions, lossReasonOptions],
  );
  // Demos completed are counted from completed demos; the form no longer takes a number.
  const demosGiven = "0";
  const [note, setNote] = useState("");
  const [demo, setDemo] = useState({
    scheduledDate: "",
    scheduledTime: "",
    type: "Online",
    productLabel: "",
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const contact = contacts.find((item) => item.id === contactKey) ?? null;
  const contactId = contact?.id;
  const recipientEmail = (contact?.email || organization?.email || "").trim();
  const displayName = contact?.fullName || organization?.contactName || organization?.name || "Organization contact";
  const activity = useQuery(
    api.organizations.getOrganizationActivityHistory,
    open && organization ? { organizationId: organization.id as never } : "skip",
  );
  const matches = useQuery(
    api.leads.listOrganizationLeadMatches,
    open && organization && can("leads", "create")
      ? {
          organizationId: organization.id as never,
          ...(contactId ? { contactId: contactId as never } : {}),
        }
      : "skip",
  );
  const logActivity = useMutation(api.organizations.logOrganizationActivity);
  const addOrganizationCall = useMutation(api.organizations.addOrganizationCall);
  const [isAddingCall, setIsAddingCall] = useState(false);
  const createTask = useMutation(api.tasks.createTask);
  const createLead = useMutation(api.leads.createLeadFromOrganization);
  const sendEmail = useAction(api.organizationEmails.sendOrganizationEmail);

  useEffect(() => {
    if (!open) return;
    setContactKey(primary?.id ?? "organization");
    setNote("");
    setDemo({ scheduledDate: "", scheduledTime: "", type: "Online", productLabel: "" });
    setIsEmailOpen(false);
  }, [open, primary?.id, organization?.id]);

  if (!organization) return null;
  const organizationId = organization.id;
  const canEdit = can("organizations", "edit");
  const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail);
  const leadInitialValues = {
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    contactName: displayName,
    company: organization.name,
    title: contact?.title ?? contact?.position ?? "",
    phone: contact?.phone ?? organization.phone ?? "",
    mobile: contact?.mobile ?? "",
    email: recipientEmail,
    leadSource: "",
    leadStatus: "New",
    industry: organization.industry ?? "Education",
    rating: "Unrated",
    organizationType: organization.type,
    terms: organization.terms ?? "",
    dataSource: "Organization module",
  };

  // One press = one call for the contact chosen above (the user's Calls made and the organization's Calls).
  async function handleAddCall() {
    setIsAddingCall(true);
    try {
      const result = await addOrganizationCall({
        organizationId: organizationId as never,
        ...(contactId ? { contactId: contactId as never } : {}),
      });
      toast.success("Call logged", {
        description: `Added to ${session?.name ? `${session.name}'s` : "your"} calls for today (${result.callsToday}).`,
      });
    } catch (error) {
      toast.error("Call not logged", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsAddingCall(false);
    }
  }

  async function saveActivity(event: FormEvent) {
    event.preventDefault();
    const hasDemo = Boolean(demo.scheduledDate || demo.scheduledTime || demo.productLabel.trim());
    setIsSaving(true);
    try {
      await logActivity({
        organizationId: organizationId as never,
        ...(contactId ? { contactId: contactId as never } : {}),
        // Calls are logged only with the Add Call button.
        callsMade: 0,
        demosGiven: numberValue(demosGiven),
        note,
        demoBooking: hasDemo ? { ...demo, productLabel: demo.productLabel.trim() } : undefined,
      });
      setNote("");
      setDemo({ scheduledDate: "", scheduledTime: "", type: "Online", productLabel: "" });
      toast.success("Organization activity saved");
    } catch (error) {
      toast.error("Activity not saved", {
        description: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-[680px]">
        <SheetHeader>
          <div className="text-xs font-semibold uppercase text-muted-foreground">Organization</div>
          <SheetTitle>{organization.name}</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-2">
          <Label>Contact for this interaction</Label>
          <Select value={contactKey} onValueChange={setContactKey}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="organization">{organization.contactName || "Organization main contact"}</SelectItem>
              {contacts.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.fullName}
                  {item.isPrimaryForOrganization ? " (Primary)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="gap-2"
            disabled={!canEdit || !hasEmail}
            onClick={() => setIsEmailOpen(true)}
          >
            <Mail className="h-4 w-4" /> Create an Email
          </Button>
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            disabled={!canEdit || isAddingCall}
            onClick={() => void handleAddCall()}
            title="Log one call to this organization"
          >
            {isAddingCall ? <Loader2 className="h-4 w-4 animate-spin" /> : <Phone className="h-4 w-4" />} Add Call
          </Button>
          {can("tasks", "create") ? (
            <EntityFormDialog
              title="Create task from organization"
              description={`The task will be linked to ${organization.name} and assigned to you.`}
              triggerLabel="Create Task"
              triggerIcon={<ClipboardPlus className="h-4 w-4" />}
              fields={taskFields}
              initialValues={{
                title: `Follow up with ${organization.name}`,
                type: "Follow-up",
                priority: "Medium",
                description: `Contact: ${displayName}`,
              }}
              successDescription="The organization task is available in Tasks."
              onSubmit={async (values) => {
                await createTask({
                  title: values.title,
                  description: values.description || undefined,
                  type: values.type || "Follow-up",
                  status: "To Do",
                  priority: values.priority || "Medium",
                  dueDate: values.dueDate || undefined,
                  contactName: displayName,
                  linkedEntityType: "organization",
                  linkedEntityId: organization.id,
                  linkedEntityLabel: organization.name,
                  isRecurring: false,
                });
              }}
            />
          ) : null}
          {can("leads", "create") ? (
            <EntityFormDialog
              title="Create lead from organization"
              description={
                matches?.length
                  ? `${matches.length} matching active lead${matches.length === 1 ? "" : "s"} already exist. You may continue for a separate opportunity.`
                  : `Create an organization-linked lead owned by ${session?.name ?? "you"}.`
              }
              triggerLabel="Create Lead"
              triggerIcon={<UserPlus className="h-4 w-4" />}
              fields={managedLeadFields}
              initialValues={leadInitialValues}
              successDescription="The new organization-linked lead is available in Leads."
              onSubmit={async (values) => {
                await createLead({
                  organizationId: organization.id as never,
                  ...(contactId ? { contactId: contactId as never } : {}),
                  leadOwner: undefined,
                  firstName: values.firstName || "",
                  lastName: values.lastName || "",
                  contactName: values.contactName || undefined,
                  company: organization.name,
                  title: values.title || undefined,
                  phone: values.phone || undefined,
                  mobile: values.mobile || undefined,
                  email: values.email || "",
                  leadSource: values.leadSource || undefined,
                  leadStatus: values.leadStatus || undefined,
                  industry: values.industry || undefined,
                  annualRevenue: numberValue(values.annualRevenue),
                  rating: values.rating || undefined,
                  description: values.description || undefined,
                  firstContactDate: values.firstContactDate || undefined,
                  numberOfTimesContacted: numberValue(values.numberOfTimesContacted),
                  organizationType: values.organizationType || undefined,
                  terms: (values.terms || undefined) as "Third term" | "Fourth term" | undefined,
                  dataSource: values.dataSource || undefined,
                  leadConversionTime: values.leadConversionTime
                    ? numberValue(values.leadConversionTime)
                    : undefined,
                  overallSalesDuration: values.overallSalesDuration
                    ? numberValue(values.overallSalesDuration)
                    : undefined,
                  lossReason: values.lossReason || undefined,
                });
              }}
            />
          ) : null}
        </div>

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Activity logged for this organization</h3>
          <div className="grid grid-cols-3 gap-3">
            {[
              ["Calls", activity?.totals.callsMade],
              ["Demos booked", activity?.totals.demosBooked],
              ["Demos completed", activity?.totals.demosGiven],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-2xl font-semibold">{value ?? "—"}</div>
              </div>
            ))}
          </div>
        </section>

        {canEdit ? (
          <form
            onSubmit={saveActivity}
            className="mt-4 space-y-4 rounded-lg border bg-muted/20 p-4"
          >
            <h3 className="text-sm font-semibold">Add activity</h3>
            <p className="text-xs text-muted-foreground">
              Log calls with the Add Call button at the top. Saving a note or a demo here does not count a call.
            </p>
            <fieldset
              disabled={!can("demos", "edit")}
              className="space-y-3 rounded-lg border bg-background p-4"
            >
              <legend className="text-sm font-semibold">Book a demo</legend>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="date"
                  value={demo.scheduledDate}
                  onChange={(e) => setDemo({ ...demo, scheduledDate: e.target.value })}
                />
                <Input
                  type="time"
                  value={demo.scheduledTime}
                  onChange={(e) => setDemo({ ...demo, scheduledTime: e.target.value })}
                />
                <Select
                  value={demo.type}
                  onValueChange={(value) => setDemo({ ...demo, type: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEMO_TYPES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {item}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  placeholder="Product"
                  value={demo.productLabel}
                  onChange={(e) => setDemo({ ...demo, productLabel: e.target.value })}
                />
              </div>
            </fieldset>
            <div>
              <Label>Notes</Label>
              <Textarea
                rows={4}
                maxLength={10000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add notes about this organization interaction."
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={isSaving}>
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save activity
              </Button>
            </div>
          </form>
        ) : null}

        <section className="mt-6 space-y-3">
          <div className="flex justify-between">
            <h3 className="text-sm font-semibold">Activity history</h3>
            <span className="text-xs text-muted-foreground">{activity?.totalEntries ?? 0}</span>
          </div>
          {activity?.entries.length ? (
            <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border p-3">
              {activity.entries.map((entry) => (
                <article key={entry.id} className="border-b pb-3 last:border-0">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{entry.userName}</span>
                    <span>{new Date(entry.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="mt-2 flex gap-2">
                    {entry.callsMade ? (
                      <Badge variant="secondary">{entry.callsMade} calls</Badge>
                    ) : null}
                    {entry.demosBooked ? <Badge variant="secondary">Demo booked</Badge> : null}
                    {entry.demosGiven ? (
                      <Badge variant="secondary">{entry.demosGiven} demos given</Badge>
                    ) : null}
                  </div>
                  {entry.note ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{entry.note}</p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No activity has been logged yet.
            </p>
          )}
        </section>

        <section className="mt-6 grid grid-cols-2 gap-3 rounded-lg border p-4 text-sm">
          {[
            ["Status", organization.status],
            ["Owner", organization.ownerName],
            ["Email", organization.email],
            ["Phone", organization.phone],
            ["Location", organization.location],
            ["Region", organization.region],
            ["Industry", organization.industry],
            ["Learners", organization.learnerCount.toLocaleString()],
            ["Touchpoints", organization.touchpoints.toLocaleString()],
            ["Total value", `R ${organization.totalValueZar.toLocaleString("en-ZA")}`],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="break-words">{value || "-"}</div>
            </div>
          ))}
        </section>
        <RecordEmailDialog
          key={contactId || organization.id}
          recipient={{ email: recipientEmail, name: displayName, company: organization.name }}
          sourceNoun="organization"
          initialSubject={`Regarding ${organization.name}`}
          open={isEmailOpen}
          onOpenChange={setIsEmailOpen}
          onSend={(values) =>
            sendEmail({
              organizationId: organization.id as never,
              ...(contactId ? { contactId: contactId as never } : {}),
              ...values,
            })
          }
        />
      </SheetContent>
    </Sheet>
  );
}
