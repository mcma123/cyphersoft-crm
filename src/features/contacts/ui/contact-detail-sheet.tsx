import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { CalendarDays, Mail, MessageCircle, Phone, TrendingUp, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { RecordEmailDialog, type RecordEmailValues } from "@/features/emails/ui/record-email-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import {
  CONTACT_POSITIONS,
  DECISION_ROLES,
  INFLUENCE_LEVELS,
  PREFERRED_COMMUNICATION_METHODS,
  RELATIONSHIP_STRENGTHS,
} from "@/features/contacts/domain/contact";
import { DEMO_TYPES } from "@/features/demos/domain/demo";
import { getLeadWhatsAppUrl } from "@/features/leads/domain/whatsapp";
import { contactWhatsAppNumbers } from "../../../../convex/contactActivity.lib";
import {
  useContactActivityHistory,
  type ContactActivityValues,
  type ContactEditValues,
  type ContactRow,
} from "./use-contacts-page";
import { CallActions } from "@/features/calling/ui/call-button";

const NONE = "__none__";

type Option = { value: string; label: string };

function editValuesFor(contact: ContactRow, ownerValue: string): ContactEditValues {
  return {
    fullName: contact.fullName,
    title: contact.title ?? "",
    position: contact.position,
    department: contact.department ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    mobile: contact.mobile ?? "",
    whatsapp: contact.whatsapp ?? "",
    preferredCommunicationMethod: contact.preferredCommunicationMethod ?? "",
    relationshipStrength: contact.relationshipStrength ?? "",
    organizationId: contact.organizationId ?? "",
    ownerUserId: ownerValue,
    decisionRole: contact.decisionRole ?? "",
    influenceLevel: contact.influenceLevel ?? "",
    isPrimaryForOrganization: contact.isPrimaryForOrganization,
    emailOptOut: contact.emailOptOut,
    notes: contact.notes ?? "",
  };
}

function formatTimestamp(value: string) {
  return new Date(value).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" });
}

const emptyBooking = { scheduledDate: "", scheduledTime: "", type: "Online", productLabel: "" };

