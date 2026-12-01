import { useState } from "react";
import { useQuery } from "convex/react";
import { Check, ChevronsUpDown, X } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "../../../../convex/_generated/api";

// Server cap is MAX_CC_RECIPIENTS in convex/emailCc.ts.
const MAX_CC = 10;

const PROFILE_LABELS: Record<string, string> = {
  admin: "Admin",
  sales_manager: "Sales Manager",
};

/**
 * "CC" field for one-to-one emails: pick any active team member (admins, sales managers,
 * salespeople) to copy. Values are user ids; the server resolves each member's email address.
 */
export function TeamCcSelect({
  value,
  onChange,
  enabled = true,
  disabled,
  id = "email-cc",
}: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  enabled?: boolean;
  disabled?: boolean;
  id?: string;
}) {
  const members = useQuery(api.emailCc.listCcTeamMembers, enabled ? {} : "skip");
  const [open, setOpen] = useState(false);
  const chosen = new Set(value);
  const byId = new Map((members ?? []).map((member) => [String(member.id), member]));
  const full = value.length >= MAX_CC;

  function toggle(memberId: string) {
    if (chosen.has(memberId)) onChange(value.filter((item) => item !== memberId));
    else if (!full) onChange([...value, memberId]);
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        CC <span className="font-normal text-muted-foreground">(optional)</span>
      </Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-9 w-full justify-between font-normal"
          >
            <span className={value.length ? "truncate" : "truncate text-muted-foreground"}>
              {value.length
                ? `${value.length} team member${value.length === 1 ? "" : "s"} copied`
                : "Copy a team member…"}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search the team…" />
            <CommandList>
              <CommandEmpty>{members === undefined ? "Loading the team…" : "No team member matches."}</CommandEmpty>
              <CommandGroup>
                {(members ?? []).map((member) => {
                  const memberId = String(member.id);
                  const selected = chosen.has(memberId);
                  return (
                    <CommandItem
                      key={memberId}
                      value={`${member.name} ${member.email}`}
                      onSelect={() => toggle(memberId)}
                      disabled={!selected && full}
                    >
                      <Check className={`mr-2 h-4 w-4 shrink-0 ${selected ? "opacity-100" : "opacity-0"}`} />
                      <div className="min-w-0">
                        <div className="truncate">
                          {member.name}
                          {PROFILE_LABELS[member.profileKey] ? (
                            <span className="ml-1.5 text-xs text-muted-foreground">
                              · {PROFILE_LABELS[member.profileKey]}
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">{member.email}</div>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((memberId) => {
            const member = byId.get(memberId);
            const label = member ? member.name : "Team member";
            return (
              <Badge key={memberId} variant="secondary" className="max-w-full gap-1 font-normal" title={member?.email}>
                <span className="truncate">{label}</span>
                {disabled ? null : (
                  <button
                    type="button"
                    aria-label={`Remove ${label} from CC`}
                    className="rounded-sm opacity-70 hover:opacity-100"
                    onClick={() => toggle(memberId)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </Badge>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
