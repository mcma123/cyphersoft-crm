import { LossReasonSelect } from "./loss-reason-select";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { DealLeadFields, DealOwnerSelect } from "./deal-lead-fields";
import { dealLeadFields } from "../domain/deal-lead-fields";
import { useAssignableLeadOwners } from "@/features/leads/ui/use-leads-page";
import { useSession } from "@/lib/use-session";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FileText, Loader2, Mail, MessageCircle, Pencil } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { formatCurrency } from "@/core/utils/money";
import {
  DEAL_PIPELINE_STAGES,
  isManualStageChoice,
  isManualStatusChoice,
  DEAL_STAGE_PROBABILITY,
  dealStageLabel,
  DEAL_STATUSES,
  classificationForStage,
  classificationForStatus,
  type Deal,
  type DealStage,
  type DealStatus,
  type UpsertDealCommand,
} from "@/features/deals/domain/deal";
import { DEMO_TYPES } from "@/features/demos/domain/demo";
import { getLeadWhatsAppUrl } from "@/features/leads/domain";
import { DealEmailDialog } from "./deal-email-dialog";
import { useDealActivityHistory } from "./use-deals-page";
import { readableErrorMessage } from "@/lib/archive-error-toast";

const emptyCounts = { callsMade: "0", demosGiven: "0" };
const emptyDemoBooking = { scheduledDate: "", scheduledTime: "", type: "Online", productLabel: "" };

type ActivityValues = {
  submissionKey?: string;
  callsMade: number;
  demosGiven: number;
  note: string;
  demoBooking?: typeof emptyDemoBooking;
};

