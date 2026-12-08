import { isManualProbabilityChoice } from "../../../../convex/proformaRule.lib";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Archive, ArrowRight, FileText, Loader2, Mail, MessageCircle, Target, UserRoundX } from "lucide-react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { formatProbability } from "../../../../convex/leadProbability.lib";
import { LeadContactLeftDialog } from "./lead-contact-left-dialog";
import { LeadArchiveReasonDialog } from "./lead-archive-reason-dialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEMO_TYPES } from "@/features/demos/domain/demo";
import { getLeadWhatsAppUrl } from "@/features/leads/domain";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useSession } from "@/lib/use-session";
import { Textarea } from "@/components/ui/textarea";
import { LeadEmailDialog } from "./lead-email-dialog";
import { LeadNotesSection } from "./lead-notes-section";
import { useLeadActivityHistory, useLeadOpportunity, type useLeadsPage } from "./use-leads-page";
import { LOSS_REASONS, lossReasonOptions } from "../../../../convex/lossReasons.lib";
import { LEAD_SOURCES, leadSourceOptions } from "../../../../convex/leadSources.lib";
import { RecordTagSelect } from "@/features/dropdown-options/ui/record-tag-select";
import {
  ProductInterestSelect,
  joinProductList,
  splitProductList,
} from "@/features/dropdown-options/ui/product-interest-select";
import { useDropdownOptions } from "@/features/dropdown-options/ui/use-dropdown-options";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RecordConversationsSection } from "@/features/conversations/ui/record-conversations-section";
import { CallActions } from "@/features/calling/ui/call-button";
import {
  FORECAST_PROBABILITIES,
  FORECAST_STAGE,
  type ForecastProbability,
} from "@/features/forecast/domain/forecast";

const leadStatuses = ["New", "Working", "Qualified", "Disqualified"] as const;
const opportunityStages = FORECAST_PROBABILITIES.map((value) => ({
  value,
  label: `${FORECAST_STAGE[value].label} (${value}%)`,
}));
const emptyCounts = { callsMade: "0", demosGiven: "0" };
const emptyDemoBooking = {
  scheduledDate: "",
  scheduledTime: "",
  type: "Online",
  productLabel: "",
};

const leadEditFields: ReadonlyArray<{
  name: string;
  label: string;
  type?: React.HTMLInputTypeAttribute;
  options?: readonly string[];
  // Filled automatically by the server; shown but never edited.
  readOnly?: boolean;
}> = [
  { name: "firstName", label: "First Name" },
  { name: "lastName", label: "Last Name" },
  { name: "contactName", label: "Contact's Name" },
  { name: "company", label: "Organization" },
  { name: "title", label: "Title" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "mobile", label: "Mobile", type: "tel" },
  { name: "email", label: "Email", type: "email" },
  { name: "leadSource", label: "Lead Source", options: LEAD_SOURCES },
  // "Organization" (industry) is hidden; editValuesForLead still sends its stored value back unchanged.
  { name: "annualRevenue", label: "Annual Revenue (R)", type: "number" },
  { name: "rating", label: "Rating" },
  { name: "firstContactDate", label: "First Contact Date", type: "date" },
  { name: "lastContactDate", label: "Last Contact Date", readOnly: true },
  { name: "organizationType", label: "Organization Type" },
  { name: "streetAddress", label: "Street Address" },
  { name: "state", label: "Region" },
  { name: "dataSource", label: "Data Source" },
  { name: "leadConversionTime", label: "Lead Conversion Time", type: "number" },
  { name: "overallSalesDuration", label: "Overall Sales Duration", type: "number" },
  { name: "lossReason", label: "Reason for Loss", options: LOSS_REASONS },
  { name: "tag", label: "Tag" },
  { name: "productInterested", label: "Product Interested" },
];

