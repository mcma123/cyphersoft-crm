import { useRef, useState } from "react";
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

// Presentation-only type-to-search picker for long option lists (e.g. Region filters, products): the
// user types, matching options narrow as they type, and they pick one. Options are plain strings, or
// { value, label } when the stored value is an id. `clearLabel` adds an item that sets `clearValue`
// (e.g. "All regions" → "all"). Options are undefined while loading. Use `modal` inside a Sheet or
// Dialog so the list scrolls and typing stays in the picker.
export type SearchSelectOption = string | { value: string; label: string };

function optionValue(option: SearchSelectOption) {
  return typeof option === "string" ? option : option.value;
}

function optionLabel(option: SearchSelectOption) {
  return typeof option === "string" ? option : option.label;
}

export function SearchSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Choose…",
  searchPlaceholder = "Type to search…",
  emptyText = "No matches.",
  clearLabel,
  clearValue = "",
  disabled,
  className,
  modal,
  onSelected,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SearchSelectOption[] | undefined;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  clearLabel?: string;
  clearValue?: string;
  disabled?: boolean;
  className?: string;
  modal?: boolean;
  /** Runs after an option is picked and the list has closed; focus is then left to the caller. */
  onSelected?: (value: string) => void;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const picked = useRef<string | null>(null);
  const chosen = Boolean(value) && value !== clearValue;
  const chosenLabel = chosen
    ? (options?.find((option) => optionValue(option) === value) ?? value)
    : null;

  function choose(next: string) {
    onChange(next);
    picked.current = next;
    setOpen(false);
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
          <span className={cn("min-w-0 truncate", chosen ? "" : "text-muted-foreground")}>
            {chosenLabel !== null ? optionLabel(chosenLabel) : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] min-w-56 p-0"
        align="start"
        onCloseAutoFocus={(event) => {
          const value = picked.current;
          picked.current = null;
          if (value !== null && onSelected) {
            // The caller moves focus on (e.g. to a quantity box) instead of back to this button.
            event.preventDefault();
            onSelected(value);
          }
        }}
      >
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
                  {clearLabel && chosen ? (
                    <CommandItem value={`__clear__ ${clearLabel}`} onSelect={() => choose(clearValue)}>
                      <X className="mr-2 h-4 w-4 opacity-60" />
                      <span className="text-muted-foreground">{clearLabel}</span>
                    </CommandItem>
                  ) : null}
                  {options.map((option) => {
                    const optionId = optionValue(option);
                    const label = optionLabel(option);
                    return (
                      // cmdk searches the item value; the id keeps items with the same label distinct.
                      <CommandItem
                        key={optionId}
                        value={typeof option === "string" ? option : `${label} ${optionId}`}
                        onSelect={() => choose(optionId)}
                      >
                        <Check
                          className={cn("mr-2 h-4 w-4 shrink-0", value === optionId ? "opacity-100" : "opacity-0")}
                        />
                        <span className="whitespace-normal">{label}</span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
