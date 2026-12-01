import type { ReactNode } from "react";
import { CheckSquare, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

// Presentation-only multi-select toolbar shared by list modules. Features pass their own bulk
// actions (as children) and decide what is selectable; permissions stay in the feature/backend.
export function SelectionToolbar({
  selectedCount,
  selectableCount,
  allSelected,
  onToggleAll,
  onCancel,
  children,
  noun = "record",
}: {
  selectedCount: number;
  selectableCount: number;
  allSelected: boolean;
  onToggleAll: () => void;
  onCancel: () => void;
  children?: ReactNode;
  noun?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="selection-toolbar">
      <Badge variant="secondary" className="tabular-nums">
        {selectedCount.toLocaleString()} {noun}
        {selectedCount === 1 ? "" : "s"} selected
      </Badge>
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5"
        disabled={!selectableCount}
        onClick={onToggleAll}
      >
        <CheckSquare className="h-3.5 w-3.5" />
        {allSelected ? "Clear all" : `Select all (${selectableCount.toLocaleString()})`}
      </Button>
      {children}
      <Button variant="ghost" size="sm" className="gap-1.5" onClick={onCancel}>
        <X className="h-3.5 w-3.5" />
        Cancel
      </Button>
    </div>
  );
}

// Toggle button that enters selection mode.
export function StartSelectionButton({
  disabled,
  onClick,
  label = "Select",
}: {
  disabled?: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <Button variant="outline" size="sm" className="gap-1.5" disabled={disabled} onClick={onClick}>
      <CheckSquare className="h-3.5 w-3.5" />
      {label}
    </Button>
  );
}
