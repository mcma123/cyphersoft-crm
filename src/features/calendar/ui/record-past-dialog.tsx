import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery } from "convex/react";
import { Check, CheckCircle2, ChevronsUpDown, History, Loader2, Search, UserPlus, Users, X } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ownerSelectOptions, useAssignableOwners } from "@/hooks/use-assignable-owners";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { readableErrorMessage } from "@/lib/archive-error-toast";
import {
  defaultRecordedMeetingDate,
  isRecordedStartInFuture,
  localDateKey,
} from "../application/meeting-slot-defaults";
import type { RecordPastMeetingValues } from "./use-meeting-scheduler";

type AttendeeResult = {
  id: string;
  userId: string | null;
  kind: "user" | "contact" | "lead";
  label: string;
  detail: string;
  email: string | null;
};

type MeetingRecord = {
  kind: "lead" | "deal" | "contact";
  id: string;
  title: string;
  subtitle: string;
};

const KIND_LABELS: Record<MeetingRecord["kind"], string> = { lead: "Lead", deal: "Deal", contact: "Contact" };

const WHERE_OPTIONS = [
  { value: "Onsite", label: "In person" },
  { value: "Phone", label: "Phone call" },
  { value: "Video", label: "Online" },
  { value: "Unspecified", label: "Other" },
] as const;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Day clicked on the month grid (today or earlier); null from the header button. */
  initialDate: string | null;
  attendeeSearch: string;
  attendeeResults: AttendeeResult[];
  onAttendeeSearchChange: (value: string) => void;
  onRecordMeeting: (values: RecordPastMeetingValues) => Promise<unknown>;
  /** Switches to the Log completed demo form for this date (null when the user can't edit demos). */
  onRecordDemoInstead: ((date: string) => void) | null;
};

/**
 * Record past meeting: puts a meeting that already happened (e.g. a short-notice client meeting
 * yesterday) on the calendar on that day. Nobody is invited or emailed, and no video link is made.
 */
