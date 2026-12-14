import { useState } from "react";
import { MultiSearchSelect } from "@/components/multi-search-select";
import { Columns3, Filter, Loader2, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  leadFilterColumns,
  leadListFilterableColumns,
  type LeadFilter,
  type LeadFilterColumn,
  type LeadFilterField,
} from "@/features/leads/application/filter-leads";
import { formatProbability } from "../../../../convex/leadProbability.lib";
import { formatFollowUpOption } from "../../../../convex/leadFollowUp.lib";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";
import { useLeadFilterOptions } from "./use-leads-page";

type LeadsFilterPopoverProps = {
  filters: readonly LeadFilter[];
  visibleColumns: readonly LeadFilterColumn[];
  onFiltersChange: (filters: LeadFilter[]) => void;
  onVisibleColumnsChange: (columns: LeadFilterColumn[]) => void;
  onResetVisibleColumns: () => void;
};

const BLANK_OPTION = "__lead_blank_option__";

function columnLabel(column: LeadFilterField) {
  return leadListFilterableColumns.find((option) => option.key === column)?.label ?? column;
}

// Probability is stored as a number ("10") and shown as "10% · Contacted"; Next follow-up is a
// date ("2026-10-23") or "none", shown as "Thu 23 Oct 2026" / "No follow-up".
function valueLabel(column: LeadFilterField, value: string, operator?: "isBlank") {
  if (operator === "isBlank") return "(blank)";
  if (column === "probability") return formatProbability(value);
  if (column === "nextFollowUp") return formatFollowUpOption(value);
  return value;
}

export function LeadsFilterPopover({
  filters,
  visibleColumns,
  onFiltersChange,
  onVisibleColumnsChange,
  onResetVisibleColumns,
}: LeadsFilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const [column, setColumn] = useState<LeadFilterField>("leadOwner");
  const [value, setValue] = useState("");
  const options = useLeadFilterOptions(column, open);
  const selectableOptions = column === "notes" ? [BLANK_OPTION] : [BLANK_OPTION, ...(options ?? [])];

  function addFilter() {
    if (!value) return;
    onFiltersChange([
      ...filters.filter((filter) => filter.column !== column),
      value === BLANK_OPTION ? { column, value: "", operator: "isBlank" } : { column, value },
    ]);
    setValue("");
  }

  function addBlankRegionFilter() {
    onFiltersChange([...filters.filter((filter) => filter.column !== "region"), {
      column: "region", value: "", operator: "isBlank",
    }]);
  }

  function toggleColumn(columnKey: LeadFilterColumn, checked: boolean) {
    if (checked) {
      onVisibleColumnsChange([...visibleColumns, columnKey]);
      return;
    }
    if (visibleColumns.length > 1) {
      onVisibleColumnsChange(visibleColumns.filter((item) => item !== columnKey));
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={filters.length > 0 ? "secondary" : "outline"}
          size="sm"
          className="gap-1.5"
          data-testid="leads-filter-trigger"
        >
          <Filter className="h-3.5 w-3.5" /> Filter
          {filters.length > 0 ? (
            <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 justify-center px-1.5">
              {filters.length}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[420px]" data-testid="leads-filter-panel">
        <Tabs defaultValue="filters">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="filters" className="gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Row filters
            </TabsTrigger>
            <TabsTrigger value="columns" className="gap-1.5">
              <Columns3 className="h-3.5 w-3.5" /> Columns
            </TabsTrigger>
          </TabsList>

          <TabsContent value="filters" className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
            <div>
              <h2 className="text-sm font-semibold">Filter the complete Leads dataset</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Select exact existing values. Multiple filters use AND matching; several regions match any of them.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Column</Label>
              <Select
                value={column}
                onValueChange={(next) => {
                  setColumn(next as LeadFilterField);
                  setValue("");
                }}
              >
                <SelectTrigger aria-label="Filter column" data-testid="leads-filter-column">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {leadListFilterableColumns.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Exact value</Label>
              <div className="flex gap-2">
                {column === "region" ? (
                  // Regions are many free values typed different ways ("Vaal", "Vaal Triangle"): tick
                  // any number; a lead in any ticked region matches. Applied as soon as it is ticked.
                  <MultiSearchSelect
                    values={regionValues(filters.filter((filter) => filter.operator !== "isBlank"))}
                    onChange={(regions) => onFiltersChange(withRegionValues(filters, regions))}
                    options={options}
                    placeholder="Type a region…"
                    searchPlaceholder="Type a region…"
                    emptyText="No region matches."
                    noun="regions"
                    clearLabel="Clear regions"
                    aria-label="Filter value"
                    className="w-full flex-1"
                  />
                ) : (
                  <Select value={value} onValueChange={setValue}>
                    <SelectTrigger aria-label="Filter value" data-testid="leads-filter-value">
                      {options === undefined && column !== "notes" && !value ? (
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading values…
                        </span>
                      ) : (
                        <SelectValue
                          placeholder="Select a value"
                        />
                      )}
                    </SelectTrigger>
                    <SelectContent>
                      {selectableOptions.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option === BLANK_OPTION ? "(blank)" : valueLabel(column, option)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {column === "region" ? null : (
                  <Button
                    type="button"
                    size="icon"
                    onClick={addFilter}
                    disabled={!value}
                    aria-label="Add lead filter"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                )}
              </div>
              {column === "region" ? (
                <Button type="button" size="sm" variant="outline" onClick={addBlankRegionFilter}>
                  (blank)
                </Button>
              ) : null}
            </div>
            {filters.length > 0 ? (
              <div className="space-y-2 border-t pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">{filters.length} active filter(s)</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onFiltersChange([])}
                  >
                    Clear all
                  </Button>
                </div>
                <div className="space-y-1.5">
                  {filters.map((filter) => (
                    <div
                      key={`${filter.column}:${filter.value}`}
                      className="flex items-center justify-between gap-3 rounded-md bg-muted/50 px-2.5 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{columnLabel(filter.column)}:</span>{" "}
                        {valueLabel(filter.column, filter.value, filter.operator)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        onClick={() =>
                          onFiltersChange(
                            filters.filter(
                              (item) => !(item.column === filter.column && item.value === filter.value),
                            ),
                          )
                        }
                        aria-label={`Remove ${columnLabel(filter.column)} filter`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="columns" className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Visible table columns</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Choose at least one. This does not change Kanban cards.
                </p>
              </div>
              <div className="flex shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onVisibleColumnsChange(leadFilterColumns.map((item) => item.key))}
                >
                  Select all
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={onResetVisibleColumns}>
                  Reset
                </Button>
              </div>
            </div>
            <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
              {leadFilterColumns.map((option) => {
                const checked = visibleColumns.includes(option.key);
                return (
                  <div
                    key={option.key}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      id={`lead-column-${option.key}`}
                      checked={checked}
                      onCheckedChange={(next) => toggleColumn(option.key, next === true)}
                    />
                    <Label
                      htmlFor={`lead-column-${option.key}`}
                      className="flex-1 cursor-pointer text-sm"
                    >
                      {option.label}
                    </Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => onVisibleColumnsChange([option.key])}
                    >
                      Only
                    </Button>
                  </div>
                );
              })}
            </div>
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
