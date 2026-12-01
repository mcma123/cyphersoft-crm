import { useState } from "react";
import { useQuery } from "convex/react";
import { Mail, Search, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type AttendeePerson = { key: string; userId: string | null; label: string; email: string | null };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The picked people as `calendarIntegrations.updateMeetingAttendees` takes them. */
export function peopleToAttendeeArgs(people: AttendeePerson[]) {
  return {
    attendeeUserIds: people.flatMap((person) => (person.userId ? [person.userId as never] : [])),
    externalEmails: people.flatMap((person) => (!person.userId && person.email ? [person.email] : [])),
  };
}

/**
 * Search box + chips for the people on a meeting or demo: team members, contacts and leads from
 * `calendar.searchMeetingAttendees`, or a typed email. Shared by Add people (`ManageAttendeesDialog`)
 * and the Schedule demo form.
 */
export function AttendeePicker({
  people,
  onChange,
  active,
  readOnly = false,
  inputId = "add-people-search",
}: {
  people: AttendeePerson[];
  onChange: (people: AttendeePerson[]) => void;
  /** Runs the search query only while the host dialog is open. */
  active: boolean;
  readOnly?: boolean;
  inputId?: string;
}) {
  const [search, setSearch] = useState("");
  const results = useQuery(
    api.calendar.searchMeetingAttendees,
    active && !readOnly && search.trim().length >= 2 ? { query: search } : "skip",
  );

  function add(person: AttendeePerson) {
    const exists = people.some(
      (item) =>
        item.key === person.key || (person.userId === null && person.email && item.email === person.email),
    );
    if (!exists) onChange([...people, person]);
    setSearch("");
  }

  function addEmail(value: string) {
    const email = value.trim().toLowerCase().replace(/,$/, "");
    if (!EMAIL_PATTERN.test(email)) {
      toast.error("Enter a valid email address or pick a team member.");
      return;
    }
    add({ key: `email:${email}`, userId: null, label: email, email });
  }

  const selectedKeys = new Set(people.map((person) => person.key));
  const suggestions = (results ?? []).filter((result) =>
    result.kind === "user" ? !selectedKeys.has(`user:${result.userId}`) : Boolean(result.email),
  );

  return (
    <div className="space-y-3">
      {!readOnly ? (
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              id={inputId}
              className="pl-9 pr-20"
              value={search}
              placeholder="Search team members, contacts, or type an email"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if ((event.key === "Enter" || event.key === ",") && search.trim()) {
                  event.preventDefault();
                  addEmail(search);
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="absolute right-1 top-1 h-8"
              disabled={!search.trim()}
              onClick={() => addEmail(search)}
            >
              <Mail className="mr-1 h-3.5 w-3.5" /> Add
            </Button>
          </div>
          {search.trim().length >= 2 && suggestions.length ? (
            <div className="max-h-48 overflow-y-auto rounded-md border bg-popover p-1">
              {suggestions.map((result) => (
                <button
                  key={result.kind + ":" + result.id}
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-2 py-2 text-left hover:bg-muted"
                  onClick={() =>
                    add(
                      result.kind === "user"
                        ? {
                            key: `user:${result.userId}`,
                            userId: String(result.userId),
                            label: result.label,
                            email: result.email,
                          }
                        : {
                            key: `email:${result.email}`,
                            userId: null,
                            label: `${result.label} (${result.email})`,
                            email: result.email,
                          },
                    )
                  }
                >
                  <UserPlus className="h-4 w-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{result.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {result.email || "No email"} · {result.detail}
                    </span>
                  </span>
                  <Badge variant="outline" className="capitalize">
                    {result.kind === "user" ? "team" : result.kind}
                  </Badge>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {people.length ? (
        <div className="flex flex-wrap gap-1.5">
          {people.map((person) => (
            <Badge key={person.key} variant="secondary" className="gap-1 py-1">
              {person.label}
              {person.userId ? <span className="text-muted-foreground"> · team</span> : null}
              {!readOnly ? (
                <button
                  type="button"
                  aria-label={`Remove ${person.label}`}
                  onClick={() => onChange(people.filter((item) => item.key !== person.key))}
                >
                  <X className="h-3 w-3" />
                </button>
              ) : null}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No one has been added yet.</p>
      )}
    </div>
  );
}
