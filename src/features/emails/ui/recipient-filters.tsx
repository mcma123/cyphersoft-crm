import { useState } from "react";
import { SearchSelect } from "@/components/search-select";
import { useQuery } from "convex/react";
import { Filter, Loader2, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { dealFilterColumns, type DealFilterColumn } from "@/features/deals/application/filter-deals";
import { leadFilterableColumns, type LeadFilterColumn } from "@/features/leads/application/filter-leads";
import { api } from "../../../../convex/_generated/api";
import { formatProbability } from "../../../../convex/leadProbability.lib";
import { formatFollowUpOption } from "../../../../convex/leadFollowUp.lib";
import { regionValues, withRegionValues } from "../../../../convex/region.lib";
import { MultiSearchSelect } from "@/components/multi-search-select";
import type {
  EmailRecipientFilter,
  FilterableRecipientModule,
} from "../../../../convex/emailRecipients.lib";

const COLUMNS: Record<
  Exclude<FilterableRecipientModule, "quotes">,
  ReadonlyArray<{ key: string; label: string }>
> = {
  leads: leadFilterableColumns,
  deals: dealFilterColumns,
};

export function recipientFilterLabel(module: Exclude<FilterableRecipientModule, "quotes">, column: string) {
  return COLUMNS[module].find((option) => option.key === column)?.label ?? column;
}

// Leads and Deals store probability as a number ("10"); show it as "10% · Contacted".
function filterValueLabel(column: string, value: string) {
  if (column === "probability") return formatProbability(value);
  if (column === "nextFollowUp") return formatFollowUpOption(value);
  return value;
}

/**
 * Emails > Send "Filters" field for Leads and Deals: the same exact-value columns and existing values
 * as the Leads and Deals page filters. Multiple filters must all match. Matching runs on the server.
 */
export function RecipientFilters({
  module,
  filters,
  onChange,
  disabled,
}: {
  module: Exclude<FilterableRecipientModule, "quotes">;
  filters: readonly EmailRecipientFilter[];
  onChange: (filters: EmailRecipientFilter[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const columns = COLUMNS[module];
  const [chosenColumn, setColumn] = useState("tag");
  const column = columns.some((option) => option.key === chosenColumn) ? chosenColumn : columns[0].key;
  const [value, setValue] = useState("");
  // Existing values load only while the popover is open.
  const leadOptions = useQuery(
    api.leads.listLeadFilterOptions,
    open && module === "leads" ? { column: column as LeadFilterColumn } : "skip",
  );
  const dealOptions = useQuery(
    api.deals.listDealFilterOptions,
    open && module === "deals" ? { column: column as DealFilterColumn } : "skip",
  );
  const options = module === "leads" ? leadOptions : dealOptions;

  function addFilter() {
    if (!value) return;
    onChange([...filters.filter((filter) => filter.column !== column), { column, value }]);
    setValue("");
  }

  return (
    <div className="space-y-1.5">
      <Label className="text-xs">Filters</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant={filters.length ? "secondary" : "outline"}
              size="sm"
              className="gap-1.5"
              disabled={disabled}
            >
              <Filter className="h-3.5 w-3.5" />
              {filters.length ? "Add filter" : "Filter"}
              {filters.length ? (
                <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 justify-center px-1.5">
                  {filters.length}
                </Badge>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(420px,calc(100vw-2rem))] space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Filter {module === "leads" ? "leads" : "deals"}</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a field and one of its existing values. Multiple filters must all match; tick several
                regions to include a record in any of them.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Field</Label>
              <Select
                value={column}
                onValueChange={(next) => {
                  setColumn(next);
                  setValue("");
                }}
              >
                <SelectTrigger aria-label="Filter field">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {columns.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Value</Label>
              <div className="flex gap-2">
                {column === "region" ? (
                  // Regions are many free values typed different ways ("Vaal", "Vaal Triangle"): tick
                  // any number; a record in any ticked region matches. Applied as soon as it is ticked.
                  <MultiSearchSelect
                    values={regionValues(filters)}
                    onChange={(regions) => onChange(withRegionValues(filters, regions))}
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
                  <Select value={value} onValueChange={setValue} disabled={!options?.length}>
                    <SelectTrigger aria-label="Filter value">
                      {options === undefined ? (
                        <span className="flex items-center gap-2 text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading values…
                        </span>
                      ) : (
                        <SelectValue placeholder={options.length ? "Select a value" : "No values available"} />
                      )}
                    </SelectTrigger>
                    <SelectContent>
                      {(options ?? []).map((option) => (
                        <SelectItem key={option} value={option}>
                          {filterValueLabel(column, option)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {column === "region" ? null : (
                  <Button type="button" size="icon" onClick={addFilter} disabled={!value} aria-label="Add filter">
                    <Plus className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </PopoverContent>
        </Popover>
        {filters.map((filter) => (
          <Badge key={`${filter.column}:${filter.value}`} variant="secondary" className="max-w-full gap-1 font-normal">
            <span className="truncate">
              <span className="font-medium">{recipientFilterLabel(module, filter.column)}:</span>{" "}
              {filterValueLabel(filter.column, filter.value)}
            </span>
            {disabled ? null : (
              <button
                type="button"
                aria-label={`Remove ${recipientFilterLabel(module, filter.column)} filter`}
                className="rounded-sm opacity-70 hover:opacity-100"
                onClick={() =>
                  onChange(filters.filter((item) => !(item.column === filter.column && item.value === filter.value)))
                }
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </Badge>
        ))}
        {filters.length && !disabled ? (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange([])}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const ANY_STATUS = "any";

/**
 * Emails > Send "Filters" for Quotes: one or more products (a quote matches if it contains any of
 * them) and an optional status. Products come from the quotes the user can see.
 */
export function QuoteRecipientFilters({
  filters,
  onChange,
  disabled,
}: {
  filters: readonly EmailRecipientFilter[];
  onChange: (filters: EmailRecipientFilter[]) => void;
  disabled?: boolean;
}) {
  const options = useQuery(api.emailRecipients.listQuoteFilterOptions, {});
  const products = options?.products;
  // Picker labels must be unique; repeat names get their quote count to tell them apart.
  const labelFor = new Map<string, string>();
  const idForLabel = new Map<string, string>();
  for (const product of products ?? []) {
    const taken = idForLabel.has(product.name);
    const label = taken ? `${product.name} (${product.count} quotes)` : product.name;
    labelFor.set(product.id, label);
    idForLabel.set(label, product.id);
  }
  const chosenProducts = filters.filter((filter) => filter.column === "product");
  const status = filters.find((filter) => filter.column === "status")?.value ?? ANY_STATUS;
  const productLabels = (products ?? [])
    .filter((product) => !chosenProducts.some((filter) => filter.value === product.id))
    .map((product) => labelFor.get(product.id) ?? product.name);

  function addProduct(label: string) {
    const id = idForLabel.get(label);
    if (!id || chosenProducts.some((filter) => filter.value === id)) return;
    onChange([...filters, { column: "product", value: id }]);
  }

  function setStatus(next: string) {
    const rest = filters.filter((filter) => filter.column !== "status");
    onChange(next === ANY_STATUS ? rest : [...rest, { column: "status", value: next }]);
  }

  return (
    <div className="space-y-1.5">
      <Label className="text-xs">Filters</Label>
      <div className="grid gap-2 sm:grid-cols-[1fr_180px]">
        <SearchSelect
          value=""
          onChange={addProduct}
          options={products === undefined ? undefined : productLabels}
          placeholder={chosenProducts.length ? "Add another product…" : "Filter by product…"}
          searchPlaceholder="Type a product…"
          emptyText="No product matches."
          aria-label="Filter by product"
          disabled={disabled}
          className="w-full"
        />
        <Select value={status} onValueChange={setStatus} disabled={disabled}>
          <SelectTrigger aria-label="Filter by quote status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_STATUS}>Any status</SelectItem>
            {(options?.statuses ?? []).map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {chosenProducts.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chosenProducts.map((filter) => (
            <Badge key={filter.value} variant="secondary" className="max-w-full gap-1 font-normal">
              <span className="truncate">
                <span className="font-medium">Product:</span> {labelFor.get(filter.value) ?? "Product"}
              </span>
              {disabled ? null : (
                <button
                  type="button"
                  aria-label={`Remove ${labelFor.get(filter.value) ?? "product"} filter`}
                  className="rounded-sm opacity-70 hover:opacity-100"
                  onClick={() =>
                    onChange(filters.filter((item) => !(item.column === "product" && item.value === filter.value)))
                  }
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          ))}
          {chosenProducts.length > 1 ? (
            <span className="text-xs text-muted-foreground">Quotes with any of these products</span>
          ) : null}
          {!disabled ? (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange([])}>
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
