import { DropdownOptionSelect } from "@/features/dropdown-options/ui/dropdown-option-select";

/** Loss reason dropdown (managed in Settings > Dropdown fields; a legacy reason stays selectable). */
export function LossReasonSelect({
  id,
  value,
  original,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  /** The saved reason, kept as an option when it predates the list. */
  original?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <DropdownOptionSelect
      field="lossReason"
      id={id}
      value={value}
      current={original}
      onChange={onChange}
      placeholder="Select a loss reason"
      emptyLabel="No reason"
      disabled={disabled}
    />
  );
}
