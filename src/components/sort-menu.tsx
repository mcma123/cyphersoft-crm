import { ArrowDownWideNarrow, ArrowUpDown, ArrowUpNarrowWide } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  directionLabel,
  isSortDirection,
  type ListSort,
  type SortOption,
} from "../../convex/listSort.lib";
import { ADDED_PERIOD_LABELS, ADDED_PERIOD_OPTIONS, isAddedPeriod, type AddedPeriod } from "../../convex/addedPeriod.lib";

export type { AddedPeriod, ListSort, SortOption };

// Presentation-only sort picker shared by every list module. Features own the options and apply the sort.
// With `period`/`onPeriodChange` it also shows the "Date added" quick filter (Today, Yesterday, Past 7 days);
// the feature applies that filter and decides whether choosing a period also switches the sort.
// `periodLabel` renames the group when the feature filters the period on another date (e.g. "Last activity").
export function SortMenu({
  options,
  value,
  onChange,
  period,
  onPeriodChange,
  periodLabel = "Date added",
  className,
}: {
  options: readonly SortOption[];
  value: ListSort;
  onChange: (value: ListSort) => void;
  period?: AddedPeriod;
  onPeriodChange?: (period: AddedPeriod) => void;
  periodLabel?: string;
  className?: string;
}) {
  const current = options.find((option) => option.key === value.key) ?? options[0];
  if (!current) return null;
  const DirectionIcon = value.dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={className} aria-label={`Sort by ${current.label}`}>
          <ArrowUpDown className="mr-1.5 h-3.5 w-3.5" />
          <span className="hidden sm:inline">Sort:&nbsp;</span>
          <span className="max-w-[9rem] truncate">{current.label}</span>
          {period && period !== "any" ? (
            <span className="ml-1 whitespace-nowrap font-medium text-primary">· {ADDED_PERIOD_LABELS[period]}</span>
          ) : null}
          <DirectionIcon className="ml-1.5 h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current.key}
          onValueChange={(key) => {
            const option = options.find((item) => item.key === key);
            if (option) onChange({ key: option.key, dir: option.defaultDir });
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.key} value={option.key}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Order</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value.dir}
          onValueChange={(dir) => {
            if (isSortDirection(dir)) onChange({ key: current.key, dir });
          }}
        >
          <DropdownMenuRadioItem value={current.kind === "text" ? "asc" : "desc"}>
            {directionLabel(current.kind, current.kind === "text" ? "asc" : "desc")}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value={current.kind === "text" ? "desc" : "asc"}>
            {directionLabel(current.kind, current.kind === "text" ? "desc" : "asc")}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        {onPeriodChange ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{periodLabel}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={period ?? "any"}
              onValueChange={(next) => {
                if (isAddedPeriod(next)) onPeriodChange(next);
              }}
            >
              {ADDED_PERIOD_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  {option.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
