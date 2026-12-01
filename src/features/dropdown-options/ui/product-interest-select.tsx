import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "../../../../convex/_generated/api";
import { MAX_DROPDOWN_OPTION_LENGTH, optionKey } from "../../../../convex/dropdownOptions.lib";
import { MAX_PRODUCT_INTERESTS } from "../../../../convex/leadProductInterest.lib";
import { useAddDropdownOption } from "./use-dropdown-options";

/** Lead "Product Interested" choices: the managed list + Active Products; undefined while loading. */
export function useProductInterestOptions(enabled = true) {
  return useQuery(api.dropdownOptions.listProductInterestOptions, enabled ? {} : "skip");
}

// Edit forms keep values as strings; a lead's product list travels as names joined by newlines.
const SEPARATOR = "\n";
export function joinProductList(values: readonly string[]) {
  return values.join(SEPARATOR);
}
export function splitProductList(value: string | undefined) {
  return (value ?? "").split(SEPARATOR).map((name) => name.trim()).filter(Boolean);
}

// Lead "Product Interested": pick any number of products from the managed list and the Products
// catalogue, or type a new name and add it to the shared list in place (e.g. "Customised App").
// `current` keeps the lead's saved products visible even if they are no longer listed.
export function ProductInterestSelect({
  id,
  value,
  onChange,
  current = [],
  disabled,
}: {
  id?: string;
  value: readonly string[];
  onChange: (value: string[]) => void;
  current?: readonly string[];
  disabled?: boolean;
}) {
  const listed = useProductInterestOptions();
  const addOption = useAddDropdownOption("productInterested");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const options = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const name of [...(listed ?? []), ...current, ...value]) {
      const key = optionKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(name);
    }
    return result;
  }, [listed, current, value]);

  const chosen = new Set(value.map(optionKey));
  const typed = search.replace(/\s+/g, " ").trim().slice(0, MAX_DROPDOWN_OPTION_LENGTH);
  const typedListed = options.some((option) => optionKey(option) === optionKey(typed));
  const full = value.length >= MAX_PRODUCT_INTERESTS;

  function toggle(name: string) {
    if (chosen.has(optionKey(name))) {
      onChange(value.filter((item) => optionKey(item) !== optionKey(name)));
    } else if (!full) {
      onChange([...value, name]);
    }
  }

  async function create() {
    if (!typed || creating || full) return;
    setCreating(true);
    try {
      const stored = await addOption(typed);
      if (!chosen.has(optionKey(stored))) onChange([...value, stored]);
      setSearch("");
    } catch {
      // useAddDropdownOption shows the error.
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-2">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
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
            <span className={`truncate ${value.length ? "" : "text-muted-foreground"}`}>
              {value.length ? `${value.length} product${value.length === 1 ? "" : "s"} selected` : "Choose products…"}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
          <Command>
            <CommandInput
              placeholder="Search or add a product…"
              value={search}
              onValueChange={setSearch}
              maxLength={MAX_DROPDOWN_OPTION_LENGTH}
              onKeyDown={(event) => {
                // Enter on a new name adds it when nothing listed matches.
                if (
                  event.key === "Enter" &&
                  typed &&
                  !typedListed &&
                  !options.some((option) => option.toLowerCase().includes(typed.toLowerCase()))
                ) {
                  event.preventDefault();
                  void create();
                }
              }}
            />
            <CommandList>
              <CommandEmpty>
                {listed === undefined ? "Loading products…" : typed ? "Not in the list yet." : "No products."}
              </CommandEmpty>
              <CommandGroup>
                {options.map((option) => {
                  const selected = chosen.has(optionKey(option));
                  return (
                    <CommandItem
                      key={option}
                      value={option}
                      onSelect={() => toggle(option)}
                      disabled={!selected && full}
                    >
                      <Check className={`mr-2 h-4 w-4 ${selected ? "opacity-100" : "opacity-0"}`} />
                      {option}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
            {typed && !typedListed ? (
              <div className="border-t p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start gap-1.5"
                  disabled={creating || full}
                  onClick={() => void create()}
                >
                  {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  <span className="truncate">Add "{typed}"</span>
                </Button>
              </div>
            ) : null}
          </Command>
        </PopoverContent>
      </Popover>
      {value.length ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((name) => (
            <Badge key={name} variant="secondary" className="max-w-full gap-1 font-normal">
              <span className="truncate">{name}</span>
              {disabled ? null : (
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  className="rounded-sm opacity-70 hover:opacity-100"
                  onClick={() => toggle(name)}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Filled in from the description when left empty.</p>
      )}
    </div>
  );
}
