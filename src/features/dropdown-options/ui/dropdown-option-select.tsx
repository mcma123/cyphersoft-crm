import { useMemo } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { optionsWithLegacy, type DropdownField } from "../../../../convex/dropdownOptions.lib";
import { useDropdownOptions } from "./use-dropdown-options";

const NONE = "__none__";

// Select for a managed dropdown field (Settings > Dropdown fields). The record's saved value stays
// selectable when it is no longer listed; `emptyLabel` adds an item that clears the value.
export function DropdownOptionSelect({
  field,
  id,
  value,
  current,
  onChange,
  placeholder,
  emptyLabel,
  disabled,
}: {
  field: DropdownField;
  id?: string;
  value: string;
  /** The saved value, kept as an option when it is not (or no longer) listed. */
  current?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
}) {
  const listed = useDropdownOptions(field);
  const options = useMemo(
    () => optionsWithLegacy(listed ?? [], current || value),
    [listed, current, value],
  );
  return (
    <Select
      value={value || (emptyLabel ? NONE : "")}
      onValueChange={(next) => onChange(next === NONE ? "" : next)}
      disabled={disabled}
    >
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder ?? "Select an option"} />
      </SelectTrigger>
      <SelectContent>
        {emptyLabel ? <SelectItem value={NONE}>{emptyLabel}</SelectItem> : null}
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