export type LeadRow = ReturnType<typeof useLeadsPage>["leads"][number];
type ActivityValues = {
  callsMade: number;
  demosGiven: number;
  note: string;
  demoBooking?: typeof emptyDemoBooking;
};
type ActivityResult = {
  activityDate: string;
  userName: string;
  noteAdded: boolean;
  scheduledDemoId: string | null;
  demoScheduledAt: string | null;
};
type NextDemo = {
  id: string;
  scheduledDate: string;
  scheduledTime: string;
  scheduledAt: string;
  type: string;
  productLabel: string;
  status: string;
} | null;

type Props = {
  lead: LeadRow;
  open: boolean;
  canEdit: boolean;
  canBookDemo: boolean;
  currentUserName: string;
  ownerOptions: Array<{ id: string; fullName: string }>;
  meetingAction?: ReactNode;
  taskAction?: ReactNode;
  onOpenChange: (open: boolean) => void;
  onSaveLead: (values: Record<string, string>) => Promise<unknown>;
  onLogActivity: (values: ActivityValues) => Promise<ActivityResult>;
  onClassifyOpportunity: (probability: ForecastProbability) => Promise<void>;
  onWhatsAppContact: () => Promise<unknown>;
  onCreateQuote: (opportunityId: string) => void;
  onConvert: () => void;
  /** Archive with a Reason for Loss (marks it Disqualified); omitted when the user may not archive. */
  onArchive?: (lossReason: string) => Promise<void>;
};

export type LeadDetailPanelProps = Omit<Props, "open" | "onOpenChange"> & {
  /** True while shown: loads activity, opportunity and dropdown lists. */
  active: boolean;
  /** Told whenever the panel gains or loses unsaved typing. */
  onUnsavedChange?: (dirty: boolean) => void;
  /** Shown between the action buttons and Lead information (the Task pop-up puts Task information here). */
  afterActions?: ReactNode;
};
type PanelProps = LeadDetailPanelProps;

function editValuesForLead(lead: LeadRow): Record<string, string> {
  return {
    ownerUserId: lead.ownerUserId ?? "",
    leadOwner: lead.leadOwner,
    firstName: lead.firstName,
    lastName: lead.lastName,
    contactName: lead.contactName,
    company: lead.company,
    title: lead.title,
    phone: lead.phone,
    mobile: lead.mobile,
    email: lead.email,
    leadSource: lead.leadSource,
    leadStatus: lead.leadStatus,
    industry: lead.industry,
    annualRevenue: String(lead.annualRevenue),
    rating: lead.rating,
    description: lead.description,
    firstContactDate: lead.firstContactDate,
    lastContactDate: lead.lastContactDate,
    organizationType: lead.organizationType,
    streetAddress: lead.streetAddress,
    state: lead.state,
    dataSource: lead.dataSource,
    leadConversionTime: lead.leadConversionTime?.toString() ?? "",
    overallSalesDuration: lead.overallSalesDuration?.toString() ?? "",
    lossReason: lead.lossReason,
    tag: lead.tag,
    // The product list (newline-joined); saved as productsInterested.
    productsInterested: joinProductList(lead.productsInterested ?? []),
  };
}

function friendlyError(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : "The lead activity could not be saved.";
}

/**
 * The lead pop-up's contents (actions, details form, activity, notes, convert), without the Sheet around it.
 * Used by the Leads pop-up and, for a task's linked lead, inside the Task pop-up.
 */
