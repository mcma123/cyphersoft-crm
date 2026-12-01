import { useEffect, useState, type FormEvent } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SearchSelect } from "@/components/search-select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import { useSession } from "@/lib/use-session";
import {
  AttendeePicker,
  peopleToAttendeeArgs,
  type AttendeePerson,
} from "@/features/calendar/ui/attendee-picker";
import {
  demoMeetingTitle,
  emptyOnlineMeetingDraft,
  isOnlineMeetingDraftReady,
  OnlineMeetingFields,
  useDemoMeetingProviders,
  type OnlineMeetingDraft,
} from "./demo-online-meeting";

type OrganizationOption = { id: string; name: string };

type Opportunity = {
  kind: "lead" | "deal";
  id: string;
  title: string;
  subtitle: string;
  organizationId: string | null;
  organizationName: string | null;
  /** Account/company name; suggested when a record with no organization yet needs one created. */
  accountName?: string;
  contactName: string;
  email: string | null;
};

export type ScheduleDemoInput = {
  organizationId: string;
  sourceLeadId?: string;
  sourceDealId?: string;
  salespersonUserId: string;
  scheduledDate: string;
  scheduledTime: string;
  type: string;
  productLabel: string;
  attendeeLabels: string[];
  nextAction: string;
  followUpDate: string;
  notes: string;
};

export type RecordCompletedDemoInput = ScheduleDemoInput & { outcome: string };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizations: OrganizationOption[];
  types: readonly string[];
  ownerOptions: Array<{ value: string; label: string }>;
  currentOwnerId: string;
  onSchedule: (input: ScheduleDemoInput) => Promise<{ demoId: string }>;
  // "completed" records an impromptu demo that already happened (no booking or meeting).
  mode?: "schedule" | "completed";
  outcomes?: readonly string[];
  today?: string;
  // Completed mode: the date to start on (e.g. a past day clicked on the Calendar); defaults to today.
  initialDate?: string | null;
  onRecordCompleted?: (input: RecordCompletedDemoInput) => Promise<{ demoId: string }>;
};

const emptyForm = {
  salespersonUserId: "",
  scheduledDate: "",
  scheduledTime: "",
  type: "",
  productLabel: "",
  attendeeLabels: "",
  nextAction: "",
  followUpDate: "",
  notes: "",
  outcome: "",
};

