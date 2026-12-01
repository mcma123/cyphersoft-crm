import { useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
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

// Presentation-only searchable dropdown whose option list can be extended in place: typing a name
// that is not listed offers "Add …", which calls `onCreate` (the caller persists the option and
// returns the stored name) and selects it. Clicking away with a typed name keeps it too: a listed
// match is selected, otherwise the name is selected at once and added in the background (Convex
// runs one client's mutations in order, so a following save/apply sees the new option). Escape
// cancels. Matching here is display-only; callers own validation.
export function CreatableCombobox({
  id,
  value,
  onChange,
  options,
  placeholder = "Choose…",
  searchPlaceholder = "Search or add…",
  clearLabel,
  onCreate,
  disabled,
  maxLength = 80,
  clearValue = "",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  placeholder?: string;
  searchPlaceholder?: string;
  /** Shows a "clear" item with this label (e.g. "No tag") that sets the value to "". */
  clearLabel?: string;
  onCreate?: (name: string) => Promise<string>;
  disabled?: boolean;
  maxLength?: number;
  /** Value the clear item sets (default ""); a caller may use a sentinel to tell "clear" from "not chosen". */
  clearValue?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const cancelled = useRef(false);
  const typed = search.replace(/\s+/g, " ").trim().slice(0, maxLength);
  const typedListed = options.some((option) => option.toLowerCase() === typed.toLowerCase());

  function choose(next: string) {
    onChange(next);
    setOpen(false);
    setSearch("");
  }

  async function create() {
    if (!onCreate || !typed || creating) return;
    setCreating(true);
    try {
      choose(await onCreate(typed));
    } catch {
      // Callers own error feedback.
    } finally {
      setCreating(false);
    }
  }

  // Closing by clicking away keeps what was typed instead of silently dropping it.
  function commitTyped() {
    if (!typed || creating) return;
    const listed = options.find((option) => option.toLowerCase() === typed.toLowerCase());
    if (listed) {
      onChange(listed);
      return;
    }
    if (!onCreate) return;
    const name = typed;
    onChange(name);
    void onCreate(name).then(
      (stored) => {
        if (stored !== name) onChange(stored);
      },
      () => {
        // Callers own error feedback; the save/apply that follows reports an unknown option.
      },
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          if (!cancelled.current) commitTyped();
          cancelled.current = false;
          setSearch("");
        }
        setOpen(next);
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
          <span className={`truncate ${value && value !== clearValue ? "" : "text-muted-foreground"}`}>
            {value && value === clearValue ? clearLabel : value || placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] min-w-64 p-0"
        align="start"
        onEscapeKeyDown={() => {
          cancelled.current = true;
        }}
      >
        <Command>
          <CommandInput
            placeholder={onCreate ? searchPlaceholder : "Search…"}
            value={search}
            onValueChange={setSearch}
            maxLength={maxLength}
            onKeyDown={(event) => {
              // Enter on a new name adds it when nothing listed matches.
              if (event.key === "Enter" && typed && !typedListed && onCreate &&
                !options.some((option) => option.toLowerCase().includes(typed.toLowerCase()))) {
                event.preventDefault();
                void create();
              }
            }}
          />
          <CommandList>
            <CommandEmpty>{onCreate && typed ? "Not in the list yet." : "No options."}</CommandEmpty>
            <CommandGroup>
              {clearLabel && value !== clearValue ? (
                <CommandItem value={`__clear__ ${clearLabel}`} onSelect={() => choose(clearValue)}>
                  <X className="mr-2 h-4 w-4 opacity-60" />
                  <span className="text-muted-foreground">{clearLabel}</span>
                </CommandItem>
              ) : null}
              {options.map((option) => (
                <CommandItem key={option} value={option} onSelect={() => choose(option)}>
                  <Check className={`mr-2 h-4 w-4 ${value === option ? "opacity-100" : "opacity-0"}`} />
                  {option}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {onCreate && typed && !typedListed ? (
            <div className="border-t p-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-1.5"
                disabled={creating}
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
  );
}