export function LeadDetailPanel({
  lead,
  active: open,
  canEdit,
  canBookDemo,
  currentUserName,
  ownerOptions,
  meetingAction,
  taskAction,
  onUnsavedChange,
  afterActions,
  onSaveLead,
  onLogActivity,
  onClassifyOpportunity,
  onWhatsAppContact,
  onCreateQuote,
  onConvert,
  onArchive,
}: PanelProps) {
  const leadActivity = useLeadActivityHistory(lead.id, open);
  const opportunity = useLeadOpportunity(lead.id, open);
  const managedLeadSources = useDropdownOptions("leadSource", open);
  const managedLossReasons = useDropdownOptions("lossReason", open);
  const [counts, setCounts] = useState(emptyCounts);
  const [demoBooking, setDemoBooking] = useState(emptyDemoBooking);
  const [isSaving, setIsSaving] = useState(false);
  const addLeadCall = useMutation(api.leads.addLeadCall);
  const [isAddingCall, setIsAddingCall] = useState(false);
  // Archived leads open from global search or a demo; Restore brings them back into Leads so they
  // can be edited, emailed and logged again (same rules as the Archived scope's Restore).
  const { can } = useSession();
  const setLeadsArchived = useMutation(api.leads.setLeadsArchived);
  const [isRestoring, setIsRestoring] = useState(false);
  async function handleRestore() {
    setIsRestoring(true);
    try {
      await setLeadsArchived({ leadIds: [lead.id as never], archived: false });
      toast.success("Lead restored", { description: `${lead.company} is back in Leads.` });
    } catch (error) {
      toast.error("Lead not restored", { description: friendlyError(error) });
    } finally {
      setIsRestoring(false);
    }
  }

  // One saved call = one call: the user's Calls made, the lead's Calls made, and 0% -> 10% Contacted.
  // The note carries the outcome from the Log call dialog.
  async function handleAddCall(note: string) {
    setIsAddingCall(true);
    try {
      const result = await addLeadCall({ leadId: lead.id as never, note });
      const moved =
        result.probability !== null && result.probability !== result.probabilityBefore
          ? ` Now ${formatProbability(String(result.probability))}.`
          : "";
      toast.success("Call logged", {
        description: `Added to ${currentUserName}'s calls for today (${result.callsToday}).${moved}`,
      });
      return true;
    } catch (error) {
      toast.error("Call not logged", { description: friendlyError(error) });
      return false;
    } finally {
      setIsAddingCall(false);
    }
  }
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const [isContactLeftOpen, setIsContactLeftOpen] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);

  async function handleArchive(lossReason: string) {
    if (!onArchive) return false;
    try {
      await onArchive(lossReason);
      toast.success("Lead archived", {
        description: `${lead.company} moved to Archived (Reason for Loss: ${lossReason}).`,
      });
      return true;
    } catch (error) {
      toast.error("Lead not archived", { description: friendlyError(error) });
      return false;
    }
  }
  const [editValues, setEditValues] = useState<Record<string, string>>(() =>
    editValuesForLead(lead),
  );
  // The form as last loaded or saved: typing that differs from it is unsaved.
  const [savedEditValues, setSavedEditValues] = useState<Record<string, string>>(() =>
    editValuesForLead(lead),
  );
  const [hasNoteDraft, setHasNoteDraft] = useState(false);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [isSavingLead, setIsSavingLead] = useState(false);
  const whatsAppUrl = getLeadWhatsAppUrl({ mobile: lead.mobile, phone: lead.phone });
  const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email.trim());

  // Reset the forms when a different lead is opened, not on every live refresh of the same lead:
  // the lead object is rebuilt whenever any lead on the page changes, which used to wipe what the
  // user was typing.
  useEffect(() => {
    if (!open) return;
    setCounts(emptyCounts);
    setDemoBooking(emptyDemoBooking);
    setIsSaving(false);
    setIsEmailOpen(false);
    setEditValues(editValuesForLead(lead));
    setSavedEditValues(editValuesForLead(lead));
    setEditErrors({});
    setIsSavingLead(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the lead's identity on purpose
  }, [lead.id, open]);

  const hasUnsavedChanges =
    hasNoteDraft ||
    Object.keys(editValues).some((name) => (editValues[name] ?? "") !== (savedEditValues[name] ?? "")) ||
    (Object.keys(emptyCounts) as Array<keyof typeof emptyCounts>).some((name) => counts[name] !== emptyCounts[name]) ||
    (Object.keys(emptyDemoBooking) as Array<keyof typeof emptyDemoBooking>).some(
      (name) => demoBooking[name] !== emptyDemoBooking[name],
    );

  useEffect(() => {
    onUnsavedChange?.(hasUnsavedChanges);
  }, [hasUnsavedChanges, onUnsavedChange]);

  /** True when nothing is unsaved, or the user agrees to discard it. */
  const confirmDiscard = () =>
    !hasUnsavedChanges || window.confirm("Discard unsaved changes to this lead?");

  const setEditField = (name: string, value: string) => {
    setEditValues((current) => ({ ...current, [name]: value }));
    if (editErrors[name]) {
      setEditErrors((current) => ({ ...current, [name]: "" }));
    }
  };

  async function handleLeadSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (editValues.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editValues.email.trim())) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (
      ![
        editValues.firstName,
        editValues.lastName,
        editValues.contactName,
        editValues.company,
        editValues.email,
        editValues.phone,
        editValues.mobile,
      ].some((value) => value?.trim())
    ) {
      nextErrors.contactName = "Add at least one contact name, company, email, or phone number.";
    }
    if (Object.keys(nextErrors).length) {
      setEditErrors(nextErrors);
      return;
    }

    setIsSavingLead(true);
    try {
      await onSaveLead(editValues);
      setSavedEditValues(editValues);
      toast.success("Lead details saved", {
        description: `${editValues.company || editValues.contactName || "The lead"} was updated.`,
      });
    } catch (error) {
      toast.error("Lead details not saved", { description: friendlyError(error) });
    } finally {
      setIsSavingLead(false);
    }
  }

  async function handleActivitySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasDemoBooking = Boolean(
      demoBooking.scheduledDate || demoBooking.scheduledTime || demoBooking.productLabel.trim(),
    );
    if (hasDemoBooking && !canBookDemo) {
      toast.error("You do not have permission to book a demo for this lead.");
      return;
    }
    if (
      hasDemoBooking &&
      (!demoBooking.scheduledDate ||
        !demoBooking.scheduledTime ||
        !demoBooking.type ||
        !demoBooking.productLabel.trim())
    ) {
      toast.error("Complete the demo date, time, type, and product before saving.");
      return;
    }
    const values = {
      // Calls are logged with the Call / Log call buttons.
      callsMade: 0,
      demosGiven: Number(counts.demosGiven),
      // Notes are added in Lead notes, not with logged activity.
      note: "",
      demoBooking: hasDemoBooking
        ? { ...demoBooking, productLabel: demoBooking.productLabel.trim() }
        : undefined,
    };
    const invalidCounter = [values.callsMade, values.demosGiven].some(
      (value) => !Number.isSafeInteger(value) || value < 0,
    );
    if (invalidCounter) {
      toast.error("Use non-negative whole numbers for activity counts.");
      return;
    }
    if (!values.demoBooking) {
      toast.error("Fill in the demo date, time, type, and product before saving. Log calls with Log call.");
      return;
    }

    setIsSaving(true);
    try {
      const result = await onLogActivity(values);
      setCounts(emptyCounts);
      setDemoBooking(emptyDemoBooking);
      toast.success("Lead activity logged", {
        description: result.scheduledDemoId
          ? `The demo was scheduled and added to ${result.userName}'s activity for ${result.activityDate}.${
              values.demoBooking?.type === "Online"
                ? " Its Google Meet link is being created and sent to the lead and everyone on the demo."
                : ""
            }`
          : `Added to ${result.userName}'s activity for ${result.activityDate}.`,
      });
    } catch (error) {
      toast.error("Activity not saved", { description: friendlyError(error) });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
        {lead.archivedAt ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <span>
              <Archive className="mr-1.5 inline h-4 w-4 align-text-bottom" />
              This lead is archived. Restore it to edit, email or log activity.
            </span>
            {can("leads", "assign") ? (
              <Button size="sm" variant="outline" disabled={isRestoring} onClick={() => void handleRestore()}>
                {isRestoring ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Restore
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          {whatsAppUrl ? (
            <Button className="gap-2 bg-[#25D366] text-white hover:bg-[#20bd5a]" asChild>
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void onWhatsAppContact()}
                aria-label={`Chat with ${lead.firstName || lead.company} on WhatsApp`}
              >
                <MessageCircle className="h-4 w-4" /> Chat on WhatsApp
              </a>
            </Button>
          ) : (
            <Button
              className="gap-2"
              variant="outline"
              disabled
              title="Add a valid mobile or phone number to contact this lead on WhatsApp."
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp unavailable
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            onClick={() => setIsEmailOpen(true)}
            disabled={!canEdit || !hasValidEmail}
            title={hasValidEmail ? undefined : "Add a valid email address to contact this lead."}
          >
            <Mail className="h-4 w-4" /> Create an Email
          </Button>
          {meetingAction}
          {taskAction}
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            disabled={!canEdit || !opportunity}
            onClick={() => opportunity && onCreateQuote(String(opportunity.id))}
          >
            <FileText className="h-4 w-4" /> Create Quote
          </Button>
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            disabled={!canEdit}
            onClick={() => setIsContactLeftOpen(true)}
            title="Replace the contact person when they leave the organization"
          >
            <UserRoundX className="h-4 w-4" /> Contact left
          </Button>
          <CallActions
            numbers={[
              { label: "Mobile", value: lead.mobile },
              { label: "Phone", value: lead.phone },
            ]}
            recordName={lead.firstName || lead.contactName || lead.company}
            disabled={!canEdit || isAddingCall || Boolean(lead.archivedAt)}
            disabledReason={lead.archivedAt ? "Restore the lead to call it." : "You can't log calls on this lead."}
            onLogCall={handleAddCall}
          />
          {onArchive && !lead.archivedAt ? (
            <Button
              type="button"
              variant="outline"
              className="gap-2 text-destructive hover:text-destructive"
              onClick={() => setIsArchiveOpen(true)}
              title="Archive this lead with a Reason for Loss"
            >
              <Archive className="h-4 w-4" /> Archive
            </Button>
          ) : null}
        </div>
        {onArchive ? (
          <LeadArchiveReasonDialog
            open={isArchiveOpen}
            company={lead.company}
            onOpenChange={setIsArchiveOpen}
            onConfirm={handleArchive}
          />
        ) : null}
        <LeadContactLeftDialog
          leadId={lead.id}
          previousContact={
            [lead.firstName, lead.lastName].filter(Boolean).join(" ").trim() || lead.contactName || ""
          }
          open={isContactLeftOpen}
          onOpenChange={setIsContactLeftOpen}
        />

        {afterActions}

        <form
          className="mt-6 space-y-4 rounded-lg border bg-muted/20 p-4"
          onSubmit={handleLeadSave}
        >
          <div>
            <h3 className="text-sm font-semibold">Lead information</h3>
            <p className="text-xs text-muted-foreground">
              Update this lead&apos;s contact and sales information, then save your changes.
            </p>
          </div>
          <fieldset disabled={!canEdit || isSavingLead} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="lead-edit-owner">Lead Owner</Label>
              <Select
                value={editValues.ownerUserId || `legacy:${editValues.leadOwner}`}
                onValueChange={(value) => {
                  const owner = ownerOptions.find((option) => option.id === value);
                  if (!owner) return;
                  setEditValues((current) => ({
                    ...current,
                    ownerUserId: owner.id,
                    leadOwner: owner.fullName,
                  }));
                }}
              >
                <SelectTrigger id="lead-edit-owner">
                  <SelectValue placeholder="Select a lead owner" />
                </SelectTrigger>
                <SelectContent>
                  {!ownerOptions.some((owner) => owner.id === editValues.ownerUserId) &&
                  editValues.leadOwner ? (
                    <SelectItem value={editValues.ownerUserId || `legacy:${editValues.leadOwner}`}>
                      {editValues.leadOwner}
                    </SelectItem>
                  ) : null}
                  {ownerOptions.map((owner) => (
                    <SelectItem key={owner.id} value={owner.id}>
                      {owner.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-edit-status">Lead Status</Label>
              <Select
                value={editValues.leadStatus}
                onValueChange={(value) => setEditField("leadStatus", value)}
                disabled={!canEdit || isSavingLead || editValues.leadStatus === "Converted"}
              >
                <SelectTrigger id="lead-edit-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {leadStatuses.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {leadEditFields.map((field) => (
              <div key={field.name} className="space-y-2">
                <Label htmlFor={`lead-edit-${field.name}`}>{field.label}</Label>
                {field.options ? (
                  <Select
                    value={editValues[field.name] ?? ""}
                    onValueChange={(value) => setEditField(field.name, value)}
                  >
                    <SelectTrigger id={`lead-edit-${field.name}`}>
                      <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                    </SelectTrigger>
                    <SelectContent>
                      {(field.name === "lossReason"
                        ? lossReasonOptions(lead?.lossReason, managedLossReasons ?? LOSS_REASONS)
                        : field.name === "leadSource"
                          ? leadSourceOptions(lead?.leadSource, managedLeadSources ?? LEAD_SOURCES)
                          : field.options
                      ).map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : field.name === "tag" ? (
                  <RecordTagSelect
                    id={`lead-edit-${field.name}`}
                    value={editValues.tag ?? ""}
                    current={lead?.tag}
                    onChange={(value) => setEditField("tag", value)}
                  />
                ) : field.name === "productInterested" ? (
                  <ProductInterestSelect
                    id={`lead-edit-${field.name}`}
                    value={splitProductList(editValues.productsInterested)}
                    current={lead?.productsInterested}
                    onChange={(value) => setEditField("productsInterested", joinProductList(value))}
                    disabled={!canEdit || isSavingLead}
                  />
                ) : field.readOnly ? (
                  <>
                    <Input id={`lead-edit-${field.name}`} value={editValues[field.name] || "Not yet"} readOnly disabled />
                    <p className="text-xs text-muted-foreground">Updates when the lead is contacted: a call, email or WhatsApp.</p>
                  </>
                ) : (
                  <Input
                    id={`lead-edit-${field.name}`}
                    type={field.type ?? "text"}
                    min={field.type === "number" ? 0 : undefined}
                    step={field.type === "number" ? "any" : undefined}
                    value={editValues[field.name] ?? ""}
                    onChange={(event) => setEditField(field.name, event.target.value)}
                    aria-invalid={Boolean(editErrors[field.name])}
                  />
                )}
                {editErrors[field.name] ? (
                  <p className="text-xs text-destructive">{editErrors[field.name]}</p>
                ) : null}
              </div>
            ))}
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="lead-edit-description">Lead source details</Label>
              {/* Filled in by Meta/Google lead forms and imports; notes belong in Lead notes below. */}
              <Textarea
                id="lead-edit-description"
                value={editValues.description || "-"}
                readOnly
                disabled
                className="bg-muted/50"
                rows={4}
              />
              <p className="text-xs text-muted-foreground">
                Read-only: what came in with the lead (lead form answers or import). Add notes in Lead notes below.
              </p>
            </div>
          </fieldset>
          <div className="flex justify-end">
            <Button type="submit" disabled={!canEdit || isSavingLead}>
              {isSavingLead ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSavingLead ? "Saving..." : "Save lead"}
            </Button>
          </div>
        </form>

        <section className="mt-4 rounded-lg border bg-muted/20 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <Label htmlFor="lead-opportunity-stage">Opportunity classification</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Contact, completed demos, and quote approval automatically move this forward.
              </p>
            </div>
            <Select
              value={opportunity ? String(opportunity.probability) : undefined}
              disabled={!canEdit || opportunity === undefined || opportunity === null}
              onValueChange={(value) =>
                void onClassifyOpportunity(Number(value) as ForecastProbability)
              }
            >
              <SelectTrigger id="lead-opportunity-stage" className="w-[210px]">
                <SelectValue placeholder={opportunity === undefined ? "Loading…" : "Unavailable"} />
              </SelectTrigger>
              <SelectContent>
                {opportunityStages.map((stage) => (
                  <SelectItem
                    key={stage.value}
                    value={String(stage.value)}
                    // 80% / 100% come only from the proforma invoice and its payment.
                    disabled={!isManualProbabilityChoice(stage.value, opportunity?.probability)}
                  >
                    {stage.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>

        <section className="mt-6 space-y-3" aria-labelledby="lead-activity-summary-title">
          <div>
            <h3 id="lead-activity-summary-title" className="text-sm font-semibold">
              Activity logged for this lead
            </h3>
            <p className="text-xs text-muted-foreground">
              These saved totals remain with this lead when you close and reopen it.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <ActivityTotal label="Calls made" value={leadActivity?.totals.callsMade} />
            <DemoBookingTotal
              total={leadActivity?.totals.demosBooked}
              nextDemo={leadActivity?.nextDemo}
            />
            <ActivityTotal label="Demos completed" value={leadActivity?.totals.demosGiven} />
          </div>
        </section>

        {canEdit ? (
          <form
            className="mt-4 space-y-4 rounded-lg border bg-muted/20 p-4"
            onSubmit={handleActivitySubmit}
          >
            <div>
              <h3 className="text-sm font-semibold">Book a demo</h3>
              <p className="text-xs text-muted-foreground">
                Log calls with the Call or Log call buttons at the top. A booked demo counts in {currentUserName}&apos;s totals for today.
              </p>
            </div>

            <fieldset
              className="space-y-3 rounded-lg border bg-background p-4"
              disabled={!canBookDemo}
            >
              <div>
                <legend className="text-sm font-semibold">Book a demo</legend>
                <p className="text-xs text-muted-foreground">
                  Schedule one future demo. It will appear in Demos and Calendar with a 24-hour
                  reminder.
                </p>
                {!canBookDemo ? (
                  <p className="mt-1 text-xs text-destructive">
                    Demo booking is unavailable because you do not have the required Demos or
                    Organizations access.
                  </p>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="lead-demo-date">Demo date</Label>
                  <Input
                    id="lead-demo-date"
                    type="date"
                    value={demoBooking.scheduledDate}
                    onChange={(event) =>
                      setDemoBooking((current) => ({
                        ...current,
                        scheduledDate: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-demo-time">Demo time</Label>
                  <Input
                    id="lead-demo-time"
                    type="time"
                    value={demoBooking.scheduledTime}
                    onChange={(event) =>
                      setDemoBooking((current) => ({
                        ...current,
                        scheduledTime: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-demo-type">Demo type</Label>
                  <Select
                    value={demoBooking.type}
                    onValueChange={(value) =>
                      setDemoBooking((current) => ({ ...current, type: value }))
                    }
                    disabled={!canBookDemo}
                  >
                    <SelectTrigger id="lead-demo-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DEMO_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {type}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lead-demo-product">Product</Label>
                  <Input
                    id="lead-demo-product"
                    value={demoBooking.productLabel}
                    maxLength={200}
                    placeholder="Product being demonstrated"
                    onChange={(event) =>
                      setDemoBooking((current) => ({
                        ...current,
                        productLabel: event.target.value,
                      }))
                    }
                  />
                </div>
              </div>
            </fieldset>

            <div className="flex justify-end">
              <Button type="submit" disabled={isSaving}>
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {isSaving ? "Booking..." : "Book demo"}
              </Button>
            </div>
          </form>
        ) : null}

        <section className="mt-6 space-y-3" aria-labelledby="lead-activity-history-title">
          <div className="flex items-center justify-between gap-3">
            <h3 id="lead-activity-history-title" className="text-sm font-semibold">
              Activity history
            </h3>
            <span className="text-xs text-muted-foreground">{leadActivity?.totalEntries ?? 0}</span>
          </div>
          {leadActivity === undefined ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Loading saved activity...
            </p>
          ) : leadActivity.entries.length ? (
            <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border p-3">
              {leadActivity.entries.map((entry) => (
                <article key={entry.id} className="border-b pb-3 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{entry.userName}</span>
                    <time dateTime={entry.createdAt}>
                      {formatActivityTimestamp(entry.createdAt)}
                    </time>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {entry.callsMade ? (
                      <Badge variant="secondary">
                        {entry.callsMade} {entry.callsMade === 1 ? "call" : "calls"}
                      </Badge>
                    ) : null}
                    {entry.demosBooked ? (
                      <Badge variant="secondary">
                        {entry.demoScheduledDate && entry.demoScheduledTime
                          ? `Demo booked for ${formatDemoSchedule(
                              entry.demoScheduledDate,
                              entry.demoScheduledTime,
                            )}${entry.demoStatus ? ` (${entry.demoStatus})` : ""}`
                          : `${entry.demosBooked} ${
                              entry.demosBooked === 1
                                ? "demo booked - date not recorded"
                                : "demos booked - dates not recorded"
                            }`}
                      </Badge>
                    ) : null}
                    {entry.demosGiven ? (
                      <Badge variant="secondary">
                        {entry.demosGiven} {entry.demosGiven === 1 ? "demo given" : "demos given"}
                      </Badge>
                    ) : null}
                    {!entry.callsMade && !entry.demosBooked && !entry.demosGiven ? (
                      <Badge variant="outline">Note added</Badge>
                    ) : null}
                  </div>
                  {entry.note ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{entry.note}</p>
                  ) : null}
                </article>
              ))}
              {leadActivity.hasMore ? (
                <p className="text-center text-xs text-muted-foreground">
                  Showing the 100 most recent entries.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No activity has been logged for this lead yet.
            </p>
          )}
        </section>

        <RecordConversationsSection leadId={lead.id as Id<"crm_leads">} />

        <LeadNotesSection
          leadId={lead.id}
          notes={lead.notes}
          canEdit={canEdit && !lead.archivedAt}
          onDraftChange={setHasNoteDraft}
        />

        <div className="mt-8 flex flex-wrap gap-2">
          <Button variant="outline" className="gap-2" asChild disabled={!canEdit}>
            <a href={`/forecast?importSource=lead&sourceId=${encodeURIComponent(lead.id)}`}>
              <Target className="h-4 w-4" /> Add to Forecast
            </a>
          </Button>
          <Button className="gap-2" onClick={() => confirmDiscard() && onConvert()} disabled={!canEdit}>
            <ArrowRight className="h-4 w-4" /> Convert to deal
          </Button>
        </div>
        <LeadEmailDialog
          target={{
            id: lead.id,
            firstName: lead.firstName,
            company: lead.company,
            email: lead.email,
          }}
          open={isEmailOpen}
          onOpenChange={setIsEmailOpen}
        />
    </>
  );
}

/** The Leads pop-up: closes only via X (shared Sheet rule), asking first when anything is unsaved. */
export function LeadDetailSheet({ open, onOpenChange, ...props }: Props) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  useDiscardGuard(open && hasUnsavedChanges, "Discard unsaved changes to this lead?");
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next || !hasUnsavedChanges || window.confirm("Discard unsaved changes to this lead?")) onOpenChange(next);
      }}
    >
      <SheetContent className="overflow-y-auto sm:max-w-[680px]">
        <SheetHeader>
          <div className="text-xs font-semibold uppercase text-muted-foreground">Lead</div>
          <SheetTitle className="text-xl font-semibold">{props.lead.company}</SheetTitle>
        </SheetHeader>
        <LeadDetailPanel {...props} active={open} onUnsavedChange={setHasUnsavedChanges} />
      </SheetContent>
    </Sheet>
  );
}

function ActivityTotal({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value ?? "—"}</p>
    </div>
  );
}

function DemoBookingTotal({
  total,
  nextDemo,
}: {
  total: number | undefined;
  nextDemo: NextDemo | undefined;
}) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <p className="text-xs text-muted-foreground">Demos booked</p>
      <p className="mt-1 text-sm font-semibold">
        {nextDemo
          ? formatDemoSchedule(nextDemo.scheduledDate, nextDemo.scheduledTime)
          : total === undefined
            ? "Loading..."
            : "No upcoming demo"}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {total === undefined ? "—" : `${total} booked in total`}
      </p>
    </div>
  );
}

function formatDemoSchedule(date: string, time: string) {
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  const dateLabel = Number.isNaN(parsedDate.getTime())
    ? date
    : parsedDate.toLocaleDateString("en-ZA", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
  return `${dateLabel} at ${time}`;
}

function formatActivityTimestamp(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function CountField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </div>
  );
}
