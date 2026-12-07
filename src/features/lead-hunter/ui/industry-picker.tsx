import { useMemo, useState } from "react";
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
import { cn } from "@/lib/utils";
import { INDUSTRY_GROUP_NAMES } from "../../../../convex/leadHunter.lib";
import { INDUSTRY_GROUPS } from "../../../../convex/leadHunterIndustries.lib";

const MAX_SHOWN = 80;

/**
 * Picks industries from GetProspect's accepted list, so a search can't fail on a misspelt value.
 * A broad group ("Software & Internet") covers every industry inside it.
 */
export function IndustryPicker({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const { groups, industries, more } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (name: string) => !q || name.toLowerCase().includes(q);
    const groupHits = INDUSTRY_GROUP_NAMES.filter(matches);
    const seen = new Set<string>(INDUSTRY_GROUP_NAMES);
    const industryHits: { name: string; group: string }[] = [];
    for (const group of INDUSTRY_GROUP_NAMES) {
      for (const name of INDUSTRY_GROUPS[group]) {
        if (seen.has(name) || !matches(name)) continue;
        seen.add(name);
        industryHits.push({ name, group });
      }
    }
    // With no search text, show the groups only: the full list is long.
    const shown = q ? industryHits.slice(0, MAX_SHOWN) : [];
    return { groups: groupHits, industries: shown, more: q ? industryHits.length - shown.length : 0 };
  }, [query]);

  const toggle = (name: string) =>
    onChange(values.includes(name) ? values.filter((value) => value !== name) : [...values, name]);

  return (
    <div className="space-y-1.5">
      <Label>Industries</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={open} className="h-auto min-h-9 w-full justify-between px-2 py-1.5 font-normal">
            <span className="flex flex-wrap gap-1.5">
              {values.length ? (
                values.map((value) => (
                  <Badge key={value} variant="secondary" className="gap-1 pr-1 font-normal">
                    {value}
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`Remove ${value}`}
                      className="rounded-sm opacity-60 hover:opacity-100"
                      onClick={(event) => { event.stopPropagation(); toggle(value); }}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.stopPropagation(); toggle(value); } }}
                    >
                      <X className="h-3 w-3" />
                    </span>
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">Any industry</span>
              )}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-80 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Search e.g. software, health, mining…" value={query} onValueChange={setQuery} />
            <CommandList className="max-h-80">
              <CommandEmpty>No matching industry.</CommandEmpty>
              {groups.length ? (
                <CommandGroup heading="Broad groups (include every industry inside)">
                  {groups.map((name) => (
                    <CommandItem key={`g:${name}`} value={`g:${name}`} onSelect={() => toggle(name)}>
                      <Check className={cn("mr-2 h-4 w-4", values.includes(name) ? "opacity-100" : "opacity-0")} />
                      <span className="font-medium">{name}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{INDUSTRY_GROUPS[name].length}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {industries.length ? (
                <CommandGroup heading="Specific industries">
                  {industries.map(({ name, group }) => (
                    <CommandItem key={`i:${name}`} value={`i:${name}`} onSelect={() => toggle(name)}>
                      <Check className={cn("mr-2 h-4 w-4", values.includes(name) ? "opacity-100" : "opacity-0")} />
                      <span>{name}</span>
                      <span className="ml-auto truncate pl-2 text-xs text-muted-foreground">{group}</span>
                    </CommandItem>
                  ))}
                  {more > 0 ? <p className="px-2 py-1.5 text-xs text-muted-foreground">Type more to narrow the list ({more} more).</p> : null}
                </CommandGroup>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">
        Pick a broad group for wider results, or type to find a specific industry.
      </p>
    </div>
  );
}
