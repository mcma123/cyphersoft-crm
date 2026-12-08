import { useState } from "react";
import { useQuery } from "convex/react";
import { Link2, Loader2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

type RecordResult = { kind: "lead" | "deal" | "contact"; id: string; title: string; subtitle?: string };
export type LinkableRecord = { kind: "lead" | "contact"; id: string };

/** Search a lead or contact to link a conversation to (reuses the calendar's "who was it with" search). */
export function ConversationRecordPicker({
  label,
  disabled,
  onSelect,
}: {
  label: string;
  disabled?: boolean;
  onSelect: (record: LinkableRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim());
  const canQuery = open && debounced.length >= 2;
  const results = useQuery(api.recordedMeetings.searchMeetingRecords, canQuery ? { query: debounced } : "skip") as
    | RecordResult[]
    | undefined;
  const groups = (["lead", "contact"] as const).map((kind) => ({
    kind,
    items: (results ?? []).filter((item) => item.kind === kind),
  }));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          <Link2 className="mr-1.5 h-4 w-4" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Type a lead or contact name..." value={search} onValueChange={setSearch} />
          <CommandList>
            {!canQuery ? (
              <div className="px-3 py-4 text-sm text-muted-foreground">Type at least 2 letters.</div>
            ) : results === undefined ? (
              <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Searching...
              </div>
            ) : (
              <CommandEmpty>No matching leads or contacts.</CommandEmpty>
            )}
            {groups.map((group) =>
              group.items.length ? (
                <CommandGroup key={group.kind} heading={group.kind === "lead" ? "Leads" : "Contacts"}>
                  {group.items.map((item) => (
                    <CommandItem
                      key={`${item.kind}:${item.id}`}
                      value={`${item.kind}:${item.id}`}
                      onSelect={() => {
                        onSelect({ kind: group.kind, id: item.id });
                        setOpen(false);
                        setSearch("");
                      }}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm">{item.title}</div>
                        {item.subtitle ? <div className="truncate text-xs text-muted-foreground">{item.subtitle}</div> : null}
                      </div>
                      <Badge variant="outline" className="ml-auto text-[10px]">
                        {group.kind === "lead" ? "Lead" : "Contact"}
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