export function DealDetailSheet({
  deal,
  open,
  canEdit,
  canEditDetails,
  canBookDemo,
  linkedQuoteCount,
  viewDocumentsLabel,
  linkedQuotesLoading,
  currentUserName,
  onOpenChange,
  onViewQuotes,
  onCreateQuote,
  onLogActivity,
  onUpdateDeal,
  onWhatsAppContact,
  taskAction,
}: {
  deal: Deal;
  open: boolean;
  canEdit: boolean;
  canEditDetails: boolean;
  canBookDemo: boolean;
  linkedQuoteCount: number;
  viewDocumentsLabel?: string;
  linkedQuotesLoading: boolean;
  currentUserName: string;
  onOpenChange: (open: boolean) => void;
  onViewQuotes: () => void;
  onCreateQuote?: () => void;
  onLogActivity: (
    values: ActivityValues,
  ) => Promise<{
    activityDate: string;
    userName: string;
    scheduledDemoId: string | null;
    confirmationSkippedReason?: string | null;
  }>;
  onUpdateDeal: (values: UpsertDealCommand) => Promise<void>;
  onWhatsAppContact?: () => Promise<unknown>;
  // Next steps on a Deal are recorded as Tasks.
  taskAction?: ReactNode;
}) {
  const retryConfirmation = useMutation(api.demoConfirmations.retryConfirmation);
  const [retryingDemoId, setRetryingDemoId] = useState<string | null>(null);
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID());
  const activity = useDealActivityHistory(deal.id, open);
  const [counts, setCounts] = useState(emptyCounts);
  const [demoBooking, setDemoBooking] = useState(emptyDemoBooking);
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isEmailOpen, setIsEmailOpen] = useState(false);
  const whatsAppUrl = getLeadWhatsAppUrl(activity?.contactChannels ?? {});
  const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deal.contactEmail.trim());

  useEffect(() => {
    if (!open) return;
    setSubmissionKey(crypto.randomUUID());
    setCounts(emptyCounts);
    setDemoBooking(emptyDemoBooking);
    setNote("");
    setIsSaving(false);
    setIsEmailOpen(false);
  }, [deal.id, open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasDemoBooking = Boolean(
      demoBooking.scheduledDate || demoBooking.scheduledTime || demoBooking.productLabel.trim(),
    );
    if (hasDemoBooking && !canBookDemo) {
      toast.error("You do not have permission to book a demo for this deal.");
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
    const values: ActivityValues = {
      submissionKey,
      callsMade: Number(counts.callsMade),
      demosGiven: Number(counts.demosGiven),
      note,
      demoBooking: hasDemoBooking
        ? { ...demoBooking, productLabel: demoBooking.productLabel.trim() }
        : undefined,
    };
    if (
      [values.callsMade, values.demosGiven].some(
        (value) => !Number.isSafeInteger(value) || value < 0,
      )
    ) {
      toast.error("Use non-negative whole numbers for activity counts.");
      return;
    }
    if (!values.callsMade && !values.demosGiven && !values.demoBooking && !note.trim()) {
      toast.error("Add activity, book a demo, or enter a note before saving.");
      return;
    }
    setIsSaving(true);
    try {
      const result = await onLogActivity(values);
      setSubmissionKey(crypto.randomUUID());
      setCounts(emptyCounts);
      setDemoBooking(emptyDemoBooking);
      setNote("");
      toast.success("Deal activity logged", {
        description: result.scheduledDemoId
          ? result.confirmationSkippedReason
            ? `The demo was added to Demos and Calendar. No confirmation email was sent: ${result.confirmationSkippedReason}`
            : `The demo was added to Demos and Calendar. Its confirmation email is queued for ${deal.contactEmail}.`
          : `Added to ${result.userName}'s activity for ${result.activityDate}.`,
      });
    } catch (error) {
      toast.error("Activity not saved", {
        description:
          readableErrorMessage(error, "The deal activity could not be saved."),
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-[680px]">
        <SheetHeader>
          <div className="text-xs font-semibold uppercase text-muted-foreground">Deal</div>
          <SheetTitle className="text-xl font-semibold">{deal.account}</SheetTitle>
        </SheetHeader>
        <div className="mt-4 flex flex-wrap gap-2">
          {taskAction}
          {onCreateQuote ? (
            <Button type="button" className="gap-2" onClick={onCreateQuote}>
              <FileText className="h-4 w-4" />
              Create quote
            </Button>
          ) : null}
          {whatsAppUrl ? (
            <Button className="gap-2 bg-[#25D366] text-white hover:bg-[#20bd5a]" asChild>
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (canEdit) void onWhatsAppContact?.().catch(() => undefined);
                }}
              >
                <MessageCircle className="h-4 w-4" />
                Chat on WhatsApp
              </a>
            </Button>
          ) : (
            <Button
              className="gap-2"
              variant="outline"
              disabled
              title="No valid linked contact phone number is available."
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp unavailable
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            onClick={() => setIsEmailOpen(true)}
            disabled={!canEdit || !hasValidEmail}
            title={hasValidEmail ? undefined : "Add a valid contact email to this deal."}
          >
            <Mail className="h-4 w-4" />
            Create an Email
          </Button>
          <Button
            type="button"
            variant="outline"
            className="gap-2"
            onClick={onViewQuotes}
            disabled={linkedQuotesLoading || linkedQuoteCount === 0}
          >
            {linkedQuotesLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {linkedQuotesLoading
              ? "Loading quotes"
              : linkedQuoteCount === 0
                ? "No linked quote"
                : (viewDocumentsLabel ?? "View quote")}
          </Button>
        </div>

        <section className="mt-6 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">Activity logged for this deal</h3>
            <p className="text-xs text-muted-foreground">
              These saved totals remain with this deal when you close and reopen it.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <ActivityTotal label="Calls made" value={activity?.totals.callsMade} />
            <div className="rounded-lg border bg-background p-3">
              <p className="text-xs text-muted-foreground">Demos booked</p>
              <p className="mt-1 font-semibold">
                {activity?.nextDemo
                  ? `${activity.nextDemo.scheduledDate} ${activity.nextDemo.scheduledTime}`
                  : "No upcoming demo"}
              </p>
              <p className="text-xs text-muted-foreground">
                {activity?.totals.demosBooked ?? 0} booked in total
              </p>
            </div>
            <ActivityTotal label="Demos completed" value={activity?.totals.demosGiven} />
          </div>
        </section>

        {canEdit ? (
          <form
            className="mt-4 space-y-4 rounded-lg border bg-muted/20 p-4"
            onSubmit={(event) => void handleSubmit(event)}
          >
            <div>
              <h3 className="text-sm font-semibold">Add activity</h3>
              <p className="text-xs text-muted-foreground">
                These amounts will be added to {currentUserName}&apos;s totals for today.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <CountField
                id="deal-activity-calls"
                label="Calls made"
                value={counts.callsMade}
                onChange={(value) => setCounts((current) => ({ ...current, callsMade: value }))}
              />
            </div>
            <fieldset
              className="space-y-3 rounded-lg border bg-background p-4"
              disabled={!canBookDemo}
            >
              <div>
                <legend className="text-sm font-semibold">Book a demo</legend>
                <p className="text-xs text-muted-foreground">
                  Confirmation email:{" "}
                  {hasValidEmail ? deal.contactEmail : "No contact email — the demo is booked without a confirmation email."}
                </p>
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
                <Field label="Demo date" id="deal-demo-date">
                  <Input
                    id="deal-demo-date"
                    type="date"
                    value={demoBooking.scheduledDate}
                    onChange={(e) =>
                      setDemoBooking((c) => ({ ...c, scheduledDate: e.target.value }))
                    }
                  />
                </Field>
                <Field label="Demo time" id="deal-demo-time">
                  <Input
                    id="deal-demo-time"
                    type="time"
                    value={demoBooking.scheduledTime}
                    onChange={(e) =>
                      setDemoBooking((c) => ({ ...c, scheduledTime: e.target.value }))
                    }
                  />
                </Field>
                <div className="space-y-2">
                  <Label htmlFor="deal-demo-type">Demo type</Label>
                  <Select
                    value={demoBooking.type}
                    onValueChange={(type) => setDemoBooking((c) => ({ ...c, type }))}
                  >
                    <SelectTrigger id="deal-demo-type">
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
                <Field label="Product" id="deal-demo-product">
                  <Input
                    id="deal-demo-product"
                    value={demoBooking.productLabel}
                    maxLength={200}
                    placeholder="Product being demonstrated"
                    onChange={(e) =>
                      setDemoBooking((c) => ({ ...c, productLabel: e.target.value }))
                    }
                  />
                </Field>
              </div>
            </fieldset>
            <div className="space-y-2">
              <div className="flex justify-between gap-3">
                <Label htmlFor="deal-activity-note">Notes</Label>
                <span className="text-xs text-muted-foreground">
                  {note.length.toLocaleString()} / 10,000
                </span>
              </div>
              <Textarea
                id="deal-activity-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={10_000}
                rows={5}
                placeholder="Add notes about this deal interaction."
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={isSaving}>
                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {isSaving ? "Saving..." : "Save activity"}
              </Button>
            </div>
          </form>
        ) : null}

        <section className="mt-6 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">Activity history</h3>
            <span className="text-xs text-muted-foreground">{activity?.totalEntries ?? 0}</span>
          </div>
          {activity === undefined ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Loading saved activity...
            </p>
          ) : activity.entries.length ? (
            <div className="max-h-72 space-y-3 overflow-y-auto rounded-lg border p-3">
              {activity.entries.map((entry) => (
                <article key={entry.id} className="border-b pb-3 last:border-b-0 last:pb-0">
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span>{entry.userName}</span>
                    <time dateTime={entry.createdAt}>
                      {new Date(entry.createdAt).toLocaleString("en-ZA")}
                    </time>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {entry.callsMade ? (
                      <Badge variant="secondary">{entry.callsMade} calls</Badge>
                    ) : null}
                    {entry.demosBooked ? (
                      <Badge variant="secondary">
                        Demo booked
                        {entry.demoScheduledDate
                          ? ` for ${entry.demoScheduledDate} ${entry.demoScheduledTime}`
                          : ""}
                      </Badge>
                    ) : null}
                    {entry.demosGiven ? (
                      <Badge variant="secondary">{entry.demosGiven} demos given</Badge>
                    ) : null}
                    {!entry.callsMade && !entry.demosBooked && !entry.demosGiven ? (
                      <Badge variant="outline">Note added</Badge>
                    ) : null}
                  </div>
                  {entry.confirmationEmail ? (
                    <div className="mt-2 space-y-1 text-sm">
                      <p>
                        {entry.confirmationEmail.status === "sent"
                          ? "Email sent"
                          : entry.confirmationEmail.status === "failed"
                            ? "Email failed"
                            : "Email pending"}{" "}
                        ? {entry.confirmationEmail.recipientEmail}
                      </p>
                      {entry.confirmationEmail.error ? (
                        <p className="text-xs text-destructive">{entry.confirmationEmail.error}</p>
                      ) : null}
                      {canBookDemo &&
                      canEdit &&
                      entry.canRetryConfirmation &&
                      entry.scheduledDemoId ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={retryingDemoId === entry.scheduledDemoId}
                          onClick={async () => {
                            const demoId = entry.scheduledDemoId!;
                            setRetryingDemoId(demoId);
                            try {
                              const result = await retryConfirmation({ demoId: demoId as never });
                              toast.success(
                                result.queued
                                  ? "Confirmation email queued"
                                  : "Email is already queued or sent",
                              );
                            } catch (error) {
                              toast.error(
                                readableErrorMessage(error, "Could not retry email."),
                              );
                            } finally {
                              setRetryingDemoId(null);
                            }
                          }}
                        >
                          Retry email
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  {entry.note ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{entry.note}</p>
                  ) : null}
                </article>
              ))}
              {activity.hasMore ? (
                <p className="text-center text-xs text-muted-foreground">
                  Showing the 100 most recent entries.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No activity has been logged for this deal yet.
            </p>
          )}
        </section>

        <DealInformationEditor deal={deal} canEdit={canEditDetails} onUpdate={onUpdateDeal} />
        <DealEmailDialog
          target={{
            id: deal.id,
            contactName: deal.contactName,
            account: deal.account,
            email: deal.contactEmail,
          }}
          open={isEmailOpen}
          onOpenChange={setIsEmailOpen}
        />
      </SheetContent>
    </Sheet>
  );
}

type DealInformationValues = {
  name: string;
  account: string;
  contactName: string;
  contactEmail: string;
  stage: string;
  status: string;
  value: string;
  probability: string;
  closeDate: string;
  owner: string;
  leadSource: string;
  lossReason: string;
  description: string;
  quantity: string;
};

function dealInformationValues(deal: Deal): DealInformationValues {
  return {
    name: deal.name,
    account: deal.account,
    contactName: deal.contactName,
    contactEmail: deal.contactEmail,
    stage: deal.stage,
    status: deal.status,
    value: `${deal.value}`,
    probability: `${deal.probability}`,
    closeDate: deal.closeDate,
    owner: deal.owner,
    leadSource: deal.leadSource,
    lossReason: deal.lossReason,
    description: deal.description,
    quantity: `${deal.quantity}`,
  };
}

function DealInformationEditor({
  deal,
  canEdit,
  onUpdate,
}: {
  deal: Deal;
  canEdit: boolean;
  onUpdate: (values: UpsertDealCommand) => Promise<void>;
}) {
  const { can } = useSession();
  const canEditLead = can("leads", "edit");
  const owners = useAssignableLeadOwners(canEditLead);
  const [leadDetails, setLeadDetails] = useState(deal.leadDetails ?? {});
  const [ownerUserId, setOwnerUserId] = useState(deal.ownerUserId ?? "");
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [values, setValues] = useState(() => dealInformationValues(deal));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isEditing) {
      setValues(dealInformationValues(deal));
      setLeadDetails(deal.leadDetails ?? {});
      setOwnerUserId(deal.ownerUserId ?? "");
    }
  }, [deal, isEditing]);

  function setField(name: keyof DealInformationValues, value: string) {
    setValues((current) => ({ ...current, [name]: value }));
    if (errors[name]) setErrors((current) => ({ ...current, [name]: "" }));
  }

  function setStage(stage: DealStage) {
    setValues((current) => {
      const classification = classificationForStage(stage, current.status as DealStatus);
      return {
        ...current,
        stage: classification.stage,
        status: classification.status,
        probability: String(classification.probability),
      };
    });
  }

  function setStatus(status: DealStatus) {
    setValues((current) => {
      const classification = classificationForStatus(status, current.stage as DealStage);
      return {
        ...current,
        stage: classification.stage,
        status: classification.status,
        probability: String(classification.probability),
      };
    });
  }

  function startEditing() {
    setLeadDetails(deal.leadDetails ?? {});
    setOwnerUserId(deal.ownerUserId ?? "");
    setValues(dealInformationValues(deal));
    setErrors({});
    setIsEditing(true);
  }

  function cancelEditing() {
    setLeadDetails(deal.leadDetails ?? {});
    setOwnerUserId(deal.ownerUserId ?? "");
    setValues(dealInformationValues(deal));
    setErrors({});
    setIsEditing(false);
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!values.name.trim()) nextErrors.name = "Deal name is required.";
    if (!values.account.trim()) nextErrors.account = "Account is required.";
    if (
      values.contactEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.contactEmail.trim())
    ) {
      nextErrors.contactEmail = "Enter a valid email address.";
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }

    setIsSaving(true);
    try {
      await onUpdate({
        ...values,
        leadDetails: canEditLead ? leadDetails : undefined,
        ownerUserId: canEditLead ? ownerUserId : undefined,
        productId: deal.productId ?? "",
      });
      setIsEditing(false);
      toast.success("Deal updated", { description: `${values.name.trim()} was updated.` });
    } catch (error) {
      toast.error("Update failed", {
        description: readableErrorMessage(error, "The deal could not be updated."),
      });
    } finally {
      setIsSaving(false);
    }
  }

  const details = [
    ["Deal", deal.name],
    ["Company", deal.account],
    ["Contact's Name", deal.contactName],
    ["Email", deal.contactEmail],
    ["Stage", deal.stage],
    ["Status", deal.status],
    ["Value", formatCurrency(deal.value)],
    ["Probability", `${deal.probability}%`],
    ["Close date", deal.closeDate],
    ["Lead Owner", deal.owner],
    ["Lead source", deal.leadSource],
    ["Last contact", deal.lastActivityAt ? new Date(deal.lastActivityAt).toLocaleString("en-ZA") : ""],
    ["Loss reason", deal.lossReason],
    ["Description", deal.description],
    ["Quantity", `${deal.quantity}`],
    ...dealLeadFields.map((field) => [field.label, deal.leadDetails?.[field.name] ?? ""]),
  ];

  return (
    <section className="mt-8 space-y-4 rounded-lg border bg-background p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Deal information</h3>
          <p className="text-xs text-muted-foreground">
            Update the opportunity, pipeline stage, status, probability, and follow-up plan.
          </p>
        </div>
        {canEdit && !isEditing ? (
          <Button type="button" size="sm" variant="outline" onClick={startEditing}>
            <Pencil className="mr-2 h-4 w-4" />
            Edit deal
          </Button>
        ) : null}
      </div>

      {isEditing ? (
        <form className="space-y-4" onSubmit={(event) => void saveDetails(event)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <EditField label="Deal" id="deal-detail-name" error={errors.name}>
              <Input
                id="deal-detail-name"
                value={values.name}
                onChange={(event) => setField("name", event.target.value)}
              />
            </EditField>
            <EditField label="Company" id="deal-detail-account" error={errors.account}>
              <Input
                id="deal-detail-account"
                disabled={!canEditLead}
                value={values.account}
                onChange={(event) => setField("account", event.target.value)}
              />
            </EditField>
            <EditField label="Contact's Name" id="deal-detail-contact">
              <Input
                id="deal-detail-contact"
                disabled={!canEditLead}
                value={values.contactName}
                onChange={(event) => setField("contactName", event.target.value)}
              />
            </EditField>
            <EditField label="Email" id="deal-detail-contact-email" error={errors.contactEmail}>
              <Input
                id="deal-detail-contact-email"
                disabled={!canEditLead}
                type="email"
                value={values.contactEmail}
                onChange={(event) => setField("contactEmail", event.target.value)}
              />
            </EditField>
            <DealLeadFields
              prefix="deal-detail-lead"
              values={leadDetails}
              disabled={!canEditLead}
              onChange={(name, value) =>
                setLeadDetails((current) => ({ ...current, [name]: value }))
              }
            />
            <EditField label="Stage" id="deal-detail-stage">
              <Select value={values.stage} onValueChange={(value) => setStage(value as DealStage)}>
                <SelectTrigger id="deal-detail-stage">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_PIPELINE_STAGES.map((stage) => (
                    <SelectItem key={stage} value={stage} disabled={!isManualStageChoice(stage, deal.stage)}>
                      {dealStageLabel(stage)} ({DEAL_STAGE_PROBABILITY[stage]}%)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EditField>
            <EditField label="Status" id="deal-detail-status">
              <Select
                value={values.status}
                onValueChange={(value) => setStatus(value as DealStatus)}
              >
                <SelectTrigger id="deal-detail-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEAL_STATUSES.map((status) => (
                    <SelectItem key={status} value={status} disabled={!isManualStatusChoice(status, deal.status)}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </EditField>
            <EditField label="Value (ZAR)" id="deal-detail-value">
              <Input
                id="deal-detail-value"
                disabled={Boolean(deal.sourceQuoteId)}
                type="number"
                min={0}
                value={values.value}
                onChange={(event) => setField("value", event.target.value)}
              />
              {deal.sourceQuoteId && (
                <p className="text-xs text-muted-foreground">Value comes from the linked quote.</p>
              )}
            </EditField>
            <EditField label="Probability" id="deal-detail-probability">
              <Input
                id="deal-detail-probability"
                value={`${values.probability}%`}
                readOnly
                disabled
              />
            </EditField>
            <EditField label="Close date" id="deal-detail-close-date">
              <Input
                id="deal-detail-close-date"
                type="date"
                value={values.closeDate}
                onChange={(event) => setField("closeDate", event.target.value)}
              />
            </EditField>
            <EditField label="Lead Owner" id="deal-detail-owner">
              <DealOwnerSelect
                id="deal-detail-owner"
                value={ownerUserId}
                legacyName={values.owner}
                owners={owners.owners.map((owner) => ({ ...owner, id: String(owner.id) }))}
                disabled={!canEditLead || owners.isLoading}
                onChange={setOwnerUserId}
              />
            </EditField>
            <EditField label="Lead source" id="deal-detail-lead-source">
              <Input
                id="deal-detail-lead-source"
                disabled={!canEditLead}
                value={values.leadSource}
                onChange={(event) => setField("leadSource", event.target.value)}
              />
            </EditField>
            <EditField label="Loss reason" id="deal-detail-loss-reason">
              <LossReasonSelect
                id="deal-detail-loss-reason"
                value={values.lossReason}
                original={deal.lossReason}
                onChange={(value) => setField("lossReason", value)}
              />
            </EditField>
            <EditField label="Quantity" id="deal-detail-quantity">
              <Input
                id="deal-detail-quantity"
                type="number"
                min={1}
                value={values.quantity}
                onChange={(event) => setField("quantity", event.target.value)}
              />
            </EditField>
            <div className="sm:col-span-2">
              {/* A lead-linked Deal shows its Lead's read-only source details; notes go in Lead notes. */}
              <EditField
                label={deal.sourceLeadId ? "Lead source details" : "Description"}
                id="deal-detail-description"
              >
                <Textarea
                  id="deal-detail-description"
                  disabled={!canEditLead || Boolean(deal.sourceLeadId)}
                  readOnly={Boolean(deal.sourceLeadId)}
                  rows={4}
                  value={values.description}
                  onChange={(event) => setField("description", event.target.value)}
                />
              </EditField>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={cancelEditing} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {isSaving ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label} className="space-y-2">
              <Label>{label}</Label>
              <Input value={value || "-"} readOnly />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function EditField({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function ActivityTotal({ label, value }: { label: string; value?: number }) {
  return (
    <div className="rounded-lg border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value ?? "—"}</p>
    </div>
  );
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
        min={0}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
