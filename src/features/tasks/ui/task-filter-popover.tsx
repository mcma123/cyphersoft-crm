import { useState } from "react";
import { Filter, X } from "lucide-react";
import { MultiSearchSelect } from "@/components/multi-search-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  parseTaskDueFilter,
  TASK_DUE_FILTER_OPTIONS,
  taskDueRangeValue,
} from "../../../../convex/taskDueFilter.lib";

type TaskFilterPopoverProps = {
  ownerName: string;
  status: string;
  priority: string;
  type: string;
  linkedEntityType: string;
  tag: string;
  regions: string[];
  due: string;
  options: {
    owners: string[];
    statuses: string[];
    priorities: string[];
    types: string[];
    linkedEntityTypes: string[];
    tags: string[];
    regions?: string[];
  };
  onOwnerNameChange: (value: string) => void;
  onStatusChange: (value: string) => void;
  onPriorityChange: (value: string) => void;
  onTypeChange: (value: string) => void;
  onLinkedEntityTypeChange: (value: string) => void;
  onTagChange: (value: string) => void;
  onRegionsChange: (values: string[]) => void;
  onDueChange: (value: string) => void;
  onClear: () => void;
};

const CUSTOM_RANGE = "range";

/** Due date: quick options (workspace-local days) or a custom from/to range. */
function DueDateFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const parsed = parseTaskDueFilter(value);
  const [customOpen, setCustomOpen] = useState(parsed?.kind === "range");
  const isRange = parsed?.kind === "range" || customOpen;
  const from = parsed?.kind === "range" ? parsed.from : "";
  const to = parsed?.kind === "range" ? parsed.to : "";
  const selectValue = parsed?.kind === "quick" ? parsed.value : isRange ? CUSTOM_RANGE : "all";
  const setRange = (nextFrom: string, nextTo: string) =>
    onChange(nextFrom || nextTo ? taskDueRangeValue(nextFrom, nextTo) : "all");

  return (
    <div className="space-y-1.5">
      <Label>Due date</Label>
      <Select
        value={selectValue}
        onValueChange={(next) => {
          setCustomOpen(next === CUSTOM_RANGE);
          if (next !== CUSTOM_RANGE) onChange(next);
        }}
      >
        <SelectTrigger aria-label="Filter tasks by due date">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Any due date</SelectItem>
          {TASK_DUE_FILTER_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
          <SelectItem value={CUSTOM_RANGE}>Custom range…</SelectItem>
        </SelectContent>
      </Select>
      {isRange ? (
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="date"
            aria-label="Due from"
            value={from}
            onChange={(event) => setRange(event.target.value, to)}
          />
          <Input
            type="date"
            aria-label="Due to"
            value={to}
            onChange={(event) => setRange(from, event.target.value)}
          />
        </div>
      ) : null}
    </div>
  );
}

function linkedEntityLabel(value: string) {
  return value
    .split("_")
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

function FilterSelect({
  label,
  value,
  allLabel,
  options,
  onValueChange,
  formatOption = (option) => option,
}: {
  label: string;
  value: string;
  allLabel: string;
  options: string[];
  onValueChange: (value: string) => void;
  formatOption?: (option: string) => string;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger aria-label={`Filter tasks by ${label.toLowerCase()}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {formatOption(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function TaskFilterPopover({
  ownerName,
  status,
  priority,
  type,
  linkedEntityType,
  tag,
  regions: pickedRegions,
  due,
  options,
  onOwnerNameChange,
  onStatusChange,
  onPriorityChange,
  onTypeChange,
  onLinkedEntityTypeChange,
  onTagChange,
  onRegionsChange,
  onDueChange,
  onClear,
}: TaskFilterPopoverProps) {
  const regions = options.regions ?? [];
  const activeFilterCount = [ownerName, status, priority, type, linkedEntityType, tag, pickedRegions.length ? "picked" : "all", due].filter(
    (value) => value !== "all",
  ).length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant={activeFilterCount > 0 ? "secondary" : "outline"}
          size="sm"
          className="gap-1.5"
          data-testid="tasks-filter-trigger"
        >
          <Filter className="h-3.5 w-3.5" /> Filter
          {activeFilterCount > 0 ? (
            <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 justify-center px-1.5">
              {activeFilterCount}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px]" data-testid="tasks-filter-panel">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Filter tasks</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Filters combine with the current search and task scope.
              </p>
            </div>
            {activeFilterCount > 0 ? (
              <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={onClear}>
                <X className="h-3.5 w-3.5" /> Clear
              </Button>
            ) : null}
          </div>
          <FilterSelect
            label="Owner"
            value={ownerName}
            allLabel="All owners"
            options={options.owners}
            onValueChange={onOwnerNameChange}
          />
          <div className="grid grid-cols-2 gap-3">
            <FilterSelect
              label="Status"
              value={status}
              allLabel="All statuses"
              options={options.statuses}
              onValueChange={onStatusChange}
            />
            <FilterSelect
              label="Priority"
              value={priority}
              allLabel="All priorities"
              options={options.priorities}
              onValueChange={onPriorityChange}
            />
          </div>
          {/* Remount when cleared so an empty custom range closes. */}
          <DueDateFilter key={due === "all" ? "any" : "set"} value={due} onChange={onDueChange} />
          <FilterSelect
            label="Type"
            value={type}
            allLabel="All types"
            options={options.types}
            onValueChange={onTypeChange}
          />
          <FilterSelect
            label="Related record type"
            value={linkedEntityType}
            allLabel="All related record types"
            options={options.linkedEntityTypes}
            onValueChange={onLinkedEntityTypeChange}
            formatOption={linkedEntityLabel}
          />
          <FilterSelect
            label="Tag"
            value={tag}
            allLabel="All tags"
            // Keep a saved view's tag selectable even when no task in scope carries it right now.
            options={tag !== "all" && !options.tags.includes(tag) ? [tag, ...options.tags] : options.tags}
            onValueChange={onTagChange}
          />
          <div className="space-y-1.5">
            <Label>Region</Label>
            {/* Tick several regions (e.g. every way "Vaal" was typed); a task in any of them matches. */}
            <MultiSearchSelect
              values={pickedRegions}
              onChange={onRegionsChange}
              options={regions}
              placeholder="All regions"
              searchPlaceholder="Type a region…"
              emptyText="No region matches."
              noun="regions"
              clearLabel="All regions"
              aria-label="Filter tasks by region"
              className="w-full"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
