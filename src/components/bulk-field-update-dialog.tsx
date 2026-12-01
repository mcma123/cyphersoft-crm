import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Plus, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { CreatableCombobox } from "@/components/creatable-combobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MAX_BULK_FIELD_UPDATES,
  type BulkFieldUpdate,
} from "../../convex/bulkUpdate.lib";

export type { BulkFieldUpdate };

export type BulkUpdateFieldDef = {
  key: string;
  label: string;
  /** `textarea` is multi-line free text (Enter adds a new line, not the update). */
  type: "select" | "text" | "date" | "combobox" | "textarea";
  /** Textarea fields: the longest value allowed (text fields are capped at 200). */
  maxLength?: number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  placeholder?: string;
  /** Allow an empty value (clears the field). */
  allowEmpty?: boolean;
  /** Text fields: existing values offered while typing (free text is still allowed). */
  suggestions?: readonly string[];
  /** Combobox fields: the selectable values, extendable in place through `onCreate`. */
  choices?: readonly string[];
  onCreate?: (name: string) => Promise<string>;
};

function valueLabel(field: BulkUpdateFieldDef | undefined, value: string) {
  if (!value) return "(cleared)";
  return field?.options?.find((option) => option.value === value)?.label ?? value;
}

// Presentation-only bulk update dialog, laid out like the row filters: pick a column, pick or
// type the exact value, add it, and repeat for more columns. Features supply the allowlisted
// fields and apply every update through their own authorized Convex mutation.
// A combobox's "(clear)" choice. Empty means nothing chosen yet, so a typed-but-unsaved name can
// never be applied as "remove the value" by accident; clearing must be picked explicitly.
const COMBOBOX_CLEAR = "__combobox_clear__";

