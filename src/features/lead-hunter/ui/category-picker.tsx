import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { MAPS_CATEGORIES } from "../../../../convex/leadHunterMapsCategories.lib";

const MAX_SHOWN = 80;

/** Picks Google Maps categories from the actor's accepted list (4,000+ values), so a run can't fail on a typo. */
export function CategoryPicker({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const { shown, more } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return { shown: [] as string[], more: 0 };
    const starts = MAPS_CATEGORIES.filter((name) => name.toLowerCase().startsWith(q));
    const contains = MAPS_CATEGORIES.filter((name) => !name.toLowerCase().startsWith(q) && name.toLowerCase().includes(q));
    const hits = [...starts, ...contains];
    return { shown: hits.slice(0, MAX_SHOWN), more: Math.max(0, hits.length - MAX_SHOWN) };
  }, [query]);

  const toggle = (name: string) =>
    onChange(values.includes(name) ? values.filter((value) => value !== name) : [...values, name]);

  return (
    <div className="space-y-1.5">
      <Label>Place categories (optional)</Label>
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
                <span className="text-sm text-muted-foreground">Any category</span>
              )}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Type e.g. dentist, school, plumber…" value={query} onValueChange={setQuery} />
            <CommandList className="max-h-80">
              {query.trim() ? <CommandEmpty>No matching category.</CommandEmpty> : (
                <p className="px-3 py-4 text-sm text-muted-foreground">Start typing to search {MAPS_CATEGORIES.length.toLocaleString("en-ZA")} Google Maps categories.</p>
              )}
              {shown.length ? (
                <CommandGroup>
                  {shown.map((name) => (
                    <CommandItem key={name} value={name} onSelect={() => toggle(name)}>
                      <Check className={cn("mr-2 h-4 w-4", values.includes(name) ? "opacity-100" : "opacity-0")} />
                      {name}
                    </CommandItem>
                  ))}
                  {more > 0 ? <p className="px-2 py-1.5 text-xs text-muted-foreground">Type more to narrow the list ({more} more).</p> : null}
                </CommandGroup>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">Only keeps places in these categories. Each filter adds $0.001 per place.</p>
    </div>
  );
}
