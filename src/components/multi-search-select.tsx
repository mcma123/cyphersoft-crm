import { useState } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

// Presentation-only type-to-search picker that keeps several values (e.g. Region filters: "Vaal",
// "Vaal Triangle"). The list stays open while ticking; picked values are matched case-insensitively
// against the options so a stored "vaal" ticks "Vaal". Options are undefined while loading.
export function MultiSearchSelect({
  id,
  values,
  onChange,
  options,
  placeholder = "Choose…",
  searchPlaceholder = "Type to search…",
  emptyText = "No matches.",
  noun = "values",
  clearLabel = "Clear",
  disabled,
  className,
  modal,
  "aria-label": ariaLabel,
}: {
  id?: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  options: readonly string[] | undefined;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Plural noun for the trigger summary, e.g. "regions" → "3 regions". */
  noun?: string;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
  modal?: boolean;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const key = (value: string) => value.trim().toLowerCase();
  const picked = new Set(values.map(key));
  // Keep picked values that are not (or no longer) in the options visible and untickable.
  const missing = values.filter((value) => !(options ?? []).some((option) => key(option) === key(value)));
  const allOptions = [...missing, ...(options ?? [])];
  const summary =
    values.length === 0
      ? placeholder
      : values.length <= 2
        ? values.join(", ")
        : `${values.length} ${noun}`;

  function toggle(option: string) {
    onChange(
      picked.has(key(option))
        ? values.filter((value) => key(value) !== key(option))
        : [...values, option],
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen} modal={modal}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn("h-9 min-w-0 justify-between font-normal", className)}
        >
          <span className={cn("min-w-0 truncate", values.length ? "" : "text-muted-foreground")}>
            {summary}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-56 p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} autoFocus />
          <CommandList>
            {options === undefined ? (
              <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </div>
            ) : (
              <>
                <CommandEmpty>{emptyText}</CommandEmpty>
                <CommandGroup>
                  {values.length ? (
                    <CommandItem value={`__clear__ ${clearLabel}`} onSelect={() => onChange([])}>
                      <X className="mr-2 h-4 w-4 opacity-60" />
                      <span className="text-muted-foreground">{clearLabel}</span>
                    </CommandItem>
                  ) : null}
                  {allOptions.map((option) => (
                    <CommandItem key={option} value={option} onSelect={() => toggle(option)}>
                      <span
                        className={cn(
                          "mr-2 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-primary",
                          picked.has(key(option)) ? "bg-primary text-primary-foreground" : "opacity-50",
                        )}
                      >
                        {picked.has(key(option)) ? <Check className="h-3 w-3" /> : null}
                      </span>
                      <span className="whitespace-normal">{option}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