export function RecordPastDialog({
  open,
  onOpenChange,
  initialDate,
  attendeeSearch,
  attendeeResults,
  onAttendeeSearchChange,
  onRecordMeeting,
  onRecordDemoInstead,
}: Props) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState("60");
  const [locationMode, setLocationMode] = useState<string>("Onsite");
  const [record, setRecord] = useState<MeetingRecord | null>(null);
  const [salespersonUserId, setSalespersonUserId] = useState("");
  const [notes, setNotes] = useState("");
  const [team, setTeam] = useState<Array<{ userId: string; label: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const today = localDateKey(new Date());
  const owners = useAssignableOwners(open);
  const currentOwnerId = owners.find((owner) => owner.isCurrentUser)?.id ?? "";

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setDate(defaultRecordedMeetingDate(initialDate, new Date()));
    setTime("09:00");
    setDurationMinutes("60");
    setLocationMode("Onsite");
    setRecord(null);
    setSalespersonUserId("");
    setNotes("");
    setTeam([]);
    setError("");
    onAttendeeSearchChange("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialDate]);

  // Salesperson defaults to the person recording it once the owner list has loaded.
  useEffect(() => {
    if (open && !salespersonUserId && currentOwnerId) setSalespersonUserId(currentOwnerId);
  }, [open, salespersonUserId, currentOwnerId]);

  function chooseRecord(next: MeetingRecord) {
    setRecord(next);
    if (!title.trim()) setTitle(`Meeting with ${next.title}`);
  }

  // Only team members: outside people are written in "Who was it with" (nobody is contacted).
  const suggestions = useMemo(
    () =>
      attendeeResults.filter(
        (result) => result.kind === "user" && result.userId && !team.some((member) => member.userId === result.userId),
      ),
    [attendeeResults, team],
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!record) {
      setError("Choose the lead, deal or contact the meeting was with.");
      return;
    }
    if (!title.trim() || !date || !time) {
      setError("Please add the title, date and start time.");
      return;
    }
    if (isRecordedStartInFuture(date, time, new Date())) {
      setError("This meeting hasn't started yet. Use New meeting to book a future meeting.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onRecordMeeting({
        title: title.trim(),
        date,
        time,
        durationMinutes: Number(durationMinutes),
        locationMode,
        related: { kind: record.kind, id: record.id },
        salespersonUserId,
        attendeeUserIds: team
          .map((member) => member.userId)
          .filter((userId) => userId !== salespersonUserId),
        notes: notes.trim(),
      });
      toast.success("Meeting recorded", {
        description: `On the calendar and in the ${KIND_LABELS[record.kind].toLowerCase()}'s activity.`,
      });
      onOpenChange(false);
    } catch (submitError) {
      setError(readableErrorMessage(submitError, "Could not record the meeting."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" /> Record past meeting
            </DialogTitle>
            <DialogDescription>
              Add a meeting that already happened. It shows on the calendar on that day and is logged
              on the lead, deal or contact it was with.
            </DialogDescription>
          </DialogHeader>

          {onRecordDemoInstead ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm">
              <span className="text-muted-foreground">Was it a product demo?</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => onRecordDemoInstead(date || today)}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Record a past demo instead
              </Button>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label>
                Who was it with <span className="text-destructive">*</span>
              </Label>
              <MeetingRecordPicker enabled={open} value={record} onChange={chooseRecord} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="record-title">Title</Label>
              <Input
                id="record-title"
                value={title}
                placeholder="e.g. Meeting with the operations manager"
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="record-date">Date</Label>
              <Input
                id="record-date"
                type="date"
                max={today}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="record-time">Start time</Label>
              <Input
                id="record-time"
                type="time"
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Duration</Label>
              <Select value={durationMinutes} onValueChange={setDurationMinutes}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[15, 30, 45, 60, 90].map((minutes) => (
                    <SelectItem key={minutes} value={String(minutes)}>
                      {minutes} minutes
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Where</Label>
              <Select value={locationMode} onValueChange={setLocationMode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WHERE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Salesperson</Label>
              <Select value={salespersonUserId} onValueChange={setSalespersonUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose who held it" />
                </SelectTrigger>
                <SelectContent>
                  {ownerSelectOptions(owners).map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="record-team">Team members who attended (optional)</Label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  id="record-team"
                  className="pl-9"
                  value={attendeeSearch}
                  placeholder="Search team members"
                  onChange={(event) => onAttendeeSearchChange(event.target.value)}
                />
              </div>
              {attendeeSearch.trim().length >= 2 && suggestions.length ? (
                <div className="max-h-40 overflow-y-auto rounded-md border bg-popover p-1">
                  {suggestions.map((result) => (
                    <button
                      key={result.id}
                      type="button"
                      className="flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-muted"
                      onClick={() => {
                        setTeam((current) => [...current, { userId: result.userId!, label: result.label }]);
                        onAttendeeSearchChange("");
                      }}
                    >
                      <UserPlus className="h-4 w-4 text-muted-foreground" />
                      <span className="truncate text-sm font-medium">{result.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              {team.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {team.map((member) => (
                    <Badge key={member.userId} variant="secondary" className="gap-1 py-1">
                      <Users className="h-3 w-3" />
                      {member.label}
                      <button
                        type="button"
                        aria-label={`Remove ${member.label}`}
                        onClick={() => setTeam((current) => current.filter((item) => item.userId !== member.userId))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="record-notes">Notes</Label>
              <Textarea
                id="record-notes"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </div>

          <p className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
            This adds the meeting to the calendar and the record's activity. No one is invited or
            emailed and no video link is created.
          </p>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : "Record meeting"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Who was it with": type a name and pick the lead, deal or contact (recordedMeetings.searchMeetingRecords). */
function MeetingRecordPicker({
  enabled,
  value,
  onChange,
}: {
  enabled: boolean;
  value: MeetingRecord | null;
  onChange: (record: MeetingRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const canQuery = enabled && open && debouncedSearch.length >= 2;
  const results = useQuery(
    api.recordedMeetings.searchMeetingRecords,
    canQuery ? { query: debouncedSearch } : "skip",
  ) as MeetingRecord[] | undefined;
  const groups = (["lead", "deal", "contact"] as const).map((kind) => ({
    kind,
    heading: `${KIND_LABELS[kind]}s`,
    items: (results ?? []).filter((item) => item.kind === kind),
  }));

  function select(record: MeetingRecord) {
    onChange(record);
    setOpen(false);
    setSearch("");
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" className="h-9 w-full justify-between font-normal">
          <span className={`truncate ${value ? "" : "text-muted-foreground"}`}>
            {value ? `${value.title} (${KIND_LABELS[value.kind]})` : "Search a lead, deal or contact..."}
          </span>
          <ChevronsUpDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Type at least 2 letters..." value={search} onValueChange={setSearch} />
          <CommandList>
            {!canQuery ? (
              <div className="px-3 py-4 text-sm text-muted-foreground">
                Type the name of the lead, deal or contact.
              </div>
            ) : results === undefined ? (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching...
              </div>
            ) : (
              <CommandEmpty>No matching leads, deals or contacts.</CommandEmpty>
            )}
            {groups.map((group) =>
              group.items.length ? (
                <CommandGroup key={group.kind} heading={group.heading}>
                  {group.items.map((item) => (
                    <CommandItem
                      key={`${item.kind}:${item.id}`}
                      value={`${item.kind}:${item.id}`}
                      onSelect={() => select(item)}
                    >
                      <Check
                        className={`mr-2 h-4 w-4 shrink-0 ${
                          value?.kind === item.kind && value.id === item.id ? "opacity-100" : "opacity-0"
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm">{item.title}</div>
                        {item.subtitle ? (
                          <div className="truncate text-xs text-muted-foreground">{item.subtitle}</div>
                        ) : null}
                      </div>
                      <Badge variant="outline" className="ml-auto text-[10px]">
                        {KIND_LABELS[item.kind]}
                      </Badge>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null,
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