export function BulkFieldUpdateDialog({
  open,
  onOpenChange,
  fields,
  selectedCount,
  noun,
  onApply,
  headerSlot,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: BulkUpdateFieldDef[];
  selectedCount: number;
  noun: { singular: string; plural: string };
  onApply: (updates: BulkFieldUpdate[]) => Promise<void>;
  /** Optional content under the title, e.g. a feature's switch to another bulk action. */
  headerSlot?: ReactNode;
}) {
  const [fieldKey, setFieldKey] = useState("");
  const [value, setValue] = useState("");
  const [updates, setUpdates] = useState<BulkFieldUpdate[]>([]);
  const [isApplying, setIsApplying] = useState(false);
  const field = fields.find((item) => item.key === fieldKey);

  // Reset only when the dialog opens: field options (e.g. owners) often load after opening, and
  // a changing field list must not wipe updates the user already queued.
  useEffect(() => {
    if (!open) return;
    setValue("");
    setUpdates([]);
    setIsApplying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep a valid column selected as the field list loads or changes.
  useEffect(() => {
    if (open && !fields.some((item) => item.key === fieldKey)) setFieldKey(fields[0]?.key ?? "");
  }, [open, fields, fieldKey]);

  const draftValid =
    Boolean(field) &&
    (field?.type === "combobox" ? value !== "" : field?.allowEmpty || value.trim() !== "");
  const label = selectedCount === 1 ? noun.singular : noun.plural;

  // One update per column; re-adding a column replaces its value (same as row filters).
  function withDraft(current: BulkFieldUpdate[]) {
    if (!field || !draftValid) return current;
    const draftValue = value === COMBOBOX_CLEAR ? "" : value.trim();
    return [...current.filter((update) => update.field !== field.key), { field: field.key, value: draftValue }];
  }

  function addUpdate() {
    if (!draftValid) return;
    setUpdates((current) => withDraft(current));
    setValue("");
    // Move on to the next column that isn't queued yet.
    const queued = new Set([...updates.map((update) => update.field), fieldKey]);
    const next = fields.find((item) => !queued.has(item.key));
    if (next) setFieldKey(next.key);
  }

  // A filled-in column/value that wasn't added yet is applied too.
  const pending = withDraft(updates);
  const canApply = pending.length > 0 && pending.length <= MAX_BULK_FIELD_UPDATES && selectedCount > 0;

  return (
    <Dialog open={open} onOpenChange={(next) => !isApplying && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk update</DialogTitle>
          <DialogDescription>
            Choose a column and the exact value to set, then add more columns if needed. Every
            update is applied to the {selectedCount.toLocaleString()} selected {label}.
          </DialogDescription>
        </DialogHeader>
        {headerSlot}
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!canApply) return;
            setIsApplying(true);
            try {
              await onApply(pending);
              onOpenChange(false);
            } catch {
              // Features own error feedback.
            } finally {
              setIsApplying(false);
            }
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="bulk-update-field">Column</Label>
            <Select
              value={fieldKey}
              onValueChange={(next) => {
                setFieldKey(next);
                setValue("");
              }}
              disabled={isApplying}
            >
              <SelectTrigger id="bulk-update-field" data-testid="bulk-update-column">
                <SelectValue placeholder="Choose a column" />
              </SelectTrigger>
              <SelectContent>
                {fields.map((item) => (
                  <SelectItem key={item.key} value={item.key}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {field ? (
            <div className="space-y-2">
              <Label htmlFor="bulk-update-value">Exact value</Label>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  {field.type === "select" ? (
                    <Select value={value} onValueChange={setValue} disabled={isApplying}>
                      <SelectTrigger id="bulk-update-value" data-testid="bulk-update-value">
                        <SelectValue
                          placeholder={field.placeholder ?? `Choose ${field.label.toLowerCase()}`}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {(field.options ?? []).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : field.type === "combobox" ? (
                    <CreatableCombobox
                      id="bulk-update-value"
                      value={value}
                      onChange={setValue}
                      options={field.choices ?? []}
                      placeholder={field.placeholder}
                      clearLabel={field.allowEmpty ? "(clear)" : undefined}
                      clearValue={COMBOBOX_CLEAR}
                      onCreate={field.onCreate}
                      disabled={isApplying}
                    />
                  ) : field.type === "textarea" ? (
                    <Textarea
                      id="bulk-update-value"
                      data-testid="bulk-update-value"
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                      placeholder={field.placeholder}
                      maxLength={field.maxLength}
                      rows={4}
                      disabled={isApplying}
                    />
                  ) : (
                    <Input
                      id="bulk-update-value"
                      data-testid="bulk-update-value"
                      type={field.type === "date" ? "date" : "text"}
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addUpdate();
                        }
                      }}
                      placeholder={field.placeholder}
                      maxLength={200}
                      disabled={isApplying}
                      list={field.type === "text" && field.suggestions?.length ? "bulk-update-suggestions" : undefined}
                    />
                  )}
                  {field.type === "text" && field.suggestions?.length ? (
                    <datalist id="bulk-update-suggestions">
                      {field.suggestions.map((suggestion) => (
                        <option key={suggestion} value={suggestion} />
                      ))}
                    </datalist>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Add update"
                  data-testid="bulk-update-add"
                  disabled={!draftValid || isApplying}
                  onClick={addUpdate}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {field.type === "combobox" ? (
                <p className="text-xs text-muted-foreground">
                  Pick from the list or type a new name.{field.allowEmpty ? " Choose (clear) to remove it." : ""}
                </p>
              ) : field.allowEmpty ? (
                <p className="text-xs text-muted-foreground">Leave empty to clear this field.</p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Updates to apply ({updates.length})
              </span>
              {updates.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => setUpdates([])}
                  disabled={isApplying}
                >
                  Clear all
                </Button>
              ) : null}
            </div>
            {updates.length ? (
              <div className="flex flex-wrap gap-1.5" data-testid="bulk-update-list">
                {updates.map((update) => {
                  const def = fields.find((item) => item.key === update.field);
                  return (
                    <Badge key={update.field} variant="secondary" className="gap-1 py-1 pl-2 pr-1">
                      <span className="font-medium">{def?.label ?? update.field}:</span>
                      <span className="max-w-48 truncate">{valueLabel(def, update.value)}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${def?.label ?? update.field}`}
                        className="rounded-sm p-0.5 opacity-70 hover:opacity-100"
                        onClick={() =>
                          setUpdates((current) => current.filter((item) => item.field !== update.field))
                        }
                        disabled={isApplying}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Add a column and value with +. A value you have filled in but not added is applied too.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isApplying}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canApply || isApplying}>
              {isApplying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Apply {pending.length > 1 ? `${pending.length} updates` : "update"} to{" "}
              {selectedCount.toLocaleString()} {label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
