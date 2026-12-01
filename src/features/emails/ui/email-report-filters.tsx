import { ChevronDown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  EMAIL_LOG_KINDS,
  EMAIL_LOG_KIND_LABELS,
  EMAIL_REPORT_PRESETS,
  EMAIL_REPORT_PRESET_LABELS,
  type EmailLogKind,
  type EmailReportPeriod,
  type EmailReportPreset,
} from "../../../../convex/emailLog.lib";
import { defaultPeriodForPreset, type EmailReportFilters } from "../application/email-report-filters";

const PERIOD_LABELS: Record<EmailReportPeriod, string> = { day: "Day", week: "Week", month: "Month" };

type Props = {
  filters: EmailReportFilters;
  onChange: (next: EmailReportFilters) => void;
  onReset: () => void;
  canSeeAll: boolean;
  senders: { id: string; name: string; active: boolean }[];
  /** Resolved range of the last report, used to seed custom dates. */
  currentRange?: { startDay: string; endDay: string };
  rangeError: string | null;
};

/** One-row filter bar for Emails > Reports; wraps on narrow screens. */
export function EmailReportFiltersBar({ filters, onChange, onReset, canSeeAll, senders, currentRange, rangeError }: Props) {
  const toggleKind = (kind: EmailLogKind, checked: boolean) => {
    const next = new Set(filters.kinds);
    if (checked) next.add(kind);
    else next.delete(kind);
    onChange({ ...filters, kinds: EMAIL_LOG_KINDS.filter((value) => next.has(value)) });
  };
  const kindSummary =
    filters.kinds.length === 0
      ? "All types"
      : filters.kinds.length === 1
        ? EMAIL_LOG_KIND_LABELS[filters.kinds[0]]
        : `${filters.kinds.length} types`;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">Date range</Label>
          <Select
            value={filters.preset}
            onValueChange={(value) => {
              const preset = value as EmailReportPreset;
              onChange({
                ...filters,
                preset,
                period: defaultPeriodForPreset(preset),
                ...(preset === "custom" && currentRange ? { start: currentRange.startDay, end: currentRange.endDay } : {}),
              });
            }}
          >
            <SelectTrigger className="h-9 w-[160px]" aria-label="Date range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EMAIL_REPORT_PRESETS.map((preset) => (
                <SelectItem key={preset} value={preset}>
                  {EMAIL_REPORT_PRESET_LABELS[preset]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {filters.preset === "custom" ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="email-report-start" className="text-xs text-muted-foreground">
                From
              </Label>
              <Input
                id="email-report-start"
                type="date"
                className="h-9 w-[150px]"
                value={filters.start}
                max={filters.end || undefined}
                onChange={(event) => event.target.value && onChange({ ...filters, start: event.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="email-report-end" className="text-xs text-muted-foreground">
                To
              </Label>
              <Input
                id="email-report-end"
                type="date"
                className="h-9 w-[150px]"
                value={filters.end}
                min={filters.start || undefined}
                onChange={(event) => event.target.value && onChange({ ...filters, end: event.target.value })}
              />
            </div>
          </>
        ) : null}

        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">Group by</Label>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={filters.period}
            onValueChange={(value) => value && onChange({ ...filters, period: value as EmailReportPeriod })}
            aria-label="Group by"
          >
            {(Object.keys(PERIOD_LABELS) as EmailReportPeriod[]).map((period) => (
              <ToggleGroupItem key={period} value={period} className="px-3">
                {PERIOD_LABELS[period]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">Email type</Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 w-[170px] justify-between font-normal">
                <span className="truncate">{kindSummary}</span>
                <ChevronDown className="h-4 w-4 opacity-60" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-2">
              <div className="max-h-72 space-y-0.5 overflow-y-auto">
                {EMAIL_LOG_KINDS.map((kind) => {
                  const id = `email-kind-${kind}`;
                  return (
                    <label
                      key={kind}
                      htmlFor={id}
                      className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted"
                    >
                      <Checkbox
                        id={id}
                        checked={filters.kinds.includes(kind)}
                        onCheckedChange={(checked) => toggleKind(kind, checked === true)}
                      />
                      {EMAIL_LOG_KIND_LABELS[kind]}
                    </label>
                  );
                })}
              </div>
              {filters.kinds.length ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 w-full"
                  onClick={() => onChange({ ...filters, kinds: [] })}
                >
                  Clear types
                </Button>
              ) : null}
            </PopoverContent>
          </Popover>
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs text-muted-foreground">Status</Label>
          <Select
            value={filters.status ?? "all"}
            onValueChange={(value) =>
              onChange({ ...filters, status: value === "all" ? null : (value as "sent" | "failed"), tab: "all" })
            }
          >
            <SelectTrigger className="h-9 w-[120px]" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="sent">Sent</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {canSeeAll ? (
          <div className="grid gap-1.5">
            <Label className="text-xs text-muted-foreground">Sender</Label>
            <Select
              value={filters.sender ?? "all"}
              onValueChange={(value) => onChange({ ...filters, sender: value === "all" ? null : value })}
            >
              <SelectTrigger className="h-9 w-[190px]" aria-label="Sender">
                <SelectValue placeholder="All senders" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All senders</SelectItem>
                {senders.map((sender) => (
                  <SelectItem key={sender.id} value={sender.id}>
                    {sender.name}
                    {sender.active ? "" : " (inactive)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={onReset}>
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>
      </div>
      {rangeError ? <p className="text-sm text-destructive">{rangeError}</p> : null}
    </div>
  );
}