// Schedule demo: pick an organization, then the Lead or Deal the demo is for (searchable, with inline
// creation), and for Online demos book the Google Meet / Zoom meeting in the same save.
export function ScheduleDemoDialog({
  open,
  onOpenChange,
  organizations,
  types,
  ownerOptions,
  currentOwnerId,
  onSchedule,
  mode = "schedule",
  outcomes = [],
  today,
  initialDate,
  onRecordCompleted,
}: Props) {
  const completedMode = mode === "completed";
  const { can } = useSession();
  const [organization, setOrganization] = useState<OrganizationOption | null>(null);
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [meetingDraft, setMeetingDraft] = useState<OnlineMeetingDraft>(emptyOnlineMeetingDraft());
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createOrganizationOpen, setCreateOrganizationOpen] = useState(false);
  // Prefills Create organization when a picked lead/deal has no organization yet (e.g. "Eagle house").
  const [newOrganizationName, setNewOrganizationName] = useState("");
  const [createLeadOpen, setCreateLeadOpen] = useState(false);
  const providers = useDemoMeetingProviders(open);
  const isOnline = !completedMode && form.type === "Online";
  // People on the demo (team members, contacts, typed emails), picked and notified like meeting
  // guests. Needs Calendar edit (same as Add people); Log completed demo keeps the names box.
  const canPickPeople = !completedMode && can("calendar", "edit");
  const [people, setPeople] = useState<AttendeePerson[]>([]);
  const updateMeetingAttendees = useAction(api.calendarIntegrations.updateMeetingAttendees);
  // Product is picked from the Active products on the Products page (loaded while the form is open).
  const productOptions = useQuery(api.demos.listDemoProductOptions, open ? {} : "skip");

  // Each dialog session starts clean with a fresh idempotency key for the meeting.
  useEffect(() => {
    if (!open) return;
    setOrganization(null);
    setOpportunity(null);
    setForm({
      ...emptyForm,
      salespersonUserId: currentOwnerId,
      scheduledDate: completedMode ? (initialDate || today || "") : "",
    });
    setMeetingDraft(emptyOnlineMeetingDraft());
    setPeople([]);
    setRequestKey(crypto.randomUUID());
    setError("");
  }, [open, currentOwnerId, completedMode, today, initialDate]);

  // Default the provider once connections load, and prefill the client email from the record.
  useEffect(() => {
    if (!meetingDraft.provider && providers.defaultProvider) {
      setMeetingDraft((current) => ({ ...current, provider: providers.defaultProvider }));
    }
  }, [providers.defaultProvider, meetingDraft.provider]);

  function chooseOpportunity(next: Opportunity) {
    setOpportunity(next);
    if (next.organizationId && next.organizationId !== organization?.id) {
      setOrganization({ id: next.organizationId, name: next.organizationName ?? "Organization" });
    }
    // No organization yet: keep the record and ask for its organization (booking links the record to it).
    if (!next.organizationId && !organization && can("organizations", "edit")) {
      setNewOrganizationName(next.accountName ?? "");
      setCreateOrganizationOpen(true);
    }
    if (next.email) {
      setMeetingDraft((current) => ({
        ...current,
        emails: current.emails.includes(next.email!) ? current.emails : [next.email!, ...current.emails],
      }));
    }
  }

  function chooseOrganization(next: OrganizationOption) {
    setOrganization(next);
    // A record with no organization yet stays selected; it is linked to this organization when saved.
    if (opportunity && opportunity.organizationId && opportunity.organizationId !== next.id) setOpportunity(null);
  }

  const set = (key: keyof typeof emptyForm) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const missing = [
    !organization && "organization",
    !opportunity && "lead or deal",
    !form.salespersonUserId && "salesperson",
    !form.scheduledDate && "date",
    !completedMode && !form.scheduledTime && "time",
    !form.type && "type",
    !form.productLabel.trim() && "product",
    completedMode && !form.outcome && "outcome",
  ].filter(Boolean) as string[];
  const meetingReady = !isOnline || isOnlineMeetingDraftReady(meetingDraft, providers);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (missing.length) {
      setError(`Please add the ${missing.join(", ")}.`);
      return;
    }
    if (!meetingReady) {
      setError("Finish the online meeting details (provider and at least one client email).");
      return;
    }
    if (!organization || !opportunity) return;
    if (completedMode && today && form.scheduledDate > today) {
      setError("A completed demo cannot be dated in the future.");
      return;
    }
    setSubmitting(true);
    setError("");
    if (completedMode) {
      try {
        await onRecordCompleted?.({
          organizationId: organization.id,
          sourceLeadId: opportunity.kind === "lead" ? opportunity.id : undefined,
          sourceDealId: opportunity.kind === "deal" ? opportunity.id : undefined,
          salespersonUserId: form.salespersonUserId,
          scheduledDate: form.scheduledDate,
          scheduledTime: form.scheduledTime,
          type: form.type,
          productLabel: form.productLabel.trim(),
          attendeeLabels: form.attendeeLabels.split(",").map((entry) => entry.trim()).filter(Boolean),
          nextAction: form.nextAction,
          followUpDate: form.followUpDate,
          notes: form.notes,
          outcome: form.outcome,
        });
        toast.success("Completed demo recorded", {
          description: `${organization.name} – counted in Demos completed for ${form.scheduledDate}.`,
        });
        onOpenChange(false);
      } catch (recordError) {
        setError(readableErrorMessage(recordError, "Failed to record the demo."));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    try {
      const picked = canPickPeople ? people : [];
      const { demoId } = await onSchedule({
        organizationId: organization.id,
        sourceLeadId: opportunity.kind === "lead" ? opportunity.id : undefined,
        sourceDealId: opportunity.kind === "deal" ? opportunity.id : undefined,
        salespersonUserId: form.salespersonUserId,
        scheduledDate: form.scheduledDate,
        scheduledTime: form.scheduledTime,
        type: form.type,
        productLabel: form.productLabel.trim(),
        // Picked people are listed on the demo when they are added below.
        attendeeLabels: canPickPeople
          ? []
          : form.attendeeLabels.split(",").map((entry) => entry.trim()).filter(Boolean),
        nextAction: form.nextAction,
        followUpDate: form.followUpDate,
        notes: form.notes,
      });
      // Same save as the demo's Add people: stores them on the demo, emails them, and puts the demo
      // on their calendar with reminders.
      const addPeople = async () => {
        if (!picked.length) return;
        try {
          await updateMeetingAttendees({ meetingId: `demo:${demoId}`, ...peopleToAttendeeArgs(picked) });
        } catch (peopleError) {
          toast.error("Demo saved, but the people weren't added", {
            description: `${readableErrorMessage(peopleError, "Please try again.")} Use Add people on the demo.`,
          });
        }
      };
      const notified = picked.length
        ? ` ${picked.length} ${picked.length === 1 ? "person was" : "people were"} added and notified.`
        : "";
      if (!isOnline) {
        await addPeople();
        toast.success("Demo scheduled", { description: `${organization.name} – ${opportunity.title}.${notified}` });
        onOpenChange(false);
        return;
      }
      // Online: the people are invited with the meeting itself, like guests on a new meeting.
      const pickedArgs = peopleToAttendeeArgs(picked);
      const draft: OnlineMeetingDraft = {
        ...meetingDraft,
        emails: Array.from(new Set([...meetingDraft.emails, ...pickedArgs.externalEmails])),
        userIds: Array.from(
          new Set([...(meetingDraft.userIds ?? []), ...pickedArgs.attendeeUserIds.map(String)]),
        ),
      };
      try {
        await providers.createDemoMeeting({
          demoId,
          draft,
          title: demoMeetingTitle(organization.name, form.productLabel),
          date: form.scheduledDate,
          time: form.scheduledTime,
          requestKey,
          notes: form.notes,
        });
        toast.success("Online demo scheduled", {
          description: `The ${meetingDraft.provider === "zoom" ? "Zoom" : "Google Meet"} link was sent to ${meetingDraft.emails.join(", ")}.${notified}`,
        });
      } catch (meetingError) {
        toast.error("Demo saved, but the online meeting wasn't created", {
          description: `${readableErrorMessage(meetingError, "The meeting provider rejected the request.")} Open the demo to try again.`,
        });
        // Without a meeting the people still go on the demo and get the CRM email.
        await addPeople();
      }
      onOpenChange(false);
    } catch (scheduleError) {
      setError(readableErrorMessage(scheduleError, "Failed to schedule the demo."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{completedMode ? "Log completed demo" : "Schedule demo"}</DialogTitle>
            <DialogDescription>
              {completedMode
                ? "Record a demo that already happened without being booked (an impromptu demo). It counts in Demos completed on the date you choose."
                : "Choose the organization and the lead or deal the demo is for. Online demos also book your Google Meet or Zoom meeting and send the link."}
            </DialogDescription>
          </DialogHeader>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label>
                  Organization <span className="text-destructive">*</span>
                </Label>
                <OrganizationPicker
                  organizations={organizations}
                  value={organization}
                  onChange={chooseOrganization}
                  onCreate={
                    can("organizations", "edit")
                      ? () => {
                          setNewOrganizationName("");
                          setCreateOrganizationOpen(true);
                        }
                      : undefined
                  }
                />
                {opportunity && !opportunity.organizationId && !organization ? (
                  <p className="text-xs text-amber-700">
                    {opportunity.accountName || opportunity.title} has no organization yet. Choose its organization
                    {can("organizations", "edit") ? " or create it" : ""}; saving links it to that organization.
                  </p>
                ) : null}
              </div>
              <div className="grid gap-1.5">
                <Label>
                  Lead or deal <span className="text-destructive">*</span>
                </Label>
                <OpportunityPicker
                  enabled={open}
                  organization={organization}
                  value={opportunity}
                  onChange={chooseOpportunity}
                  onCreateLead={
                    organization && can("leads", "edit") ? () => setCreateLeadOpen(true) : undefined
                  }
                />
              </div>
              <div className="grid gap-1.5">
                <Label>
                  Salesperson <span className="text-destructive">*</span>
                </Label>
                <Select value={form.salespersonUserId} onValueChange={set("salespersonUserId")}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select salesperson" />
                  </SelectTrigger>
                  <SelectContent>
                    {ownerOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>
                  Type <span className="text-destructive">*</span>
                </Label>
                <Select value={form.type} onValueChange={set("type")}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {types.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="demo-date">
                  Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="demo-date"
                  type="date"
                  max={completedMode ? today : undefined}
                  value={form.scheduledDate}
                  onChange={(event) => set("scheduledDate")(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="demo-time">
                  Time {completedMode ? null : <span className="text-destructive">*</span>}
                </Label>
                <Input
                  id="demo-time"
                  type="time"
                  value={form.scheduledTime}
                  onChange={(event) => set("scheduledTime")(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="demo-product">
                  Product <span className="text-destructive">*</span>
                </Label>
                <SearchSelect
                  id="demo-product"
                  modal
                  className="w-full"
                  value={form.productLabel}
                  onChange={set("productLabel")}
                  options={productOptions}
                  placeholder="Search products…"
                  searchPlaceholder="Type a product name…"
                  emptyText="No matching product. Add it on the Products page first."
                  aria-label="Product being demonstrated"
                />
              </div>
              {completedMode ? (
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label>
                    Outcome <span className="text-destructive">*</span>
                  </Label>
                  <Select value={form.outcome} onValueChange={set("outcome")}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="How did the demo go?" />
                    </SelectTrigger>
                    <SelectContent>
                      {outcomes.map((outcome) => (
                        <SelectItem key={outcome} value={outcome}>
                          {outcome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>

            {isOnline ? (
              <OnlineMeetingFields draft={meetingDraft} onChange={setMeetingDraft} providers={providers} />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              {canPickPeople ? (
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="demo-people-search">People</Label>
                  <AttendeePicker
                    people={people}
                    onChange={setPeople}
                    active={open}
                    inputId="demo-people-search"
                  />
                  <p className="text-xs text-muted-foreground">
                    {isOnline
                      ? "They're invited to the online meeting with the client."
                      : "They're emailed the demo details, and team members get it on their calendar with reminders."}
                  </p>
                </div>
              ) : (
                <div className="grid gap-1.5 sm:col-span-2">
                  <Label htmlFor="demo-attendees">Attendees</Label>
                  <Input
                    id="demo-attendees"
                    value={form.attendeeLabels}
                    onChange={(event) => set("attendeeLabels")(event.target.value)}
                    placeholder="Comma-separated names"
                  />
                </div>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="demo-next-action-new">Next action</Label>
                <Input
                  id="demo-next-action-new"
                  value={form.nextAction}
                  onChange={(event) => set("nextAction")(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="demo-follow-up-new">Follow-up date</Label>
                <Input
                  id="demo-follow-up-new"
                  type="date"
                  value={form.followUpDate}
                  onChange={(event) => set("followUpDate")(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="demo-notes-new">Notes</Label>
                <Textarea
                  id="demo-notes-new"
                  value={form.notes}
                  onChange={(event) => set("notes")(event.target.value)}
                  rows={3}
                />
              </div>
            </div>

            {error ? <p className="text-sm text-destructive">{error}</p> : null}

            <DialogFooter>
              <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || (isOnline && !meetingReady)}>
                {submitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : completedMode ? (
                  "Record completed demo"
                ) : isOnline ? (
                  "Schedule & send link"
                ) : (
                  "Schedule demo"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CreateOrganizationDialog
        open={createOrganizationOpen}
        initialName={newOrganizationName}
        onOpenChange={setCreateOrganizationOpen}
        onCreated={(created) => chooseOrganization(created)}
      />
      {organization ? (
        <CreateLeadDialog
          open={createLeadOpen}
          onOpenChange={setCreateLeadOpen}
          organization={organization}
          onCreated={chooseOpportunity}
        />
      ) : null}
    </>
  );
}

function OrganizationPicker({
  organizations,
  value,
  onChange,
  onCreate,
}: {
  organizations: OrganizationOption[];
  value: OrganizationOption | null;
  onChange: (organization: OrganizationOption) => void;
  onCreate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" className="h-9 justify-between font-normal">
          <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>
            {value?.name ?? "Search organizations..."}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder="Type an organization name..." />
          <CommandList>
            <CommandEmpty>No organization found.</CommandEmpty>
            <CommandGroup>
              {organizations.map((organization) => (
                <CommandItem
                  key={organization.id}
                  value={`${organization.name} ${organization.id}`}
                  onSelect={() => {
                    onChange(organization);
                    setOpen(false);
                  }}
                >
                  <Check className={`mr-2 h-4 w-4 ${value?.id === organization.id ? "opacity-100" : "opacity-0"}`} />
                  {organization.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {onCreate ? (
            <div className="border-t p-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-1.5"
                onClick={() => {
                  setOpen(false);
                  onCreate();
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Create organization
              </Button>
            </div>
          ) : null}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function OpportunityPicker({
  enabled,
  organization,
  value,
  onChange,
  onCreateLead,
}: {
  enabled: boolean;
  organization: OrganizationOption | null;
  value: Opportunity | null;
  onChange: (opportunity: Opportunity) => void;
  onCreateLead?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const canQuery = enabled && open && (Boolean(organization) || debouncedSearch.length >= 2);
  const results = useQuery(
    api.demos.searchDemoOpportunities,
    canQuery ? { search: debouncedSearch, organizationId: (organization?.id as never) ?? undefined } : "skip",
  ) as Opportunity[] | undefined;
  const leads = (results ?? []).filter((item) => item.kind === "lead");
  const deals = (results ?? []).filter((item) => item.kind === "deal");

  function select(opportunity: Opportunity) {
    onChange(opportunity);
    setOpen(false);
    setSearch("");
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" className="h-9 justify-between font-normal">
          <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>
            {value ? `${value.title} (${value.kind === "lead" ? "Lead" : "Deal"})` : "Search lead, account or deal..."}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={organization ? `Search in ${organization.name}...` : "Type at least 2 letters..."}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {!canQuery ? (
              <div className="px-3 py-4 text-sm text-muted-foreground">
                Choose an organization or type a lead, account, or deal name.
              </div>
            ) : results === undefined ? (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching...
              </div>
            ) : (
              <CommandEmpty>
                {organization ? `No open leads or deals found for ${organization.name}.` : "No matching leads or deals."}
              </CommandEmpty>
            )}
            {[
              { heading: "Leads", items: leads },
              { heading: "Deals", items: deals },
            ].map((group) =>
              group.items.length ? (
                <CommandGroup key={group.heading} heading={group.heading}>
                  {group.items.map((item) => (
                    <CommandItem key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`} onSelect={() => select(item)}>
                      <Check
                        className={`mr-2 h-4 w-4 shrink-0 ${value?.id === item.id ? "opacity-100" : "opacity-0"}`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm">{item.title}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {item.subtitle}
                          {!organization && item.organizationName ? ` · ${item.organizationName}` : ""}
                        </div>
                      </div>
                      <Badge variant="outline" className="ml-auto text-[10px]">
                        {item.kind === "lead" ? "Lead" : "Deal"}
                      </Badge>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null,
            )}
          </CommandList>
          {onCreateLead && organization ? (
            <div className="border-t p-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-1.5"
                onClick={() => {
                  setOpen(false);
                  onCreateLead();
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Create lead in {organization.name}
              </Button>
            </div>
          ) : null}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CreateOrganizationDialog({
  open,
  initialName = "",
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  initialName?: string;
  onOpenChange: (open: boolean) => void;
  onCreated: (organization: OrganizationOption) => void;
}) {
  const createOrganization = useMutation(api.organizations.createOrganization);
  const [values, setValues] = useState({ name: "", location: "", region: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setValues({ name: initialName, location: "", region: "" });
      setError("");
    }
  }, [open, initialName]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!values.name.trim() || !values.location.trim() || !values.region.trim()) {
      setError("Organization name, location, and region are required.");
      return;
    }
    setSaving(true);
    try {
      const result = await createOrganization({
        name: values.name.trim(),
        location: values.location.trim(),
        region: values.region.trim(),
      });
      onCreated({ id: String(result.organization.id), name: result.organization.name });
      toast.success("Organization created", { description: result.organization.name });
      onOpenChange(false);
    } catch (createError) {
      setError(readableErrorMessage(createError, "Failed to create the organization."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create organization</DialogTitle>
          <DialogDescription>Add the organization here; you can complete its details later in Organizations.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={handleSubmit}>
          {(
            [
              ["name", "Organization name", "e.g. Greenside High Organization"],
              ["location", "Location", "Suburb, City"],
              ["region", "Region / Province", "e.g. Gauteng"],
            ] as const
          ).map(([key, label, placeholder]) => (
            <div key={key} className="grid gap-1.5">
              <Label htmlFor={`new-organization-${key}`}>
                {label} <span className="text-destructive">*</span>
              </Label>
              <Input
                id={`new-organization-${key}`}
                value={values[key]}
                placeholder={placeholder}
                onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
              />
            </div>
          ))}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create organization"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateLeadDialog({
  open,
  onOpenChange,
  organization,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organization: OrganizationOption;
  onCreated: (opportunity: Opportunity) => void;
}) {
  const createLead = useMutation(api.leads.createLeadFromOrganization);
  const [values, setValues] = useState({ firstName: "", lastName: "", email: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setValues({ firstName: "", lastName: "", email: "", phone: "" });
      setError("");
    }
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!values.firstName.trim() || !values.lastName.trim() || !values.email.trim()) {
      setError("First name, last name, and email are required.");
      return;
    }
    setSaving(true);
    try {
      const result = await createLead({
        organizationId: organization.id as never,
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        company: organization.name,
        email: values.email.trim(),
        phone: values.phone.trim() || undefined,
      });
      const name = `${values.firstName.trim()} ${values.lastName.trim()}`;
      onCreated({
        kind: "lead",
        id: String(result.id),
        title: name,
        subtitle: "Lead · New",
        organizationId: organization.id,
        organizationName: organization.name,
        contactName: name,
        email: values.email.trim().toLowerCase(),
      });
      toast.success("Lead created", { description: `${name} at ${organization.name}` });
      onOpenChange(false);
    } catch (createError) {
      setError(readableErrorMessage(createError, "Failed to create the lead."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create lead in {organization.name}</DialogTitle>
          <DialogDescription>The new lead is linked to this organization and selected for the demo.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["firstName", "First name", true, "text"],
                ["lastName", "Last name", true, "text"],
                ["email", "Email", true, "email"],
                ["phone", "Phone", false, "tel"],
              ] as const
            ).map(([key, label, required, type]) => (
              <div key={key} className="grid gap-1.5">
                <Label htmlFor={`new-lead-${key}`}>
                  {label} {required ? <span className="text-destructive">*</span> : null}
                </Label>
                <Input
                  id={`new-lead-${key}`}
                  type={type}
                  value={values[key]}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                />
              </div>
            ))}
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create lead"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
