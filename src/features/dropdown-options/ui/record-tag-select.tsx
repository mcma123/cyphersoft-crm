import { useMemo } from "react";
import { optionsWithLegacy } from "../../../../convex/dropdownOptions.lib";
import { CreatableCombobox } from "@/components/creatable-combobox";
import { useAddDropdownOption, useDropdownOptions } from "./use-dropdown-options";

/** Shared Lead/Deal tag options; undefined while loading. */
export function useRecordTagOptions(enabled = true) {
  return useDropdownOptions("tag", enabled);
}

/** Adds a tag option and returns its stored spelling. */
export function useAddRecordTag() {
  return useAddDropdownOption("tag");
}

// Tag dropdown for Leads and Deals: pick a listed tag, clear it, or add a new option in place.
// `current` is the record's stored tag so a legacy value stays visible until changed.
export function RecordTagSelect({
  id,
  value,
  onChange,
  current,
  disabled,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  current?: string;
  disabled?: boolean;
}) {
  const tags = useRecordTagOptions();
  const addTag = useAddRecordTag();
  const options = useMemo(() => optionsWithLegacy(tags ?? [], current || value), [tags, current, value]);
  return (
    <CreatableCombobox
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      placeholder="No tag"
      searchPlaceholder="Search or add a tag…"
      clearLabel="No tag"
      onCreate={addTag}
      disabled={disabled}
    />
  );
}
