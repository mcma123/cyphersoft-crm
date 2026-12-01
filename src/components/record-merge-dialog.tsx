import { useEffect, useMemo, useState } from "react";
import { GitMerge, Loader2, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type MergePreviewRecord = {
  id: string;
  label: string;
  [key: string]: unknown;
};

export type MergePreview = {
  records: MergePreviewRecord[];
  signals: Array<{ field: string; label: string; value: string }>;
  likelyDuplicate: boolean;
  relatedCounts?: Record<string, number>;
};

export type MergeField = {
  field: string;
  label: string;
  value?: (record: MergePreviewRecord) => unknown;
};

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return value.toLocaleString();
  if (Array.isArray(value)) return `${value.length} items`;
  return String(value);
}

function hasValue(value: unknown) {
  return value !== null && value !== undefined && value !== "";
}

export function RecordMergeDialog({
  open,
  onOpenChange,
  entityLabel,
  preview,
  fields,
  onMerge,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entityLabel: string;
  preview: MergePreview | undefined;
  fields: readonly MergeField[];
  onMerge: (input: {
    masterId: string;
    fieldChoices: Array<{ field: string; sourceId: string }>;
    confirmWeakMatch: boolean;
  }) => Promise<void>;
}) {
  const [masterId, setMasterId] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [confirmWeakMatch, setConfirmWeakMatch] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !preview?.records.length) return;
    const master = preview.records[0];
    const next: Record<string, string> = {};
    for (const definition of fields) {
      const masterValue = definition.value?.(master) ?? master[definition.field];
      const nonEmpty = preview.records.filter((record) =>
        hasValue(definition.value?.(record) ?? record[definition.field]),
      );
      next[definition.field] =
        !hasValue(masterValue) && nonEmpty.length === 1 ? nonEmpty[0].id : master.id;
    }
    setMasterId(master.id);
    setChoices(next);
    setConfirmWeakMatch(false);
  }, [fields, open, preview]);

  const selectedMaster = useMemo(
    () => preview?.records.find((record) => record.id === masterId),
    [masterId, preview],
  );

  const applyAllFrom = (recordId: string) => {
    setChoices(Object.fromEntries(fields.map((field) => [field.field, recordId])));
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] max-w-[95vw] overflow-y-auto xl:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitMerge className="h-5 w-5" /> Merge {entityLabel}
          </DialogTitle>
          <DialogDescription>
            Choose the record that will survive, then choose the final value for each field. Related
            history will be moved to the master record.
          </DialogDescription>
        </DialogHeader>

        {!preview ? (
          <div className="flex min-h-40 items-center justify-center text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading selected records…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border p-3">
              <div className="mb-2 text-sm font-medium">1. Choose the master record</div>
              <div className="flex flex-wrap gap-2">
                {preview.records.map((record) => (
                  <Button
                    key={record.id}
                    type="button"
                    variant={masterId === record.id ? "default" : "outline"}
                    onClick={() => setMasterId(record.id)}
                  >
                    {record.label}
                    {masterId === record.id ? " · Master" : ""}
                  </Button>
                ))}
              </div>
            </div>

            <div
              className={`rounded-md border p-3 text-sm ${preview.likelyDuplicate ? "border-emerald-500/30 bg-emerald-500/5" : "border-amber-500/40 bg-amber-500/5"}`}
            >
              {preview.likelyDuplicate ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">Duplicate signals:</span>
                  {preview.signals.map((signal) => (
                    <Badge key={signal.field} variant="secondary">
                      Matching {signal.label}
                    </Badge>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-medium">
                    <ShieldAlert className="h-4 w-4 text-amber-600" /> No strong duplicate signal
                    was found.
                  </div>
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={confirmWeakMatch}
                      onCheckedChange={(checked) => setConfirmWeakMatch(checked === true)}
                    />{" "}
                    I reviewed these records and want to merge them anyway.
                  </label>
                </div>
              )}
            </div>

            {preview.relatedCounts && Object.values(preview.relatedCounts).some(Boolean) ? (
              <div className="flex flex-wrap items-center gap-2 rounded-md border p-3 text-sm">
                <span className="font-medium">Related history preserved:</span>
                {Object.entries(preview.relatedCounts)
                  .filter(([, count]) => count > 0)
                  .map(([label, count]) => (
                    <Badge key={label} variant="outline">
                      {count} {label}
                    </Badge>
                  ))}
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-44">2. Final field values</TableHead>
                    {preview.records.map((record) => (
                      <TableHead key={record.id} className="min-w-56">
                        <div>{record.label}</div>
                        <Button
                          type="button"
                          variant="link"
                          className="h-auto p-0 text-xs"
                          onClick={() => applyAllFrom(record.id)}
                        >
                          Use all values
                        </Button>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fields.map((definition) => (
                    <TableRow key={definition.field}>
                      <TableCell className="font-medium">{definition.label}</TableCell>
                      {preview.records.map((record) => {
                        const value = definition.value?.(record) ?? record[definition.field];
                        return (
                          <TableCell key={record.id}>
                            <label className="flex cursor-pointer items-start gap-2">
                              <input
                                type="radio"
                                name={`merge-${definition.field}`}
                                checked={choices[definition.field] === record.id}
                                onChange={() =>
                                  setChoices((current) => ({
                                    ...current,
                                    [definition.field]: record.id,
                                  }))
                                }
                                className="mt-1"
                              />
                              <span className="break-words text-sm">{displayValue(value)}</span>
                            </label>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
              The other {preview.records.length - 1} record{preview.records.length === 2 ? "" : "s"}{" "}
              will be permanently deleted. This cannot be undone.
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={
              !preview ||
              !selectedMaster ||
              (!preview.likelyDuplicate && !confirmWeakMatch) ||
              isSubmitting
            }
            onClick={async () => {
              if (!preview || !selectedMaster) return;
              setIsSubmitting(true);
              try {
                await onMerge({
                  masterId,
                  fieldChoices: fields.map(({ field }) => ({
                    field,
                    sourceId: choices[field] || masterId,
                  })),
                  confirmWeakMatch,
                });
                onOpenChange(false);
              } catch {
                // The feature adapter owns user-facing error feedback; keep the dialog open for correction.
              } finally {
                setIsSubmitting(false);
              }
            }}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Merging…
              </>
            ) : (
              <>Merge into {selectedMaster?.label ?? "master"}</>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