// Contact drawer: lead-style actions (WhatsApp, email, meeting, task), editable details,
// activity with demo booking, and attributed notes.
export function ContactDetailSheet({
  contact,
  open,
  onOpenChange,
  canEdit,
  canBookDemo,
  ownerOptions,
  ownerValue,
  organizationOptions,
  meetingAction,
  taskAction,
  onSave,
  onLogActivity,
  onWhatsApp,
  onSendEmail,
  onContactLeft,
  onConvertToLead,
}: {
  contact: ContactRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  canBookDemo: boolean;
  ownerOptions: Option[];
  ownerValue: string;
  organizationOptions: Array<{ id: string; name: string }>;
  meetingAction?: ReactNode;
  taskAction?: ReactNode;
  onSave: (values: ContactEditValues) => Promise<void>;
  onLogActivity: (values: ContactActivityValues) => Promise<unknown>;
  onWhatsApp: () => Promise<void>;
  onSendEmail: (values: RecordEmailValues) => Promise<{ recipientEmail: string }>;
  onContactLeft?: () => void;
  /** Shown when the user can create leads; the page confirms and runs the conversion. */
  onConvertToLead?: () => void;
}) {
  const isArchived = Boolean(contact.archivedAt);
  const editable = canEdit && !isArchived;
  const history = useContactActivityHistory(contact.id, open);
  const [values, setValues] = useState<ContactEditValues>(() => editValuesFor(contact, ownerValue));
  const [isSaving, setIsSaving] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [callsMade, setCallsMade] = useState("0");
  // Demos completed are counted from completed demos; the form no longer takes a number.
  const demosGiven = "0";
  const [note, setNote] = useState("");
  const [booking, setBooking] = useState(emptyBooking);
  const [isLogging, setIsLogging] = useState(false);

  useEffect(() => {
    setValues(editValuesFor(contact, ownerValue));
    // Reset the draft when another contact opens or the saved record changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact.id, contact.updatedAt, ownerValue]);

  useEffect(() => {
    setCallsMade("0");
    setNote("");
    setBooking(emptyBooking);
  }, [contact.id]);

  const whatsAppUrl = getLeadWhatsAppUrl(contactWhatsAppNumbers(contact));
  const email = contact.email?.trim() ?? "";
  const emailBlocked = !email
    ? "This contact has no email address."
    : contact.emailOptOut
      ? "This contact opted out of email."
      : !editable
        ? isArchived
          ? "Restore this contact before emailing."
          : "You do not have permission to email this contact."
        : null;
  const set = <K extends keyof ContactEditValues>(key: K) => (value: ContactEditValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!values.fullName.trim()) {
      toast.error("Full name is required.");
      return;
    }
    if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      toast.error("Enter a valid email address.");
      return;
    }
    setIsSaving(true);
    try {
      await onSave(values);
      toast.success("Contact updated", { description: values.fullName.trim() });
    } catch (error) {
      toast.error("Contact not saved", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setIsSaving(false);
    }
  }

  const bookingStarted = Object.entries(booking).some(([key, value]) => key !== "type" && value.trim());

  // One call from the Call / Log call buttons; the note carries the outcome.
  async function handleLogCall(callNote: string) {
    try {
      await onLogActivity({ callsMade: 1, demosGiven: 0, note: callNote });
      toast.success("Call logged");
      return true;
    } catch (error) {
      toast.error("Call not logged", { description: readableErrorMessage(error, "Please try again.") });
      return false;
    }
  }

  async function handleLogActivity(event: FormEvent) {
    event.preventDefault();
    if (bookingStarted && (!booking.scheduledDate || !booking.scheduledTime || !booking.productLabel.trim())) {
      toast.error("Complete the demo date, time, and product, or clear them.");
      return;
    }
    setIsLogging(true);
    try {
      await onLogActivity({
        callsMade: Number(callsMade) || 0,
        demosGiven: Number(demosGiven) || 0,
        note,
        demoBooking: bookingStarted ? { ...booking, productLabel: booking.productLabel.trim() } : undefined,
      });
      toast.success(bookingStarted ? "Activity saved and demo booked" : "Activity saved");
      setCallsMade("0");
      setNote("");
      setBooking(emptyBooking);
    } catch (error) {
      toast.error("Activity not saved", { description: readableErrorMessage(error, "Please try again.") });
    } finally {
      setIsLogging(false);
    }
  }

  const selectField = (
    key: keyof ContactEditValues,
    label: string,
    options: readonly string[] | Option[],
    allowNone = true,
  ) => {
    const normalized: Option[] = (options as Array<string | Option>).map((option) =>
      typeof option === "string" ? { value: option, label: option } : option,
    );
    const current = String(values[key] ?? "");
    return (
      <div className="grid gap-1.5">
        <Label>{label}</Label>
        <Select
          value={current || (allowNone ? NONE : "")}
          onValueChange={(value) => set(key)((value === NONE ? "" : value) as never)}
          disabled={!editable}
        >
          <SelectTrigger className="h-9">
            <SelectValue placeholder={`Select ${label.toLowerCase()}`} />
          </SelectTrigger>
          <SelectContent>
            {allowNone ? <SelectItem value={NONE}>Not set</SelectItem> : null}
            {normalized.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  };

  const textField = (key: keyof ContactEditValues, label: string, type = "text") => (
    <div className="grid gap-1.5">
      <Label htmlFor={`contact-${key}`}>{label}</Label>
      <Input
        id={`contact-${key}`}
        type={type}
        value={String(values[key] ?? "")}
        disabled={!editable}
        onChange={(event) => set(key)(event.target.value as never)}
      />
    </div>
  );

  const nextDemo = history?.totals.nextDemo;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contact</div>
          <SheetTitle className="flex flex-wrap items-center gap-2">
            {contact.fullName}
            {contact.isPrimaryForOrganization ? <Badge variant="secondary">Primary contact</Badge> : null}
            {isArchived ? <Badge variant="outline">Archived</Badge> : null}
          </SheetTitle>
          <SheetDescription>
            {[contact.title ?? contact.position, contact.organizationName, `Owner: ${contact.ownerName}`]
              .filter(Boolean)
              .join(" · ")}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-5 space-y-6">
          <div className="flex flex-wrap gap-2">
            {whatsAppUrl && editable ? (
              <Button asChild className="gap-2 bg-[#25D366] text-white hover:bg-[#1ebe5b]">
                <a
                  href={whatsAppUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => {
                    void onWhatsApp().catch(() => undefined);
                  }}
                >
                  <MessageCircle className="h-4 w-4" /> Chat on WhatsApp
                </a>
              </Button>
            ) : (
              <Button disabled className="gap-2" title={whatsAppUrl ? "Restore or get edit access first." : "No usable mobile or phone number."}>
                <MessageCircle className="h-4 w-4" /> Chat on WhatsApp
              </Button>
            )}
            <Button
              variant="outline"
              className="gap-2"
              disabled={Boolean(emailBlocked)}
              title={emailBlocked ?? undefined}
              onClick={() => setEmailOpen(true)}
            >
              <Mail className="h-4 w-4" /> Create an Email
            </Button>
            <CallActions
              numbers={[
                { label: "Mobile", value: contact.mobile },
                { label: "Phone", value: contact.phone },
              ]}
              recordName={contact.fullName}
              disabled={!editable}
              disabledReason="Restore or get edit access first."
              onLogCall={handleLogCall}
            />
            {editable ? meetingAction : null}
            {editable ? taskAction : null}
            {editable && contact.organizationId && onContactLeft ? (
              <Button variant="outline" className="gap-2" onClick={onContactLeft}>
                <UserMinus className="h-4 w-4" /> Contact left
              </Button>
            ) : null}
            {onConvertToLead && !isArchived ? (
              <Button
                variant="outline"
                className="gap-2"
                disabled={!email}
                title={email ? "Create a lead from this contact" : "Add an email address before converting to a lead."}
                onClick={onConvertToLead}
              >
                <UserPlus className="h-4 w-4" /> Convert to lead
              </Button>
            ) : null}
            <Button variant="ghost" className="gap-2" asChild>
              <a href={`/forecast?importSource=contact&sourceId=${encodeURIComponent(contact.id)}`}>
                <TrendingUp className="h-4 w-4" /> Add to Forecast
              </a>
            </Button>
          </div>
          {emailBlocked && email ? <p className="text-xs text-muted-foreground">{emailBlocked}</p> : null}
          {isArchived ? (
            <Card className="border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              This contact is archived. Restore it before editing, emailing, or logging activity.
            </Card>
          ) : null}

          <form className="space-y-3" onSubmit={handleSave}>
            <h3 className="text-sm font-semibold">Contact information</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {textField("fullName", "Full name")}
              {textField("title", "Title")}
              {selectField("position", "Position", CONTACT_POSITIONS, false)}
              {textField("department", "Department")}
              {textField("email", "Email", "email")}
              {textField("phone", "Phone", "tel")}
              {textField("mobile", "Mobile", "tel")}
              {textField("whatsapp", "WhatsApp", "tel")}
              {selectField("preferredCommunicationMethod", "Preferred communication", PREFERRED_COMMUNICATION_METHODS)}
              {selectField("relationshipStrength", "Relationship", RELATIONSHIP_STRENGTHS)}
              {selectField("decisionRole", "Decision role", DECISION_ROLES)}
              {selectField("influenceLevel", "Influence", INFLUENCE_LEVELS)}
              {selectField("ownerUserId", "Owner", ownerOptions, false)}
              {selectField(
                "organizationId",
                "Organization",
                organizationOptions.map((organization) => ({ value: organization.id, label: organization.name })),
                false,
              )}
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={values.isPrimaryForOrganization}
                  disabled={!editable || !values.organizationId}
                  onCheckedChange={(checked) => set("isPrimaryForOrganization")(checked === true)}
                />
                Primary contact for the organization
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={values.emailOptOut}
                  disabled={!editable}
                  onCheckedChange={(checked) => set("emailOptOut")(checked === true)}
                />
                Opted out of email
              </label>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="contact-notes">Background notes</Label>
              <Textarea
                id="contact-notes"
                rows={3}
                value={values.notes}
                disabled={!editable}
                onChange={(event) => set("notes")(event.target.value)}
              />
            </div>
            {editable ? (
              <div className="flex justify-end">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? "Saving..." : "Save contact"}
                </Button>
              </div>
            ) : null}
          </form>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Activity logged for this contact</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Calls made</div>
                <div className="text-2xl font-semibold">{history?.totals.callsMade ?? 0}</div>
              </Card>
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Demos booked</div>
                <div className="text-sm font-semibold">
                  {nextDemo ? `${nextDemo.scheduledDate} ${nextDemo.scheduledTime}` : "No upcoming demo"}
                </div>
                <div className="text-xs text-muted-foreground">{history?.totals.demosBooked ?? 0} booked in total</div>
              </Card>
              <Card className="p-3">
                <div className="text-xs text-muted-foreground">Demos completed</div>
                <div className="text-2xl font-semibold">{history?.totals.demosGiven ?? 0}</div>
              </Card>
            </div>
          </section>

          {editable ? (
            <form className="space-y-3 rounded-lg border p-4" onSubmit={handleLogActivity}>
              <div>
                <h3 className="text-sm font-semibold">Add activity</h3>
                <p className="text-xs text-muted-foreground">These amounts are added to your totals for today.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="contact-calls">Calls made</Label>
                  <Input id="contact-calls" type="number" min={0} value={callsMade} onChange={(event) => setCallsMade(event.target.value)} />
                </div>
              </div>
              <fieldset className="space-y-3 rounded-lg border p-3" disabled={!canBookDemo || !contact.organizationId}>
                <legend className="px-1 text-sm font-semibold">
                  <CalendarDays className="mr-1 inline h-4 w-4" /> Book a demo
                </legend>
                {!contact.organizationId ? (
                  <p className="text-xs text-muted-foreground">Link this contact to an organization to book a demo.</p>
                ) : !canBookDemo ? (
                  <p className="text-xs text-muted-foreground">You need Demos edit access to book demos.</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    The demo appears in Demos and Calendar for {contact.organizationName ?? "the organization"} with a 24-hour reminder.
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="contact-demo-date">Demo date</Label>
                    <Input id="contact-demo-date" type="date" value={booking.scheduledDate} onChange={(event) => setBooking((current) => ({ ...current, scheduledDate: event.target.value }))} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="contact-demo-time">Demo time</Label>
                    <Input id="contact-demo-time" type="time" value={booking.scheduledTime} onChange={(event) => setBooking((current) => ({ ...current, scheduledTime: event.target.value }))} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label>Demo type</Label>
                    <Select value={booking.type} onValueChange={(value) => setBooking((current) => ({ ...current, type: value }))}>
                      <SelectTrigger className="h-9">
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
                  <div className="grid gap-1.5">
                    <Label htmlFor="contact-demo-product">Product</Label>
                    <Input id="contact-demo-product" placeholder="Product being demonstrated" value={booking.productLabel} onChange={(event) => setBooking((current) => ({ ...current, productLabel: event.target.value }))} />
                  </div>
                </div>
              </fieldset>
              <div className="grid gap-1.5">
                <Label htmlFor="contact-activity-note">Notes</Label>
                <Textarea id="contact-activity-note" rows={4} maxLength={10_000} placeholder="What was discussed, next steps..." value={note} onChange={(event) => setNote(event.target.value)} />
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={isLogging}>
                  {isLogging ? "Saving..." : "Save activity"}
                </Button>
              </div>
            </form>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Activity history and notes</h3>
            {history === undefined ? (
              <p className="text-sm text-muted-foreground">Loading...</p>
            ) : history.entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity or notes yet.</p>
            ) : (
              history.entries.map((entry) => (
                <Card key={entry.id} className="space-y-1.5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{entry.userName}</span>
                    <span>{formatTimestamp(entry.createdAt)}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {entry.callsMade ? (
                      <Badge variant="secondary" className="gap-1">
                        <Phone className="h-3 w-3" /> {entry.callsMade} call{entry.callsMade === 1 ? "" : "s"}
                      </Badge>
                    ) : null}
                    {entry.demosBooked ? (
                      <Badge variant="secondary">
                        Demo booked {entry.demoScheduledDate} {entry.demoScheduledTime}
                      </Badge>
                    ) : null}
                    {entry.demosGiven ? (
                      <Badge variant="secondary">
                        {entry.demosGiven} demo{entry.demosGiven === 1 ? "" : "s"} given
                      </Badge>
                    ) : null}
                  </div>
                  {entry.note ? <p className="whitespace-pre-wrap text-sm">{entry.note}</p> : null}
                </Card>
              ))
            )}
          </section>
        </div>

        {email ? (
          <RecordEmailDialog
            recipient={{
              email,
              name: contact.fullName,
              company: contact.organizationName ?? "",
            }}
            sourceNoun="contact"
            initialSubject={`Regarding ${contact.organizationName ?? contact.fullName}`}
            open={emailOpen}
            onOpenChange={setEmailOpen}
            onSend={onSendEmail}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
