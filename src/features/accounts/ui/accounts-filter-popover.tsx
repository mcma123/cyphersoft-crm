import { useState } from "react";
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
  accountFilterColumns,
  type AccountFilter,
  type AccountFilterColumn,
} from "@/features/accounts/application/filter-accounts";
import { useAccountFilterOptions } from "./use-accounts-page";

type Props = {
  filters: readonly AccountFilter[];
  visibleColumns: readonly AccountFilterColumn[];
  onFiltersChange: (filters: AccountFilter[]) => void;
  onVisibleColumnsChange: (columns: AccountFilterColumn[]) => void;
  onResetVisibleColumns: () => void;
};

function columnLabel(column: AccountFilterColumn) {
  return accountFilterColumns.find((option) => option.key === column)?.label ?? column;
}

export function AccountsFilterPopover({
  filters,
  visibleColumns,
  onFiltersChange,
  onVisibleColumnsChange,
  onResetVisibleColumns,
}: Props) {
  const [open, setOpen] = useState(false);
  const [column, setColumn] = useState<AccountFilterColumn>("ownerName");
  const [value, setValue] = useState("");
  const options = useAccountFilterOptions(column, open);

  function addFilter() {
    if (!value) return;
    onFiltersChange([...filters.filter((filter) => filter.column !== column), { column, value }]);
    setValue("");
  }

  function toggleColumn(columnKey: AccountFilterColumn, checked: boolean) {
    if (checked) onVisibleColumnsChange([...visibleColumns, columnKey]);
    else if (visibleColumns.length > 1) {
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
          data-testid="accounts-filter-trigger"
        >
          <Filter className="h-3.5 w-3.5" /> Filter
          {filters.length > 0 ? (
            <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 justify-center px-1.5">
              {filters.length}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[420px]" data-testid="accounts-filter-panel">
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
              <h2 className="text-sm font-semibold">Filter the complete Accounts dataset</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Select exact existing values. Multiple filters use AND matching.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Column</Label>
              <Select
                value={column}
                onValueChange={(next) => {
                  setColumn(next as AccountFilterColumn);
                  setValue("");
                }}
              >
                <SelectTrigger aria-label="Filter column">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {accountFilterColumns.map((option) => (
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
                <Select value={value} onValueChange={setValue} disabled={!options?.length}>
                  <SelectTrigger aria-label="Filter value">
                    {options === undefined ? (
                      <span className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading values…
                      </span>
                    ) : (
                      <SelectValue
                        placeholder={options.length ? "Select a value" : "No values available"}
                      />
                    )}
                  </SelectTrigger>
                  <SelectContent>
                    {(options ?? []).map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="icon"
                  onClick={addFilter}
                  disabled={!value}
                  aria-label="Add account filter"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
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
                {filters.map((filter) => (
                  <div
                    key={filter.column}
                    className="flex items-center justify-between gap-3 rounded-md bg-muted/50 px-2.5 py-2 text-xs"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{columnLabel(filter.column)}:</span>{" "}
                      {filter.value}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 shrink-0"
                      onClick={() =>
                        onFiltersChange(filters.filter((item) => item.column !== filter.column))
                      }
                      aria-label={`Remove ${columnLabel(filter.column)} filter`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </TabsContent>
          <TabsContent value="columns" className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Visible table columns</h2>
                <p className="mt-1 text-xs text-muted-foreground">Choose at least one column.</p>
              </div>
              <div className="flex shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onVisibleColumnsChange(accountFilterColumns.map((item) => item.key))
                  }
                >
                  Select all
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={onResetVisibleColumns}>
                  Reset
                </Button>
              </div>
            </div>
            <div className="max-h-[52vh] space-y-1 overflow-y-auto pr-1">
              {accountFilterColumns.map((option) => {
                const checked = visibleColumns.includes(option.key);
                return (
                  <div
                    key={option.key}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      id={`account-column-${option.key}`}
                      checked={checked}
                      onCheckedChange={(next) => toggleColumn(option.key, next === true)}
                    />
                    <Label
                      htmlFor={`account-column-${option.key}`}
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
